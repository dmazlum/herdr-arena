# Changelog

## 0.1.2

- Follow Herdr's `worktrees.directory` setting and keep the chosen root for each run.
- Open lane and overview tabs in the background, selecting the overview after launch.
- Preserve worktrees while helpers or other local terminals still use them. Keep helper
  identities for cleanup retries and refuse cleanup when the core inventory cannot be verified.
- Resolve checkout and terminal directories on disk before cleanup checks, including
  symlinks and `..`; preserve the checkout if directory resolution fails.
- Start custom and saved Codex commands with `--no-daemon` for independent sessions.
- Read legacy Codex rollout events and model messages as well as current item events;
  exclude explicit commentary from final answers.
- Give git operations up to ten minutes for large repositories.
- Require Herdr desktop 0.1.16+; Codex lanes need Codex 0.156+. Development tests need
  Node.js 20.6+.

`keys.json` is unchanged.
