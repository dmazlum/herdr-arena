/** Herdr's worktree preference, read from appHome()/settings.json. */
export function worktreeRoot(settingsText, userHome) {
  const settings = settingsText === null ? {} : JSON.parse(settingsText);
  const directory = settings?.worktrees?.directory ?? "~/.herdr/worktrees";
  if (typeof directory !== "string" || !directory.trim()) throw new Error("worktrees.directory must be a non-empty path.");
  let path = directory.replace(/\\/g, "/");
  if (path === "~" || path.startsWith("~/")) path = userHome.replace(/\\/g, "/").replace(/\/$/, "") + path.slice(1);
  if (!path.startsWith("/") && !/^[A-Za-z]:\//.test(path)) throw new Error("worktrees.directory must be an absolute path or start with ~/.");
  // Keep filesystem roots usable (including / and C:/).
  return /^[A-Za-z]:\/+$/i.test(path) ? path.slice(0, 3) : path.replace(/\/+$/, "") || "/";
}
