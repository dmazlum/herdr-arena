import * as G from "./git.js";

/** Refuse to infer that programs ended from a failed or incomplete core read. */
async function inventory(hc) {
  const got = await hc(["ls", "--all", "--json"]);
  if (got.code !== 0) throw new Error("Could not check running terminals; the worktrees were left as they were.");
  let list;
  try { list = JSON.parse(got.stdout); } catch { /* rejected below */ }
  if (!Array.isArray(list?.terminals) || (list.hidden_finished ?? 0) !== 0
    || list.terminals.some((t) => !t || typeof t.address !== "string" || !t.address
      || !["live", "finished"].includes(t.state) || (t.parent != null && typeof t.parent !== "string"))) {
    throw new Error("Could not verify the terminal list; the worktrees were left as they were.");
  }
  return list.terminals;
}

const inFolder = (path, folder) => {
  if (typeof path !== "string") return false;
  const p = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const dir = folder.replace(/\\/g, "/").replace(/\/+$/, "");
  return p === dir || p.startsWith(`${dir}/`);
};

/** Remember ancestry even when a finished parent has been removed from the core. */
function family(member, records, known) {
  const addresses = new Set(known ?? member.cleanupTerminals ?? []);
  if (member.terminal) addresses.add(member.terminal);
  // A dev server or a terminal opened by hand can use the checkout too.
  for (const t of records) {
    if (member.worktree && !t.address.includes("/") && t.state === "live"
      && (inFolder(t.cwd, member.worktree) || inFolder(t.foreground?.cwd, member.worktree))) addresses.add(t.address);
  }
  let size;
  do {
    size = addresses.size;
    for (const t of records) if (addresses.has(t.parent)) addresses.add(t.address);
  } while (addresses.size !== size);
  return [...addresses];
}

/**
 * Close lane tabs, then archive only checkouts whose terminal families ended.
 * Surviving helpers are never killed. Remember their ids before closing, for retries
 * after a parent is gone. Callbacks keep Herdr's persisted run in sync.
 */
export async function cleanupMembers(exec, hc, r, members, { close, remember, forget }, { timeout = 8000, now = Date.now } = {}) {
  const failures = [], families = new Map();
  const refresh = async () => {
    const records = await inventory(hc);
    for (const member of members) {
      const ids = family(member, records, families.get(member.id));
      if (JSON.stringify(ids) !== JSON.stringify(families.get(member.id))) remember(member, ids);
      families.set(member.id, ids);
    }
    return records;
  };
  const live = (member, records) => records.filter((t) => families.get(member.id).includes(t.address) && t.state === "live");
  const assertEnded = (member, records) => {
    const running = live(member, records);
    if (running.length) throw new Error(`Terminals still running: ${running.map((t) => t.address).join(", ")}. Stop them and retry; its worktree was left as it was.`);
  };
  try {
    await refresh();
    for (const member of members) if (member.tab) close(member);
    const until = now() + timeout;
    for (;;) {
      const records = await refresh();
      if (!members.some((m) => live(m, records).length) || now() >= until) break;
      await exec("sleep", ["0.25"]);
    }
  } catch (error) {
    return members.map((member) => ({ member, error: String(error?.message ?? error) }));
  }
  for (const member of members) {
    try {
      assertEnded(member, await refresh());
      if (member.worktree) {
        if (await G.isCheckout(exec, member.worktree)) {
          await G.snapshot(exec, member.worktree, G.snapshotRef(r.id, member.id, "archive"));
          // A core restart can bring a kept terminal back during a slow snapshot.
          assertEnded(member, await refresh());
          await G.removeWorktree(exec, r.repo, member.worktree, member.branch);
        } else {
          await G.git(exec, r.repo.main, ["worktree", "prune"]);
        }
      }
      forget(member);
    } catch (error) { failures.push({ member, error: String(error?.message ?? error) }); }
  }
  return failures;
}
