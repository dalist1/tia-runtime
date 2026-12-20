# Agent notes for tia-runtime

- Prefer FFF tools for search: `find` for paths, `grep` for content, `multi_grep` for OR searches. Use short bare identifiers and tool constraints (`src/`, `*.ts`, `*.{ts,tsx} !test/`) instead of shelling out to `rg`/`fd`/`find`.
- `tia pi` is the full daily coding path: tools, sessions, extensions, FFF, fast-tools, skills/templates/themes, and normal pi behavior.
- `tia pi --mode json --no-session ...` is the slim stateless stream path. It is auto-routed to `pi-stream-fast` and skips tools, extensions, skills, prompt templates, themes, context files, persisted sessions, and stock pi JSON compatibility.
- Do not force tool-using coding subagents through slim mode. They need full JSON pi so they can use tools and parse normal pi events.
- For subagents that need tools, use full JSON mode and reduce overhead with `--no-session --no-skills --no-prompt-templates --no-themes --no-context-files` where safe.
- Use slim mode only for model-only subagents/tasks that need no tools/resources and can consume compact events (`t: session/s/d/e/done`).
- To force full JSON compatibility for tests or consumers: `TIA_DISABLE_FAST_STREAM=1 tia pi --mode json --no-session ...`.

Use native `bun check` (also `bun run typecheck`) for TypeScript checking, with a Bun build that supports it; do not fall back to `tsc` or Oxlint's `--type-check`. Lint with native `bun lint` and format with native `bun fmt` (`bun run fmt:write` formats the tracked set, `bun run fmt:check` verifies it); they read `.oxlintrc.json` and `.oxfmtrc.json`, and there are no Oxlint or Oxfmt packages to fall back to. Keep the package script names `check`, `lint`, `fmt` and `format` free so they cannot shadow the native commands.

Validation for runtime/install/streaming/tool changes:

```bash
bash -n install.sh scripts/install-tia.sh test.sh
bun run fmt:check
bun run lint:scripts
bun run typecheck
bun test
bash test.sh                                   # disposable HOME only
bun run test:faults results-faults/<new-dir>   # installer/transaction/store changes
```

Never validate against the live `~/.local/share/tia` root; upgrading it is a separate, explicitly approved step.

## Upstream behavior and local configuration

- Preserve Pi's original model-selector UI and configured provider catalog. Shipped tool extensions must not filter providers or remap model selections.
- Keep machine-local settings, extensions, instructions and deployment receipts outside the repository. Do not include them in commits, release notes, fixtures or published artifacts.

<!-- tia-runtime-guidance:start -->
## Pi / tia usage guidance

- Prefer FFF-backed search tools: `find` for paths, `grep` for content, and `multi_grep` for OR searches. Use short bare identifiers plus constraints like `src/`, `*.ts`, or `*.{ts,tsx} !test/`; avoid shelling out to `rg`/`fd`/`find` unless FFF is unavailable.
- Use `tia pi` for full coding sessions: tools, sessions, extensions, FFF, fast-tools, skills/templates/themes, and normal pi behavior.
- Use `tia pi --mode json --no-session ...` only for stateless model-only streaming calls; it auto-routes to the slim `pi-stream-fast` path and skips tools/resources plus stock pi JSON compatibility.
- Do not force tool-using coding subagents through slim mode. For subagents that need tools or stock pi JSON events, use full JSON pi and reduce overhead with `--no-session --no-skills --no-prompt-templates --no-themes --no-context-files` where safe.
- For compatibility tests or consumers that need stock JSON events, disable the slim path with `TIA_DISABLE_FAST_STREAM=1`.
<!-- tia-runtime-guidance:end -->

## Comment Policy

- NEVER add comments to deleted code blocks.
- Do not add comments that reference context from the transcript.
- Avoid adding comments where not necessary.
