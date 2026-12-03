import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { register } from "node:module";

register("./stubs/loader.mjs", import.meta.url);
const { state, reset } = await import("./stubs/herdr.mjs");
const A = await import("../mods/arena/actions.js");
const { getRun, runs } = await import("../mods/arena/store.js");
beforeEach(reset);

const agent = { key: "codex-model-x", name: "Codex model-x", run: ["codex", "--model", "model-x"] };
const spec = () => ({
  title: "Compare agents", space: "sp1", folder: "/repo", repo: { name: "repo", top: "/repo", main: "/repo" },
  isolate: true, base: "main", setup: [], variants: [{ label: "A", prompt: "Fix the task", agents: [agent, agent] }],
});
const worktrees = () => state.executions.filter((e) => e.command === "git" && e.args[0] === "worktree" && e.args[1] === "add");

test("launch creates every tab in the background and selects only its completed overview", async () => {
  const { id, failed } = await A.launch(spec());
  assert.equal(failed, 0);
  assert.equal(state.tabs.length, 3);
  assert.ok(state.tabs.every((tab) => tab.focus === false));
  assert.deepEqual(state.commands, [{ name: "tab.select", args: { id: state.tabs[0].tab } }]);
  for (const tab of state.tabs.slice(1)) {
    assert.deepEqual(tab.argv, ["codex", "--no-daemon", "--model", "model-x"]);
    assert.equal(tab.task, "Fix the task");
  }
  assert.equal(getRun(id).launching, false);
  assert.equal(getRun(id).members.length, 2);
});

test("configured worktree root stays with the run when adding another lane", async () => {
  state.settings = JSON.stringify({ worktrees: { directory: "~/Arena Trees/" } });
  const { id } = await A.launch(spec());
  assert.equal(getRun(id).worktreeRoot, "/home/test/Arena Trees");
  assert.deepEqual(state.reads, ["/config/herdr-app/settings.json"]);
  state.settings = JSON.stringify({ worktrees: { directory: "/changed" } });
  state.commands.length = 0;
  await A.addLane(id, "A", agent);
  assert.ok(worktrees().every((e) => e.args[4].startsWith("/home/test/Arena Trees/repo/")));
  assert.equal(worktrees().length, 3);
  assert.deepEqual(state.commands, []);
  assert.equal(state.tabs.at(-1).focus, false);
});

test("an invalid worktree preference fails before creating a tab, branch or saved run", async () => {
  for (const settings of ["bad JSON", '{"worktrees":{"directory":"relative"}}']) {
    state.settings = settings;
    await assert.rejects(A.launch(spec()));
    assert.deepEqual(state.tabs, []);
    assert.deepEqual(worktrees(), []);
    assert.deepEqual(runs(), {});
  }
});

test("shared-directory runs do not need a valid worktree preference", async () => {
  state.settings = "bad JSON";
  const { id } = await A.launch({ ...spec(), isolate: false });
  assert.deepEqual(worktrees(), []);
  assert.deepEqual(state.reads, []);
  assert.equal(getRun(id).worktreeRoot, null);
});
