# MeetWave API service

Independent Node.js API foundation for MeetWave. This service owns meeting APIs and MeetWave database objects; it does not query Tikora-owned tables.

## Current scope

- Tikora JWT verification using a configured JWKS endpoint, issuer and audience.
- Exact-origin CORS allowlist.
- Health/readiness endpoints.
- Versioned meeting create/list/read APIs.
- Required idempotency key for meeting creation.
- Server-side LiveKit room token issuance after membership checks.
- Dedicated PostgreSQL schema with forced row-level security policies and explicit subject access grants.
- Graceful shutdown and structured error responses.

This is an initial backend foundation, not the complete Zoom-parity product. Scheduling recurrence, invitations, organization tenants, moderation, chat, breakout SFU migration, recordings, webinars, captions, AI, admin and analytics are separate implementation work.

## Run

```sh
cp .env.example .env
npm install
npm test
npm run check
npm start
```

Use a dedicated MeetWave PostgreSQL database. Never point `DATABASE_URL` at the Tikora production database. Apply `../../database/migrations/0001_meetwave_core.sql` using a migration owner. Create a separate non-superuser runtime role with no `BYPASSRLS`, and grant only the required SELECT/INSERT/UPDATE privileges on `mw_meetings`, `mw_participants` and `mw_meeting_access`. The runtime role must not own these tables.

## API v1

- `GET /healthz`, `GET /readyz`
- `POST /api/v1/meetings` (requires `Idempotency-Key`)
- `GET /api/v1/meetings`
- `GET /api/v1/meetings/:meetingId`
- `POST /api/v1/meetings/:meetingId/join`

Every protected request requires a valid Tikora bearer token. The server verifies signature, issuer, audience and expiry; the client cannot supply its own identity subject.

## Deployment

A Render Blueprint is provided at repository root as `render.yaml`, with auto-deploy disabled and required secret values left for authorized configuration. It is not safe to deploy until a dedicated MeetWave database exists, real Tikora issuer/audience/JWKS values are confirmed, the migration is applied and reviewed, the runtime role is configured, and real multi-user tests pass. The Render service must not be created with placeholder values. LiveKit credentials must be server-side and verified to belong to the same LiveKit project.
