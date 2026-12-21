# MeetWave feature and acceptance matrix

This matrix distinguishes code present from behavior verified against real infrastructure. A database table or API action alone is not proof of an end-to-end feature.

## Implemented in the repository

| Area | Current implementation | Verification status |
|---|---|---|
| Meeting lifecycle | Create, schedule, list, join by code, leave, end | Source contract checks only |
| Access | Private/unlisted/public meeting visibility, private invite checks | Source contract checks only |
| Identity | Supabase user verification in Edge Function; short-lived Tikora opener/parent token bridge | Source contract checks only; real Tikora host integration pending |
| Media | LiveKit room provisioning and room-scoped 30-minute tokens; camera, microphone and screen-share UI | Provider tests blocked; credentials intentionally untouched |
| Membership | Host/co-host roles, participant removal, attendance records | API source checks only |
| Invitations | Username discovery, two-way block filtering, expiring invite records | API source checks only; notification delivery pending |
| Chat | Authenticated message history/send and Realtime inserts | Source contract checks only |
| Preferences | Initial microphone/camera state, noise suppression and echo cancellation preferences | Source contract checks only |
| Polls | Create, vote, close, member-scoped Realtime reads | API/UI source checks only |
| Audience interaction | Q&A submission/voting/moderation, hand raising, constrained reactions | Source/contract CI only; live multi-user verification pending |
| Admission controls | Host-controlled waiting room queue, admit/deny, meeting lock/unlock | Source/contract CI only; live multi-user verification pending |
| Whiteboards | Create, list and JSON document update endpoints | Metadata/document API only; no drawing canvas or conflict resolution |
| Breakout rooms | Create, list, close and persist participant assignments | Metadata only; no SFU room switching or participant media relocation |
| Webinars | Create webinar and capacity-serialized registration | Registration API only; no webinar broadcast/host console |
| Prototype checks | HTTP health/room/lobby and WebSocket join/chat regression tests | Added to CI; execution not yet observed |

## Not yet implemented or not accepted

- Production-ready Tikora auth host integration, token renewal and revoked-session browser tests.
- Real media end-to-end tests across multiple networks/devices, TURN/SFU resilience and concurrency.
- Host mute-all, remote camera/mic permissions and full moderation queue workflows.
- Breakout room media switching, timers, broadcast-to-breakouts and return-to-main-room behavior.
- Collaborative whiteboard canvas, live strokes, cursors, undo/redo, export and conflict-safe persistence.
- Recording start/stop, participant consent, LiveKit Egress lifecycle, private object storage, playback/download authorization and retention deletion.
- Live captions, transcription, translation, AI summaries and action items.
- File uploads, malware scanning, private attachments and secure share links.
- Webinar registration pages, attendee management, Q&A, backstage, streaming destinations and analytics.
- Organization/team administration, SSO, SCIM, audit export, retention policies and policy controls.
- Calendar integrations, reminders, email/push notifications and Tikora notification delivery.
- Subscription/entitlement enforcement and billing integration.
- Native mobile applications and accessibility acceptance.
- Load, soak, abuse, penetration, privacy and disaster-recovery testing.

## Required release gates

1. Run the root HTTP/WebSocket tests and extraction contract checks.
2. Obtain successful GitHub Actions results for both test and standalone web build jobs.
3. Build the web app with the actual pinned dependencies and retain a lockfile.
4. Connect the real Tikora parent-window auth bridge and test expiry, refresh, revocation and origin isolation.
5. Reconcile the complete production Supabase migration history; review SQL and verify a restorable backup before any production write.
6. Deploy schema and Edge Function to an isolated non-production Supabase project first.
7. Configure the exact `MEETWAVE_ALLOWED_ORIGIN`; configure only authorized server-side provider variables.
8. Complete real multi-user media, recording, breakout, webinar and mobile tests.
9. Complete security, load, monitoring, rollback and operational acceptance.
10. Only then approve production deployment.

## Explicit safety boundary

No production database migration or Edge Function deployment is authorized by this repository work. Do not change Tikora LIVE services or LiveKit credentials. Provider-dependent tests remain blocked/unverified until separately authorized.
