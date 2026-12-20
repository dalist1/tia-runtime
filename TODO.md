# TODO

## After v0.7.0 / `2026-09-atomic-runtime-v1`

- Close the atomic-generation human review gate (permissions, manifests, rollback receipts, dispatcher diff). Implementation, offline gates and the live upgrade are done; remaining items are tracked in [ATOMIC-UPGRADE-PLAN.md § Implementation status](ATOMIC-UPGRADE-PLAN.md#implementation-status).
- Profile cold transformation and normal multi-turn sessions (including FFF, event-loop delay, and context serialization) before making further caching or SDK substitutions. See the [runtime anatomy report](bench/history/runtime-boundaries-v1/README.md#next-first-principles-work).

## Pinned old Pi versions

- `TIA_PI_PACKAGE_VERSION=1.0.0` does not compile: `pi-coding-agent@1.0.0` declares `^1.0.0` ranges, which now resolve `pi-codemode` to a release that no longer exports what 1.0.0 imports. A host Pi 1.0.0 is unaffected, because its installed versions are copied. Pin a release that declares exact versions (1.10.0 does), or add a per-package override if an old pin is needed.
- tia's `read` text differs from stock Pi 1.10.0 in its truncation notices: stock counts a final newline as an extra empty line and reports the file's total line count (`[Showing lines 1-2000 of 5001 …]`, `[N more lines in file …]`), which needs a scan of the whole file; tia stops reading at the window. Matching it would cost the windowed read its speed advantage on large files, so it is left as a decision.
