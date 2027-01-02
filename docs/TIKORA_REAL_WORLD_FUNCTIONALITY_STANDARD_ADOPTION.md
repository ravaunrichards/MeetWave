# TIKORA engineering standard adoption — MeetWave

This repository is governed by the mandatory [TIKORA Real-World Functionality, Device Resource Integration & Zero-Dead-Feature Standard](https://github.com/ravaunrichards/Tikora/blob/main/docs/TIKORA_REAL_WORLD_FUNCTIONALITY_STANDARD.md).

## Repository-owned acceptance scope

Authenticated video meetings, host/guest media, permissions, controls and reconnect/recovery workflows.

## Mandatory rules

- No dead controls, fake data, simulated operational states or decorative functionality presented as real.
- Use real backend, database, authentication, authorization, storage and service integrations.
- Use device resources only through supported platform APIs and explicit user permissions.
- Report actual operational states, failures, unavailable services and unconfigured integrations honestly.
- Preserve existing working behavior and avoid unnecessary rebuilds or duplicate services.
- Test real user workflows end-to-end; builds and deployments alone do not prove completion.

## Local verification

- Acceptance ledger: `quality/tikora-functional-acceptance.json`
- Static policy validator: `scripts/check-tikora-functional-standard.mjs`
- CI workflow: `.github/workflows/tikora-functional-standard.yml`
- Local check: `node scripts/check-tikora-functional-standard.mjs`
- Release gate: `node scripts/check-tikora-functional-standard.mjs --release-gate`

This repository begins in **audit-required** status. That is not a completion claim. A workspace may be marked verified only after every applicable evidence category has passing, inspectable evidence tied to the exact tested commit. A device or real-time category may be marked not applicable only with a reason, reviewer and review date. Release readiness remains blocked until the ledger is fully verified.
