// Only the host boundary is simulated; integration tests import the real actions/store.
export const state = {};
export function reset() {
  Object.assign(state, { values: new Map(), settings: null, reads: [], executions: [], commands: [], tabs: [], notices: [] });
}
reset();
export const home = () => "/home/test";
export const appHome = () => "/config/herdr-app";
export const readTextFile = async (path) => { state.reads.push(path); return state.settings; };
export const shared = (key) => state.values.get(key);
export const setShared = (key, value) => { state.values.set(key, value); };
export const terminals = () => [];
export const agents = () => [];
export const notify = (notice) => { state.notices.push(notice); };
export const run = (name, args) => { state.commands.push({ name, args }); };
export const hc = async () => ({ code: 0, stdout: '{"terminals":[],"hidden_finished":0}' });
export async function exec(command, args, options) {
  state.executions.push({ command, args, options });
  if (command === "herdr-app") {
    const tab = `tb${state.tabs.length + 1}`, spec = JSON.parse(args[2]);
    state.tabs.push({ ...spec, tab });
    return { code: 0, stdout: JSON.stringify({ tab, ...(spec.mod ? {} : { terminal: `t${state.tabs.length}` }) }) };
  }
  if (command === "git" && args[0] === "show-ref") return { code: 1, stdout: "", stderr: "" };
  if (command === "git" && args[0] === "rev-parse" && args.includes("--verify")) return { code: 0, stdout: "a".repeat(40) };
  return { code: 0, stdout: "", stderr: "" };
}
