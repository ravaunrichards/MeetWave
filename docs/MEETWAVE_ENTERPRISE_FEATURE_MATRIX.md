# MeetWave enterprise feature matrix and release gates

This matrix distinguishes implemented source, CI-verified behavior, partial foundations and production acceptance. A database table or UI label is not evidence that a provider-backed feature works end-to-end.

## Implemented source foundations

| Capability | Current implementation | Validation boundary |
|---|---|---|
| Meeting lifecycle | Create, schedule, join by code, visibility, host end, participant leave | API contract checks and web build; provider media still separate |
| Identity | Tikora-issued short-lived access token bridge, exact-origin validation, server-side Supabase user verification | Browser build and source contracts; production Tikora host must still be wired |
| Live media | LiveKit token issuance, room-scoped grants, camera, microphone, screen share, participant tiles | Not provider-verified; LiveKit credential work is intentionally skipped |
| Meeting chat | Persisted messages, membership checks, Realtime updates | Source contracts; hosted schema/function not deployed |
| Invitations | Tikora username discovery, block-aware filtering, private invitations and expiry | Source contracts; hosted schema/function not deployed |
| Host roles | Host/co-host assignment, participant removal, audit entries | API source and contract checks |
| Preferences | Start muted/camera off, echo cancellation, noise suppression, screen-share setting | API source and contract checks |
| Polls | Create, vote, close, list and Realtime refresh | CI source checks; hosted database not deployed |
| Whiteboards | Meeting-scoped freehand drawing canvas, colour/pen-size controls, undo/clear, persisted strokes and Realtime refresh | Basic drawing is implemented and CI-verified; advanced shapes, text, cursors and export remain partial |
| Breakout rooms | Create, list, assign and close room records | Assignment persistence only; no SFU participant migration |
| Webinars | Registration creation, capacity-limited registration and attendance listing | Database RPC/API source; no separate webinar broadcast or audience stream |
| Q&A | Submit, list, vote, moderate and Realtime refresh | Source in PR; hosted migration/function not deployed |
| Hand raising | Participant state, host/co-host queue and Realtime updates | Source in PR; hosted migration/function not deployed |
| Reactions | Constrained reaction vocabulary, API rate limit and Realtime feed | Source in PR; hosted migration/function not deployed |
| Waiting room | Host toggle, participant queue, admit/deny, membership checks and Realtime queue refresh | Source in PR; hosted migration/function not deployed |
| Meeting lock | Host can lock/unlock new admissions; existing members can rejoin | Source in PR; hosted function not deployed |

## Partial or not yet implemented

- Host/co-host moderation: mute all, request unmute, disable participant camera, remove/restrict, lock meeting, prevent re-entry, moderator handoff.
- True breakout room media routing, countdown, broadcast message and return-to-main-room controls.
- Advanced whiteboard tools: shapes, text, laser pointer, multi-user cursors and export.
- Recording/Egress start-stop lifecycle, consent prompts, private object storage, signed playback, downloads and retention/deletion automation.
- Captions, live transcription, translation, searchable transcript, AI summaries and action items.
- File upload, malware scanning, storage policy, sharing permissions and expiry.
- Screen annotation, remote control and shared presentation mode.
- Webinar stage, attendee broadcast, registration management, Q&A moderation, analytics and post-event follow-up.
- Calendar integrations, recurrence management, reminders and notification delivery.
- Native mobile acceptance and accessibility testing.
- Enterprise SSO/SAML/OIDC, SCIM, organization/team administration, role policies, audit export and compliance controls.
- Production security review, penetration testing, abuse controls, load/concurrency tests, disaster recovery and observability.

## Release phases

1. Repository and ownership separation.
2. Standalone build and repeatable CI.
3. Tikora identity bridge and origin trust.
4. Meeting API and data ownership.
5. Meeting lifecycle and invitations.
6. Realtime chat and participant presence.
7. Host/co-host roles and moderation.
8. Waiting room and admission policies.
9. Polls, Q&A, reactions and hand raising.
10. Whiteboard collaboration.
11. Breakout-room media routing.
12. Webinar stage and attendee experience.
13. Recording/Egress and consent.
14. Captions, transcription and AI meeting outputs.
15. File sharing and presentation tools.
16. Calendar, reminders and notifications.
17. Enterprise administration, SSO and organization controls.
18. Analytics, audit and retention.
19. Security, accessibility, load and recovery verification.
20. Production rollout, monitoring and rollback validation.

## Hard production gates

- Reconcile all production Supabase migration history before any migration write.
- Verify a restorable backup/PITR and a tested rollback plan.
- Review SQL grants, RLS policies, SECURITY DEFINER functions and storage access.
- Configure exact browser origins in both web build and Edge Function secrets.
- Confirm Tikora host sends short-lived access tokens only to the exact MeetWave origin and handles refresh/sign-out.
- Verify media provider configuration separately; do not alter existing LiveKit credentials without explicit authorization.
- Run real two-user and multi-user tests across desktop/mobile and restrictive networks.
- Validate recording consent, private storage, retention, deletion and access logs.
- Run security, load, accessibility and failure-recovery tests.
- Deploy only after all blocking checks pass and monitor the rollout.

## Status rule

CI success means the checks in the workflow passed. It does not mean production Supabase migrations are applied, Edge Functions are deployed, media works with provider credentials, mobile devices pass, or the full enterprise feature set is complete.
