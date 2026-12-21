# MeetWave architecture and delivery record

## Product boundary

MeetWave is a video-conferencing and collaboration feature inside Tikora. Tikora remains the platform brand. Tikora LIVE, including its LiveKit broadcast, co-host and Multi-Guest systems, is a separate product surface and must not be repurposed as MeetWave.

## Existing platform contracts

- React 19, TypeScript, Vite 8 and Capacitor 9 application.
- Supabase Auth and PostgreSQL 17.
- LiveKit JS client 2.26.3 in the web/mobile frontend.
- LiveKit server SDK 2.21.0 in existing Edge Functions.
- Existing Render services for Tikora web, API gateway, identity, social, messaging, notifications, media, moderation, commerce, admin, LIVE and the isolated LiveKit test console.
- Existing direct calls use tikora_calls and the existing livekit-token Edge Function. MeetWave must not reuse the direct-call or LIVE room tables.

## Initial architecture

1. MeetWave frontend is a dedicated screen/component in the existing React app.
2. meetwave-api is an authenticated Supabase Edge Function. It validates the user's Supabase JWT with auth.getUser(), uses service-role access only server-side, and owns meeting lifecycle and LiveKit token issuance.
3. PostgreSQL MeetWave tables are separate from live_rooms and tikora_calls.
4. LiveKit rooms use a meetwave- prefixed opaque room name. Participant identities use the opaque Tikora profile UUID.
5. Meeting media credentials are never exposed to the browser. Participant JWTs are short-lived and scoped to one room.
6. Meeting recordings must use private storage and the existing Egress pattern only after storage quota, Egress provider and consent requirements are verified.
7. The existing LiveKit test console remains isolated.

## Database objects introduced in the foundation migration

meetwave_meetings, meetwave_participants, meetwave_invitations, meetwave_messages, meetwave_attachments, meetwave_recordings, meetwave_transcripts, meetwave_breakout_rooms, meetwave_breakout_assignments, meetwave_whiteboards, meetwave_polls, meetwave_poll_responses, meetwave_webinars, meetwave_webinar_registrations, meetwave_attendance, meetwave_organizations, meetwave_teams, meetwave_organization_members, meetwave_user_settings and meetwave_audit_logs.

The MeetWave migration is not applied to production. Live Supabase migration history shows four repository migrations missing from the hosted history (20261221100000, 20261221110000, 20261221120000 and 20261221130000) and two hosted-only applied versions absent from Git (20261221100750 and 20261221100848). A read-only live-schema audit confirmed the effects of 20261221100000 (trigger-function client EXECUTE revokes), 20261221110000 (battle invitation and creator playlist RLS policy changes), and 20261221120000 (all 29 expected indexes) are already present, so those three are history-reconciliation candidates rather than missing schema changes. The effects of 20261221130000 are not present: the audio catalogue tables and private tikora-audio bucket are absent. The two hosted-only promotional coin campaign migrations need their source recovered and committed before local/remote migration history is reconciled. Do not apply the MeetWave migration until the migration chain is synchronized and the complete local replay passes.

## Implemented in the foundation branch

- Dedicated MeetWave screen and a responsive entry in Tikora's More feature directory.
- Instant meeting and scheduled meeting creation.
- Meeting list, public/unlisted/private access modes, code-based joining, username-based host invitations and block-aware invitee discovery.
- Authenticated meeting lifecycle API: create, list, join, leave, end.
- Server-side LiveKit project credential check before a join token is issued.
- Room-scoped, 30-minute LiveKit participant token.
- Microphone, camera and screen-sharing controls, participant video/screen-share tiles, meeting chat with Realtime updates.
- Database schema and RLS baseline, including a service-role-only row-locked join RPC.
- CI Deno type-check registration and MeetWave contract checks.
- Persistent, server-validated user preferences for microphone start state, camera start state, noise suppression, echo cancellation and screen-share availability; the saved media preferences are applied when joining.
- Host/co-host participant removal with server-side authorization, LiveKit room removal, participant/attendance state updates and audit logging.

## Known implementation limits and release gates

- The existing production LiveKit provider credentials were previously rejected by the provider. The join path intentionally returns 503 until the correct URL, API key and secret are configured for one LiveKit project.
- The foundation does not claim production audio/video validation. A real two-account join and bidirectional publish/subscribe test is still required.
- The migration is committed but not applied to production pending migration-history sequencing.
- The meeting API function must be deployed only after its migration is applied.
- The first screen does not yet provide invitation acceptance/notification workflows, waiting-room moderation, host/co-host role management, recording consent and processing, captions, transcription, webinar registration, breakout controls, whiteboard collaboration, organization administration, billing entitlements or comprehensive MeetWave settings.
- Meeting chat supports authenticated send/list operations and Supabase Realtime INSERT delivery for active meeting members.
- No end-to-end encryption claim is made.
- No Render service is created or deployed by this foundation branch. A dedicated service should be justified by measured traffic and isolation requirements, not created before there is a stable backend workload.

## Phase register

| Phase | Status |
|---|---|
| 01 Repository and architecture audit | Initial inspection complete; additional release inventory required |
| 02 Technical planning and dependency mapping | Foundation architecture documented |
| 03 Database architecture and migrations | MeetWave migration authored and passes local replay on current CI run; production application blocked by two hosted-only migration files and an unapplied audio-library migration; three other history gaps have verified schema effects and can be reconciled |
| 04 Backend APIs and service architecture | Core API, invitation search, moderation and persistent settings actions authored; production Edge Function not deployed |
| 05 LiveKit authentication and connectivity repair | Code path validates provider; provider credentials still blocked |
| 06 Meeting creation, joining and lifecycle | Core create/list/join/leave/end authored; not live-verified |
| 07 Audio and video conferencing | Client media controls authored; real media test pending |
| 08 Participant, host and co-host management | Host/co-host-authorized participant removal and audit logging implemented; co-host assignment, waiting-room, mute and camera moderation pending |
| 09 Screen sharing and presentations | Screen share control and track rendering implemented; presentation tools pending |
| 10 Meeting chat and file sharing | Authenticated text chat API/UI and Realtime INSERT delivery implemented; attachments and file sharing pending |
| 11 Scheduling, invitations and notifications | Basic scheduling and username-based private invitations implemented; acceptance notifications and calendar integration pending |
| 12 Breakout rooms and collaboration | Schema foundation only; runtime pending |
| 13 Recording, storage and playback | Schema foundation only; Egress integration pending |
| 14 Webinars, events and classrooms | Schema foundation only; runtime pending |
| 15 Captions, transcription and AI | Schema foundation only; provider integration pending |
| 16 Settings and preferences | Persistent preferences API and responsive UI implemented for microphone, camera, noise suppression, echo cancellation and screen sharing; broader device, privacy, captions and notification settings pending |
| 17 Enterprise administration and analytics | Schema foundation only; admin UI and analytics pending |
| 18 Tikora integration and monetization | Basic app navigation and profile identity; integrations/entitlements pending |
| 19 Security, performance and end-to-end QA | Static MeetWave contracts and responsive browser smoke pass; real provider, two-account media, security review and load tests pending |
| 20 PR, merge and deployment | PR #322 open; Android build and responsive browser smoke pass on a prior candidate, current full CI/migration replay still running; merge and production deployment gated |

## Acceptance policy

A feature is complete only when its implementation, database migration, security policy, automated tests, real provider test, monitoring and production deployment are verified. A schema table or interface is not evidence that its workflow is operational.
