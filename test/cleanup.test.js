import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, realpathSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupMembers } from "../mods/arena/lib/cleanup.js";
import * as G from "../mods/arena/lib/git.js";

const exec = async (command, args, options = {}) => {
  const result = spawnSync(command, args, { cwd: options.cwd, timeout: options.timeout, encoding: "utf8" });
  if (result.error) throw result.error;
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
};

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "arena-cleanup-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, "repo"), lane = join(dir, "lane");
  mkdirSync(repo);
  const git = async (args) => {
    const result = await exec("git", args, { cwd: repo });
    assert.equal(result.code, 0, result.stderr);
    return result.stdout.trim();
  };
  await git(["init", "-q", "-b", "main"]);
  await git(["-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "initial", "--allow-empty"]);
  const info = await G.repoOf(exec, repo);
  await G.addWorktree(exec, info, lane, "arena/test/lane", "HEAD");
  writeFileSync(join(lane, "answer.txt"), "recover this\n");
  const member = { id: "l1", terminal: "t1c", tab: "tb7", worktree: lane, branch: "arena/test/lane" };
  const r = { id: "r-cleanup", repo: info };
  const root = { address: member.terminal, state: "live", parent: null, cwd: lane };
  let records = [root], forgotten = false;
  const closed = [];
  const hc = async (args) => {
    assert.deepEqual(args, ["ls", "--all", "--json"]);
    return { code: 0, stdout: JSON.stringify({ terminals: records, hidden_finished: 0, machines: [] }) };
  };
  const hooks = {
    close: (m) => { closed.push(m.tab); root.state = "finished"; },
    remember: (m, ids) => { m.cleanupTerminals = [...ids]; },
    forget: () => { forgotten = true; },
  };
  const clean = (runner = exec, core = hc, options = { timeout: 0 }) => cleanupMembers(runner, core, r, [member], hooks, options);
  return { dir, repo, lane, r, member, root, closed, hooks, hc, clean, git,
    setRecords: (next) => { records = next; }, forgotten: () => forgotten };
}

test("archive preserves a surviving helper, remembers it across retries, then saves its work", async (t) => {
  const f = await fixture(t);
  const helper = { address: "t2e", parent: f.root.address, state: "live", cwd: "/elsewhere", die_with_parent: false };
  f.setRecords([helper, f.root]); // Unordered records, opaque ids.
  const failures = await f.clean();
  assert.equal(failures.length, 1);
  assert.match(failures[0].error, /t2e/);
  assert.equal(f.forgotten(), false);
  assert.equal(readFileSync(join(f.lane, "answer.txt"), "utf8"), "recover this\n");
  assert.equal(await f.git(["for-each-ref", "--format=%(refname)", "refs/herdr-arena"]), "");
  // Its root was removed from core; the saved helper id still blocks removal.
  f.setRecords([helper]);
  assert.equal((await f.clean()).length, 1);
  helper.state = "finished";
  assert.deepEqual(await f.clean(), []);
  assert.equal(existsSync(f.lane), false);
  assert.equal(f.forgotten(), true);
  assert.equal(await G.branchExists(exec, f.r.repo, f.member.branch), false);
  const ref = await f.git(["for-each-ref", "--format=%(refname)", "refs/herdr-arena"]);
  assert.equal(await f.git(["show", `${ref}:answer.txt`]), "recover this");
});

test("helpers created while a tab closes are discovered through finished parents", async (t) => {
  const f = await fixture(t);
  const close = f.hooks.close;
  f.hooks.close = (m) => {
    close(m);
    f.setRecords([
      { address: "t-grandchild", parent: "t-child", state: "live", cwd: "/outside" },
      { address: "t-child", parent: f.root.address, state: "finished", cwd: "/outside" },
      f.root,
    ]);
  };
  const failures = await f.clean();
  assert.match(failures[0].error, /t-grandchild/);
  assert.equal(existsSync(f.lane), true);
});

test("an unrelated local terminal inside the checkout also prevents removal", async (t) => {
  const f = await fixture(t);
  mkdirSync(join(f.lane, "src"));
  f.setRecords([f.root, { address: "t-dev", state: "live", parent: null, cwd: f.repo, foreground: { cwd: `${f.lane}/src` } }]);
  assert.match((await f.clean())[0].error, /t-dev/);
  assert.equal(existsSync(f.lane), true);
});

test("a similarly named checkout or a remote folder does not block a local lane", async (t) => {
  const f = await fixture(t);
  mkdirSync(`${f.lane}-other`);
  f.setRecords([f.root,
    { address: "t-other", state: "live", cwd: `${f.lane}-other` },
    { address: "server/t7", state: "live", cwd: f.lane },
  ]);
  assert.deepEqual(await f.clean(), []);
  assert.equal(existsSync(f.lane), false);
});

test("dot segments in a saved worktree path cannot hide an unrelated live terminal", async (t) => {
  const f = await fixture(t);
  f.member.worktree = `${f.repo}/../lane`;
  f.setRecords([f.root, { address: "t-dev", state: "live", cwd: realpathSync(f.lane) }]);
  const failures = await f.clean();
  assert.equal(failures.length, 1);
  assert.match(failures[0].error, /t-dev/);
  assert.equal(readFileSync(join(f.lane, "answer.txt"), "utf8"), "recover this\n");
  assert.equal(f.forgotten(), false);
  assert.equal(await f.git(["for-each-ref", "--format=%(refname)", "refs/herdr-arena"]), "");
});

test("a symlinked worktree root cannot hide a terminal using its physical checkout", async (t) => {
  const f = await fixture(t);
  const alias = join(f.dir, "linked trees");
  symlinkSync(f.dir, alias);
  f.member.worktree = `${alias}/lane`;
  mkdirSync(join(f.lane, "src"));
  f.setRecords([f.root, { address: "t-dev", state: "live", cwd: `${realpathSync(f.lane)}/src` }]);
  const failures = await f.clean();
  assert.equal(failures.length, 1);
  assert.match(failures[0].error, /t-dev/);
  assert.equal(existsSync(f.lane), true);
  assert.equal(f.forgotten(), false);
});

test("terminal starting and foreground directories are resolved through symlinks and dot segments", async (t) => {
  for (const foreground of [false, true]) await t.test(foreground ? "foreground cwd" : "starting cwd", async (t) => {
    const f = await fixture(t);
    const alias = join(f.dir, "linked checkout");
    symlinkSync(f.lane, alias);
    mkdirSync(join(f.lane, "src"));
    const path = `${alias}/src/..`;
    f.setRecords([f.root, { address: "t-dev", state: "live", cwd: foreground ? f.repo : path,
      ...(foreground ? { foreground: { cwd: path } } : {}) }]);
    const failures = await f.clean();
    assert.equal(failures.length, 1);
    assert.match(failures[0].error, /t-dev/);
    assert.equal(existsSync(f.lane), true);
  });
});

test("a parent segment after a symlink follows the symlink's physical parent", async (t) => {
  const f = await fixture(t);
  mkdirSync(join(f.lane, "src"));
  mkdirSync(join(f.dir, "links"));
  const alias = join(f.dir, "links", "jump");
  symlinkSync(join(f.lane, "src"), alias);
  f.setRecords([f.root, { address: "t-dev", state: "live", cwd: `${alias}/..` }]);
  const failures = await f.clean();
  assert.equal(failures.length, 1);
  assert.match(failures[0].error, /t-dev/);
  assert.equal(existsSync(f.lane), true);
});

test("a symlink inside a checkout that points outside does not block cleanup", async (t) => {
  const f = await fixture(t);
  const alias = join(f.lane, "outside");
  symlinkSync(f.repo, alias);
  f.setRecords([f.root, { address: "t-other", state: "live", cwd: alias }]);
  assert.deepEqual(await f.clean(), []);
  assert.equal(existsSync(f.lane), false);
  assert.equal(existsSync(f.repo), true);
});

test("unverifiable physical paths preserve the checkout before closing any tab", async (t) => {
  const f = await fixture(t);
  f.setRecords([f.root, { address: "t-other", state: "live", cwd: f.repo }]);
  const runner = (command, args, options) => command === "sh"
    ? { code: 1, stdout: "", stderr: "cannot resolve directory" } : exec(command, args, options);
  const failures = await f.clean(runner);
  assert.equal(failures.length, 1);
  assert.match(failures[0].error, /resolve|verify/i);
  assert.deepEqual(f.closed, []);
  assert.equal(existsSync(f.lane), true);
  assert.equal(f.forgotten(), false);
});

test("an unreadable live terminal directory cannot prove a checkout is unused", async (t) => {
  const f = await fixture(t);
  f.setRecords([f.root, { address: "t-other", state: "live", cwd: `${f.dir}/unreadable` }]);
  const failures = await f.clean();
  assert.equal(failures.length, 1);
  assert.match(failures[0].error, /Could not resolve directory/);
  assert.deepEqual(f.closed, []);
  assert.equal(existsSync(f.lane), true);
});

test("physical paths are checked again if a symlink changes during snapshotting", async (t) => {
  const f = await fixture(t);
  const alias = join(f.dir, "terminal directory");
  symlinkSync(f.repo, alias);
  f.setRecords([f.root, { address: "t-other", state: "live", cwd: alias }]);
  const runner = async (command, args, options) => {
    const result = await exec(command, args, options);
    if (command === "git" && args[0] === "update-ref") {
      unlinkSync(alias);
      symlinkSync(f.lane, alias);
    }
    return result;
  };
  const failures = await f.clean(runner);
  assert.equal(failures.length, 1);
  assert.match(failures[0].error, /t-other/);
  assert.equal(existsSync(f.lane), true);
  assert.equal(f.forgotten(), false);
});

test("a worktree already deleted can still be pruned without deleting its branch", async (t) => {
  const f = await fixture(t);
  f.root.state = "finished";
  rmSync(f.lane, { recursive: true, force: true });
  assert.deepEqual(await f.clean(), []);
  assert.equal(f.forgotten(), true);
  assert.equal(await G.branchExists(exec, f.r.repo, f.member.branch), true);
  assert.doesNotMatch(await f.git(["worktree", "list"]), /\/lane\b/);
});

test("failed and incomplete inventories never close tabs or remove worktrees", async (t) => {
  const f = await fixture(t);
  for (const result of [
    { code: 1, stdout: '{"terminals":[]}' },
    { code: 0, stdout: "not JSON" },
    { code: 0, stdout: '{"terminals":[],"hidden_finished":1}' },
    { code: 0, stdout: '{"terminals":[{"address":"t1c","state":"unknown"}]}' },
    { code: 0, stdout: '{}' },
  ]) {
    assert.equal((await f.clean(exec, async () => result)).length, 1);
    assert.deepEqual(f.closed, []);
    assert.equal(existsSync(f.lane), true);
  }
  assert.equal((await f.clean(exec, async () => { throw new Error("core unreachable"); })).length, 1);
  assert.deepEqual(f.closed, []);
});

test("a core failure after closing a tab leaves its checkout and record recoverable", async (t) => {
  const f = await fixture(t);
  let calls = 0;
  const failures = await f.clean(exec, async (args) => ++calls === 1 ? f.hc(args) : { code: 1, stdout: "" });
  assert.equal(failures.length, 1);
  assert.deepEqual(f.closed, [f.member.tab]);
  assert.equal(existsSync(f.lane), true);
  assert.equal(f.forgotten(), false);
});

test("cleanup waits for helpers that finish naturally without killing them", async (t) => {
  const f = await fixture(t);
  const helper = { address: "t-helper", state: "live", parent: f.root.address, cwd: "/outside" };
  f.setRecords([f.root, helper]);
  let elapsed = 0;
  const runner = async (command, args, options) => {
    if (command === "sleep") { elapsed += 250; helper.state = "finished"; return { code: 0 }; }
    return exec(command, args, options);
  };
  assert.deepEqual(await f.clean(runner, f.hc, { timeout: 8000, now: () => elapsed }), []);
  assert.equal(elapsed, 250);
});

test("a terminal revived during snapshotting prevents worktree removal", async (t) => {
  const f = await fixture(t);
  const runner = async (command, args, options) => {
    const result = await exec(command, args, options);
    if (command === "git" && args[0] === "update-ref") f.root.state = "live";
    return result;
  };
  assert.match((await f.clean(runner))[0].error, /t1c/);
  assert.equal(existsSync(f.lane), true);
  assert.equal(f.forgotten(), false);
});
