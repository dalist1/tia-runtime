# Benchmarks

Runtime **v0.7.0** · `2026-09-atomic-runtime-v1`

## Stock Pi versus ESM bytecode

Fresh **Pi 0.87.1** results and validation: [stock/bytecode comparison](bench/history/stock-bytecode-v1/README.md). ESM bytecode is **enabled by default** in v0.6.0; use `TIA_PI_BYTECODE=0` to disable it. Tested on Linux with Bun 1.4.3. Startup improves substantially, but warm turns do not consistently improve. The retained benchmark report describes the pre-release opt-in state; [RELEASE.md](RELEASE.md) owns current release/dependency status.

```bash
# Use an isolated, version-pinned package tree. This does not install over your runtime.
bun run bench:latency --stock /absolute/path/to/pi-coding-agent results-stock-builds
bun run bench:latency --slice results-stock-builds/config.json results-stock-coding.json fastTools coding
bun run bench:latency --plan results-stock-coding.json
taskset -c 2 bun run bench:latency --run results-stock-coding.json results-stock-coding
```

Choose an available CPU; `taskset` is Linux-specific. `--stock` builds bytecode off/on from identical inputs and selects the package's published Node bin, not an older unbundled entry or slim substitute. Both tool profiles retain read/write/edit/bash; `fastTools=false` uses stock tools. Resource discovery and persistence remain enabled. Node's compile cache is isolated and warmed; the cold-transform slice resets Jiti only. Node version, published JS hashes, compiled-input fingerprint, companion hash and cache counts are retained. Stock-vs-compiled comparisons explicitly include runtime/entrypoint differences; they are not attributed solely to bytecode.

## Granular latency

```bash
bun run bench:latency --init results-latency/config.json
bun run bench:latency --slice results-latency/config.json results-latency/one.json transformCache coding
bun run bench:latency --plan results-latency/one.json
bun run bench:latency --run results-latency/one.json results-latency/one-run
```

`--slice <config> <new-config> <axis|baseline> [scenario]` varies one parameter and preserves the baseline. Progress prints after every process. `maxDurationMs` defaults to **60000**; interrupted/expired runs retain partial evidence but cannot report success. Change the budget explicitly for longer confirmations.

- **15 runtime/request axes:** persistence, skills, prompts, themes, context, fast tools, FFF modes, transform caching, thinking, cache retention, transport, and four slim-output controls. `--plan` prints supported values, scope, exclusions and exact run counts.
- **Five build axes:** lazy Jiti, syntax/whitespace/identifier minification, bytecode. `--build <pi-package> <new-build-dir>` screens them; append `grid` for all 32 combinations. Use generated `targets.json` in a config, preferably two targets at a time.
- Config designs: `oat`, `pairs` (all two-factor combinations), `grid` (bounded Cartesian product). First axis value = baseline. Named slices avoid long global sweeps.
- Scenarios: `paced`, `coding`, `burst-long-context`, `sparse`, `slow-consumer`.
- Metrics: launch/readiness, request setup, first text, per-delta delivery p50/p95/p99/max, inter-delta gaps, completion tail, CPU/output bytes, four-tool continuations and warm RPC turns.
- Exact text, tool results, file bytes, completion, cache state and source/binary hashes are checked. Raw JSONL samples and exact synthetic request bodies are retained with hashes; errors/timeouts never become fast samples.

**Scope:** local Anthropic SSE, dummy credentials, telemetry off. Deltas are not model tokens; pipe receipt is not terminal paint. Provider thinking/cache/transport axes measure request construction, not reasoning quality, real cache hits or WebSocket performance. Only RPC measures warm sessions; slim cannot run coding tools. Use compiled binaries or an explicitly isolated launcher installation—not your shared workstation launcher. Unknown controls fail validation; inapplicable axes are reported.

**Statistics:** seeded randomized AB/BA blocks, same-code controls and 10,000 paired bootstrap resamples. Multiple-comparison intervals are exploratory, not automatic tuning recommendations. Inspect `controlWarnings`, tail latency and CPU, then confirm a shortlist independently. No user settings are changed.

**Cache correction:** `JITI_FS_CACHE` is boolean. Current harnesses isolate through `TMPDIR` and `JITI_RESPECT_TMPDIR_ENV=1`, checking cache files before/after. Historical records are unchanged; earlier directory-valued cache settings did not prove isolation.

## Full tool-loop comparisons

[Pi 1.0.0 tool-loop review](bench/history/tool-loop-v1/README.md): a repeated ~7%
patch-heavy full-loop improvement, 1.43× ten-file patch execution and 4.90× collapsed
diff rendering. Basic/search/long-session loops did not establish speedups. See the
confirmation, control warnings and limitations rather than extrapolating microbenchmarks.

For extension comparisons, point both RPC targets at the same isolated compiled
executable and build metadata, and set each target's `fastTools` to its source snapshot.
The top-level `fastTools` remains the default. New optional configuration fields:

