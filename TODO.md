# TODO

## After v0.7.0 / `2026-09-atomic-runtime-v1`

- Close the atomic-generation human review gate (permissions, manifests, rollback receipts, dispatcher diff). Implementation, offline gates and the live upgrade are done; remaining items are tracked in [ATOMIC-UPGRADE-PLAN.md § Implementation status](ATOMIC-UPGRADE-PLAN.md#implementation-status).
- Profile cold transformation and normal multi-turn sessions (including FFF, event-loop delay, and context serialization) before making further caching or SDK substitutions. See the [runtime anatomy report](bench/history/runtime-boundaries-v1/README.md#next-first-principles-work).

## Installer blockers found 2026-12-20

`bash test.sh` stops at stage 1 of 14 on a machine with Bun 1.5.1-canary.1, host Pi 1.10.0 and no `npm`. An untouched `10abfca` stops the same way, so these are not caused by the [patch planning change](bench/history/offset-patch-planner-v1/README.md).

- Resolving a channel tag such as `@ff-labs/pi-fff@nightly` requires `npm`; a Bun-only machine cannot run a default install.
- With FFF pinned, a host Pi 1.10.0 cannot be matched: `pi-client`, `pi-protocol` and `pi-server` publish no 1.10.0, and the installer expects one version across the package set.
- With Pi pinned to 1.0.0 (the last validated version), compilation fails because `pi-codemode` no longer exports what `pi-coding-agent@1.0.0` imports.
