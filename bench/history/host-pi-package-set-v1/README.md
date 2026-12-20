# Host Pi package set and stock tool definitions (2026-12-20)

Bun 1.5.1-canary.1, host Pi 1.10.0, i7-1360P, Linux 7.0. No `npm`, `node` or `zig` on the machine.

## What changed

- The installer used to force eight `@earendil-works` packages to one version. Pi 1.10.0 no longer publishes `pi-client`, `pi-protocol` or `pi-server` at 1.10.0, and it added `pi-codemode`, `pi-mcp` and `pi-schema`, so no install could match the host. The generation now installs only `pi-coding-agent`, takes the `@earendil-works` closure it declares, and, with a host Pi, pins each package to the version the host has installed. Every dependency edge is checked against its declared range.
- Channel tags (`latest`, `nightly`) resolve with `bun info` instead of `npm view`.
- `read`, `write` and `bash` spread the stock tool definition and replace only `execute`. `read` and `bash` return the `structuredContent` that the stock output schema declares; `write` declares no output schema, as stock does not. A parameter set the fast path does not know is delegated to the stock tool.

## Results

| Check | Result |
| --- | --- |
| `bash test.sh` (14 stages, disposable HOME) | passed; it stopped at stage 1 before this change |
| `bun test` | 205 pass, 3 skip (need `zig` or `node`), 0 fail |
| Fault matrix, SIGKILL at every phase | 16 of 16 contained ([rows](fault-matrix-sigkill.json.gz)) |
| Fault matrix, inputs and SIGTERM at every phase | 20 of 20 contained ([rows](fault-matrix-inputs-sigterm.json.gz)) |
| Provider request, stock Pi 1.10.0 vs tia | `read`, `bash`, `write` and the deferred placeholder byte-identical; `edit` differs by design (description, schema, strict) |
| Resolved package sets | host 1.10.0: all eight packages 1.10.0, identical to the host tree; pinned 0.87.1: declared closure at 0.87.1 |

Before the change the request differed in all four tool definitions: `read` and `edit` lost strict sampling (`integer`/`minimum` schema), and the stock prompt snippets and guidelines for `read`, `write` and `bash` were missing.

## Startup (exploratory)

15 alternating rounds after 2 warm-ups, not CPU-pinned, loopback Anthropic endpoint, [raw medians](startup.json.gz):

| Command | Stock Pi 1.10.0 (`bun cli.js`) | tia generation |
| --- | --- | --- |
| `--version` | 171 ms | 65 ms |
| one JSON turn, full mode | 236 ms | 164 ms |

## Open

- `read` truncation notices still differ from stock; see [TODO.md](../../../TODO.md#pinned-old-pi-versions).
- Auto-sync triggers on a `pi-coding-agent` version change only. A host that updates a sibling package alone keeps the generation's copy until the next `pi-coding-agent` release or a reinstall.