- Scenario `toolWorkload`: `basic` (default), `patch` (ten 100 KB files), `files`
  (small copy/drain/remove chain), or `search` (actual FFF find/grep). All require
  `tools: true`; patch requires fast tools, search requires an enabled `fffMode`
  and explicit `fffExtension`.
- `helperDir`: an isolated directory containing `fastcopy` and `fastdrain`. Binary
  hashes are retained; helpers are exposed only inside disposable agent fixtures.
- `traceTools: true`: opt-in diagnostic extension with child-clock execution/hook,
  context/request and response/settlement boundaries. Use separately from primary
  speedup runs: instrumentation adds overhead, and parallel tool durations overlap.
- `targetComparisons[].warmProcessMeans`: paired comparisons of each process's mean
  warm-turn latency, excluding its first turn. Do not treat turns from one process
  as independent replicates.

RPC completion waits for `agent_settled`. Requests are journaled exactly, but only
summary data is retained between processes to bound benchmark memory. These additions
do not disable normal Pi resources or measure terminal painting/provider latency.

## Earlier parameter screening (Pi 0.85.0)

[Machine-readable index, checksums and validation](bench/history/latency-v1/index.json).

| Completed suite | Checked processes | Prompts | Tool calls |
|---|---:|---:|---:|
| Same-source build grid, isolated caches | 576 | 1,152 | 2,304 |
| Slim parameter screening | 612 | 612 | 0 |
| Corrected cache-only coding slice | 20 | 60 | 240 |

Pi **0.85.0**, Bun **1.4.3**, Linux, CPU affinity 2. Two build-control warnings prevent a blanket performance claim. The best alternative build's coding first-text ratio was **1.02× [0.96, 1.10]**: inconclusive, so full minification and lazy Jiti remain the defaults. Immediate slim flushing did not consistently outperform microtask coalescing. No universal lowest-latency or live-model speedup is claimed.

The cache slice confirmed actual cold/warm separation: mean RPC readiness **324 ms warm**, **1,040 ms cold**, **1,000 ms caching disabled** (four measured rounds; exploratory). This is cache-state sensitivity, not a newly shipped 3× speedup. The earlier misisolated full sweep and interrupted rerun are excluded from completed evidence.

## Tuning controls

| Scope | Variables | Defaults |
|---|---|---|
| Build/install | `TIA_PI_MINIFY_SYNTAX`, `TIA_PI_MINIFY_WHITESPACE`, `TIA_PI_MINIFY_IDENTIFIERS` | `1`; each accepts `0`/`1` |
| Build/install | `TIA_PI_BYTECODE` | `1`; unsupported compilers fail before binary replacement; set `0` to opt out |
| Build/install | `TIA_DISABLE_LAZY_JITI` | `0`; set `1` to bundle the transformer |
| Slim only | `TIA_STREAM_FLUSH` | `microtask`; optional `immediate` |
| Slim only | `TIA_STREAM_DELTA_CHARS`, `TIA_STREAM_OUTPUT_CHARS` | `96`, `16384`; integers 1–1048576 |
| Slim only | `TIA_STREAM_CONTROL_DELAY_MS` | `4`; integer 0–100 |

Full-runtime bytecode explicitly preserves **ESM** (including `import.meta`, top-level await and dynamic imports). Bun's implicit CJS bytecode format is not compatible with Pi. Unsupported compilers still fail before binary publication; use `TIA_PI_BYTECODE=0` to opt out. No automatic fallback hides a failed candidate.

Thresholds count UTF-16 code units. Text bypasses the control timer. Verification/backpressure handling stays enabled. Resource removal changes functionality; it is not automatically recommended.

## Other benchmarks

[Patch planning review](bench/history/offset-patch-planner-v1/README.md): planning patches by
offset makes a ten-file patch 1.46× faster pinned to one CPU and 1.92× unpinned, and a
five-file multi-edit 1.34× and 1.62×. Reads, writes, single edits and rendering are
unchanged. This is per-operation latency; the full tool loop was not re-measured. The same
review records two encoding defects fixed in patch and multi-edit.

[Fast-tool correctness review](bench/history/fast-tools-review-v1/README.md): multi-file patch
regressions, fault-injected writes, shell parity, and a measured 1.34× ten-file-patch
speedup. Atomic exact edits add about 0.06 ms median latency; read/write changes were
inconclusive. See the retained evidence and safety boundaries before generalizing.

```bash
bun run bench:runtime <before-bin> <after-bin> <pi-package> <output.json> 12 5
bun run bench:tools <before-extension.ts> <output.json> 12 200 60
bun run bench:writer
bash bench/feedback-loop.sh
bash bench/hyperfine-tia-loopback.sh
```

Retained historical gains: [full startup: ~47 ms saved](bench/history/runtime-boundaries-v1/README.md); [targeted oversized-tail reads: 70–274×](bench/history/read-bounds-v1/README.md). These are workload-specific and must not be multiplied into agent/model speedups.
