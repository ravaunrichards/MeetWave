# MeetWave

**Independent enterprise meeting and collaboration product, using Zoom as the primary feature and experience reference.**

Tikora remains the main social platform. MeetWave is the meeting feature only. Tikora LIVE remains separate and its existing broadcast services, tables and workflows are not replaced.

## Live project layout

- `apps/web/`: standalone responsive web application and meeting dashboard.
- `supabase/functions/meetwave-api/`: authenticated MeetWave API Edge Function.
- `database/migrations/`: MeetWave-owned schema migrations.
- `database/snapshots/`: canonical final RLS policy snapshot.
- `apps/api/`: independent Node API service foundation; not yet deployed as the active API.
- `integrations/tikora/`: earlier extraction/reference material.
- `server.js`, `public/`: preserved unauthenticated peer-to-peer prototype; development fixture only.
- `docs/`: architecture, Zoom parity, security, deployment and execution records.

## Current live infrastructure

- MeetWave Supabase project: `phdnmwkyycstykjxocsr`, Canada Central, currently ACTIVE_HEALTHY.
- Active API: Supabase Edge Function `meetwave-api` (version 5 at last deployment).
- Web application: https://meetwave-web.onrender.com (Render static site; first deployment LIVE).
- Tikora authentication is shared; the embedded Tikora experience uses a secure in-memory postMessage token bridge. Direct standalone access supports sign-in with existing Tikora credentials.
- MeetWave owns its separate database. Tikora's existing production database and Tikora LIVE remain untouched.

## Implemented API and UI foundations

Meeting creation/listing/retrieval, meeting-code joining, scheduling, secure email-token invitations, participant access, host settings, waiting-room admission, participant removal with LiveKit room eviction when configured, co-host promotion, chat policy, polls/voting, Q&A/moderation, breakout-room metadata/assignment, hand raise, reaction feed and waiting-room admission polling.

The frontend includes Tikora sign-in, dashboard, meeting creation/scheduling, meeting room, participant list, chat, polls and Q&A. Audio/video and screen sharing connect through LiveKit when valid server-side credentials are configured.

## Current release blockers

- LiveKit server secrets have not been configured in the MeetWave project. The API fails closed for media rather than using fake credentials. Real audio/video, screen share, recording and reconnect tests are not accepted.
- The Supabase project is on the Free plan and remains development/staging until production backup/restore, operational and billing decisions are approved.
- Render API Blueprint planning returned `need_payment_info`; the Edge Function is currently the active API. The Node API service is not deployed.
- The static site's deployment from main commit `631f33addeecf273e56d9791cd42b03db21abc3f` is LIVE; auto-deploy remains disabled.
- Email delivery, signed outgoing webhooks, distributed rate limiting, SSO/SCIM, recording Egress lifecycle, transcription/captions/AI, calendar integration and full webinar/admin operations remain incomplete.
- No two-account browser acceptance, mobile device matrix, load test, penetration test or disaster-recovery rehearsal has passed.

## Development

Root prototype:
```bash
npm install
npm test
npm start
```

Independent API:
```bash
cd apps/api
npm install
npm test
npm run check
```

Web app is static HTML/CSS/ES modules in `apps/web/`. CI checks frontend syntax/smoke tests and Deno type-checking for the Edge Function.

## Security

- The Edge Function validates the Tikora access token against Tikora Auth and derives identity from the verified response.
- MeetWave-owned tables have RLS enabled and forced; direct table grants to `anon` and `authenticated` are revoked.
- Browser code contains only public publishable keys. Never expose the Supabase service-role key, database password or LiveKit API secret.
- Never deploy the root unauthenticated in-memory prototype as the production API.
- A green build, schema migration or function deployment is not proof of Zoom parity or production acceptance.

See `docs/EXECUTION_STATUS_2026-12-21.md` for the phase-by-phase status and release gates.
