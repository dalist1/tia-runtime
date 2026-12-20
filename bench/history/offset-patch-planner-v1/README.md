# Patch planning by offset, and encoding safety

Measured 2026-12-20 with the repository's Pi 0.85.0 development dependencies, Bun 1.5.1-canary.1, Linux, i7-1360P, tmpfs, fsync off. Baseline: `10abfca`.

## What changed

- **Patch planning works on offsets.** `applyUpdate` split every file into one string per line (a regular-expression pass plus a mapped copy) and pushed every unchanged line back one at a time. It now scans newline offsets once, compares hunk lines in place, and copies each unchanged run as a single slice. Exact hunk matching allocates nothing.
- **The generic diff skips shared text in blocks.** `lineDiff` indexed and compared every line of both versions. It now finds the shared start and end with native block comparisons, counts their newlines once for both versions, and walks only the changed lines and their context.
- **Planning reads bytes, validates them and decodes once.** Patch and multi-edit read through `readFileSync` plus `isUtf8` instead of `Bun.file(path).text()`, which was both the slower read and the cause of the two encoding defects below.

Verified writes, preflight and per-write stale-file checks, mutation queues, rollback, hooks and the diff text are unchanged.

## What was wrong

All three defects predate this change and were found while reviewing the planner.

| Case | Before | Now |
|---|---|---|
| Patch or multi-edit of a file that is not valid UTF-8 (a Latin-1 `é`, byte `e9`) | Applied, and rewrote that byte as `ef bf bd` on a line the edit never named | Refused before any write; the error names the single exact edit, which replaces bytes in place |
| Patch or multi-edit of a file with a byte order mark | Always failed with "file changed after preflight"; the file stayed intact | Applied; the mark is kept, including when line 1 changes |
| Single-edit diff directly below an empty first line | The ` 1 ` context row was missing from the displayed diff | Row shown; the written file was always correct |

Cause of the first two: `Bun.file(path).text()` strips a byte order mark and replaces invalid sequences, while the stale-file check re-reads with `readFileSync`. A marked file never compared equal, and an invalid file compared equal after both sides were replaced, so the lossy text was written back.

## Measurements

Per-operation tool latency from `bench/tool-benchmark.ts`: a fresh worker process per workload and source, 12 alternating AB/BA pairs, 100 measured calls after 30 warmups, every result checked. **49,920 checked results per run, zero failures.** Medians are shown; the ratio is the geometric mean of paired round-mean ratios with a 10,000-resample bootstrap 95% interval.

| Workload | Pinned to CPU 2 | Unpinned |
|---|---|---|
| Ten 100 KB files, numbered hunks | 2.383 → 1.523 ms | **1.46×** [1.45, 1.48] | 3.061 → 1.471 ms | **1.92×** [1.87, 1.97] |
| Ten 100 KB files, apply-patch hunks | 2.520 → 1.562 ms | **1.48×** [1.45, 1.51] | 3.171 → 1.513 ms | **1.95×** [1.89, 2.01] |
| Five-file exact multi-edit | 0.817 → 0.647 ms | **1.34×** [1.30, 1.38] | 1.154 → 0.646 ms | **1.62×** [1.55, 1.69] |
| One 100 KB file, numbered hunk | 0.280 → 0.184 ms | **1.30×** [1.24, 1.36] | 0.349 → 0.164 ms | **1.84×** [1.77, 1.92] |

The pinned run follows the repository's protocol. The unpinned run is closer to normal use, where the old asynchronous read also paid for a thread hand-off. The two apply-patch and multi-edit workloads are new in this change; both sources run them.

The twelve read, write, single-edit and render workloads are outside the rewritten paths; the single edit only gained the context-row fix. Their ratios span 0.99× to 1.11× pinned and 0.81× to 1.03× unpinned, and the harness classifies all of them as inconclusive. Two unpinned point estimates sit below parity: `write-1MiB-verified` at 0.97× [0.95, 1.00] and `read-line-limit-giant-tail` at 0.81× [0.52, 1.26]; pinned they are 1.01× and 1.07×.

**This is not agent-loop latency.** The ten-file patch saves about 0.9 ms pinned and 1.6 ms unpinned per call. The [full tool-loop review](../tool-loop-v1/README.md) measured that loop at about 20 ms without a provider, so the loop was not re-measured here and no end-to-end or live-model speedup is claimed.

Exploratory single-process stage timings (unpinned, not paired) for the ten-file patch: planning without disk 0.92 → 0.33 ms, diff 0.46 → 0.17 ms, planning read per file 31 → 20 µs. What remains is mostly the read-back-verified atomic write (about 42 µs per file) and the two stale-file checks (about 27 µs per file), which are the safety contract and were left alone.

## Equivalence with the previous planner

[differential.ts.gz](differential.ts.gz) runs both sources on the same inputs; [differential.txt.gz](differential.txt.gz) holds the output for the final source. Two seeded runs, **zero mismatches**:

- every pair of texts up to six characters over `a`, `b` and newline, including absent files: 1,196,835 diffs per run;
- 40,828 larger diffs per run with CRLF, Unicode, long shared runs and edits at the 64 and 4,096 character block edges;
- 150,000 random patches per run against random three-file trees, comparing the planned result or the exact error message. Most of these exercise refusal paths; successful plans are the minority.

Files with a byte order mark are excluded from that comparison because their behavior changed on purpose.

## Validation

- **204 unit tests: 201 passed, 3 skipped, 0 failed.** The skipped tests build native helpers with `zig` or launch `node`; neither is installed on the measuring machine, and those tests now skip visibly instead of failing with `ENOENT`. The native helpers are unchanged.
- Nine new tests in `scripts/fast-tools-properties.test.ts`: 800 seeded trees against an independent edit script in both patch formats, 500 corrupted patches that must apply exactly as planned or leave the tree byte-identical, a rename or partial-write fault at every position of mixed update, delete, move and add patches, both encoding cases, and the diff against a line-by-line reference.
- Shell syntax, `bun fmt --check`, `bun lint`, `bun check` and the runtime asset manifest pass.
- **`bash test.sh` does not pass on this machine and was not used as evidence.** It stops at stage 1 of 14 during install, and an untouched checkout of `10abfca` stops the same way. The three causes are recorded in [TODO.md](../../../TODO.md#installer-blockers-found-2026-12-20). The installer fault matrix was not rerun; installer, transaction and store code did not change.

## Limits

- Files that are not valid UTF-8 can no longer be patched or multi-edited. That is the safe outcome, not full support for other encodings.
- Files that use a lone carriage return as their line ending still fail to match and are refused without a write, as before.
- One CPU model, one filesystem, warm page cache. Cold disk, other platforms, real provider latency and terminal painting are not covered.

## Retained evidence

[index.json](index.json) lists each file with its SHA-256 and size. The two benchmark result files have the checkout path replaced by `<repo>`; nothing else differs from the harness output.
