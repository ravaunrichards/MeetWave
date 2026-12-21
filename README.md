# MeetWave

**Independent enterprise meeting and collaboration platform, designed for integration with Tikora.**

Tikora remains the main social platform. MeetWave is the name of this meeting product only. Tikora LIVE remains a separate product and its existing broadcasting services, room tables and workflows must not be replaced.

## Repository layout

- `server.js`, `public/`: existing standalone WebRTC starter, preserved as the initial runnable prototype.
- `integrations/tikora/web/`: extracted React MeetWave experience from the merged Tikora implementation.
- `integrations/tikora/supabase/functions/`: extracted authenticated MeetWave API Edge Function.
- `integrations/tikora/supabase/migrations/`: extracted MeetWave database migration.
- `integrations/tikora/scripts/`: foundation contract checks.
- `docs/`: architecture, integration and release records.

## Current state and important distinction

The existing root application is a **prototype** using peer-to-peer WebRTC with an eight-participant cap and in-memory rooms. It is preserved for continuity, not represented as an enterprise-ready media platform.

The Tikora React/Edge Function/Postgres foundation has been copied into `integrations/tikora/` from the merged implementation in `ravaunrichards/Tikora` PR #322. This is an extraction snapshot; the React component still expects a Tikora Supabase client adapter and must be wired through the integration package before it can build standalone.

The migration has **not** been applied to production. The Edge Function has **not** been deployed to production. Provider connectivity, real multi-user audio/video, recording, Egress, mobile and enterprise workflows are not certified.

## Development

Root prototype:
```bash
npm install
npm test
npm start
```

Requires Node.js 20+. Browser media access requires localhost or HTTPS.

## Security

- Never put LiveKit API secrets or Supabase service-role keys in browser code.
- Use short-lived room-scoped media tokens generated server-side.
- Use private recording storage and expiring signed URLs.
- Do not claim end-to-end encryption without a complete audited design.
- Do not apply production migrations until migration history is reconciled, SQL is reviewed, and a restorable backup/rollback plan is verified.
- The current user instruction is to skip LiveKit credential repair; preserve existing Tikora LIVE configuration and report media-provider tests as blocked until separately authorized.

## Tikora integration contract

MeetWave must consume Tikora identity through a documented, server-validated integration contract. Do not create duplicate user accounts or bypass Tikora authorization. Keep Tikora LIVE and direct-call tables separate from MeetWave meeting data.
