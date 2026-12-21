# MeetWave — Zoom-led enterprise product reference and parity specification

**Product:** MeetWave, the independent meeting and collaboration product integrated with Tikora.  
**Primary benchmark:** Zoom Workplace Meetings, Zoom Webinars and Zoom enterprise administration.  
**Status:** Product requirements and acceptance target; not a claim that the listed capabilities are already implemented.

## 1. Product direction

MeetWave should match the breadth and quality expectations of a modern Zoom-style conferencing product while retaining its own visual identity, workflows and implementation. Zoom is the primary feature and interaction reference; it is not a code, brand, asset or UI-copy source. MeetWave must not use Zoom trademarks or imply affiliation.

Product principles:
- Join meetings reliably from browser, desktop and mobile with minimal friction.
- Make audio/video quality, participant control, privacy and accessibility first-class.
- Give hosts predictable controls and participants clear feedback.
- Make meeting, webinar, classroom and enterprise workflows share a consistent foundation.
- Keep Tikora as the sole consumer identity and platform social graph.
- Keep MeetWave independently buildable, deployable, observable and operable.

## 2. Benchmark evidence

The following public Zoom materials were reviewed on 2026-12-21. Features and availability can vary by Zoom plan, account configuration, client platform and release version; MeetWave entitlements must be explicit and must not assume every Zoom feature is available to every Zoom customer.

- Zoom Meetings feature overview: https://www.zoom.com/en/products/virtual-meetings/features/free-video-conferencing/
- Zoom host/co-host controls: https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0065164
- Zoom participant management: https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0065566
- Zoom participant controls: https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0062674
- Zoom user-level meeting settings: https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0061300
- Zoom SSO: https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0060673
- Zoom SCIM 2 API: https://developers.zoom.us/docs/api/scim2/
- Zoom product updates: https://www.zoom.com/en/products/whats-new/?Product=Zoom+Workplace

Benchmark capabilities include customizable gallery and speaker views, pin/spotlight, screen and app sharing, simultaneous sharing options, annotation, breakout assignment, virtual backgrounds, reactions, waiting rooms, participant controls, recording, captions/transcripts, polls/quizzes, whiteboards, meeting documents, webinar workflows, SSO and SCIM identity provisioning.

## 3. Meeting experience parity

### 3.1 Discovery, scheduling and join
- Home dashboard with upcoming, previous, personal-room and invited meetings.
- Instant meeting, scheduled meeting, recurring series, personal room and meeting templates.
- Calendar invitations, time-zone handling, RSVP, reminders, reschedule/cancel and guest join.
- Stable meeting links, short meeting IDs, optional passcodes, lobby and dial-in information.
- Browser join without requiring a second MeetWave account; optional native-app handoff.
- Pre-join device check: camera preview, microphone input meter, speaker test, device selectors, background preview, network status and accessibility options.
- Waiting room, direct join, passcode, authenticated-only join, locked meeting and host-before-join policy.

### 3.2 Live audio/video
- Adaptive audio/video with simulcast/SVC where supported, congestion control, bandwidth estimation and reconnect.
- Gallery, speaker, side-by-side, floating/minimized and spotlight layouts; participant pinning is local unless host spotlight is applied.
- Camera/microphone selection, mute state, device switching, push-to-talk and audio output controls.
- Noise suppression, echo cancellation, gain control and background-noise handling, with browser/device capability fallbacks.
- Virtual backgrounds, blur, optional effects and background preview; do not promise unsupported browser GPU effects.
- Network quality indicators, packet loss/jitter/RTT diagnostics, reconnect state and media troubleshooting.
- Phone dial-in/PSTN bridge as a separately provisioned telephony capability, not an assumed LiveKit feature.
- Live streaming to approved destinations as a controlled host capability, with separate authorization and destination secrets.

### 3.3 Sharing and presentation
- Entire screen, application window, browser tab and system audio where the browser/OS supports it.
- Single-share and policy-controlled multi-share modes.
- Share pause/resume, presenter view, optimized motion/video mode and clear sharing indicators.
- Co-annotation, pointer/laser pointer, shapes, text and participant annotation permissions.
- Remote control only after explicit participant request and affirmative consent; immediate revocation and audit trail.
- File/document share with malware scanning, file type/size policy, expiring authorization and download audit.
- Shared documents and whiteboards with presence, cursors, undo/redo, versioning and export.

### 3.4 Participant and host controls
- Participant list, role labels, invite, rename, mute, request unmute, stop video, remove and controlled re-entry.
- Host, co-host, alternative host, presenter and attendee roles with scoped capabilities.
- Assign/transfer host with confirmation and safe behavior when the host disconnects.
- Lock/unlock, waiting-room enablement, admit individually/all, deny, remove, suspend participant activities and report abuse.
- Participant permissions for screen share, chat, private chat, annotation, reactions, rename and unmute.
- Host moderation queue, hand raises, nonverbal reactions and visible moderation audit events.
- Clear distinction between participant-local controls and controls that affect the whole meeting.

### 3.5 Engagement and collaboration
- Meeting chat with public/private policy, replies, reactions, moderation, file attachments and retention controls.
- Polls, multi-question polls, quizzes, anonymous responses where permitted, launch/close/results and export.
- Q&A with upvotes, moderation, private-to-host questions and answered status.
- Breakout rooms with manual/random/self-select/pre-assigned grouping, timers, broadcast messages, help request and return to main room.
- Collaborative whiteboard with drawing, text, shapes, sticky notes, templates, cursors, comments and export.
- Live collaborative notes/docs and meeting agenda.
- Focus mode, interpretation channels and accessibility-oriented controls.

## 4. Recording, accessibility and AI

### 4.1 Recording
- Explicit host authorization and clear pre-recording consent/notice.
- Local recording only where client capability and user permission allow.
- Cloud recording through LiveKit Egress or an approved media pipeline.
- Separate audio/video tracks where supported, layouts, thumbnails, processing state and failure recovery.
- Private storage, signed time-limited playback/download, participant access policy, retention, deletion and legal hold.
- Recording activity indicator and audit trail. Stop recording when required consent is withdrawn or policy requires it.

### 4.2 Captions and transcripts
- Live captions, language selection, speaker attribution where supported and accessible controls.
- Durable transcript as a separate artifact from ephemeral live captions.
- Search, download, retention and role-based transcript access.
- Translation/interpreting as an explicitly configured capability with supported-language disclosure.
- Accessibility testing for keyboard navigation, screen readers, captions, focus order and contrast.

### 4.3 AI meeting assistance
- Consent-aware transcription ingestion and summarization.
- Summary, key decisions, topics, action items, owners and due dates.
- Search/query over an authorized meeting transcript.
- Human review/edit/approval before sharing AI-generated outputs.
- Clear provenance linking each extracted item to transcript segments.
- Organization-level opt-in, retention controls, provider selection and deletion.
- Never train or share user data across organizations without explicit policy and authorization.

## 5. Webinar, classroom and event parity

- Webinar registration page, custom questions, approval, capacity, waitlist and confirmation/reminder delivery.
- Host, co-host, panelist and attendee roles; backstage/green room and stage promotion.
- Attendee view optimized for one-to-many broadcast; panelist interaction separately permissioned.
- Moderated Q&A, polls, surveys, chat policy, hand raises and attendee engagement analytics.
- Recording, replay, attendance reports, registration conversion and post-event follow-up.
- Classroom mode with instructor/presenter, student permissions, breakout groups, attendance, polls, assignments and durable learning materials.
- Event sessions, multi-session agenda, registration, check-in and calendar integration.

## 6. Enterprise administration and governance

- Organization, team, user, group, role and policy management.
- Tikora identity federation; optional SAML/OIDC SSO for enterprise tenants.
- SCIM user/group provisioning and deprovisioning where enabled by the identity provider.
- Domain controls, invite restrictions, session policies, MFA enforcement via identity provider and device/session revocation.
- Meeting templates, default security policies, recording/transcript policy and data residency settings.
- Usage dashboards, meeting quality reports, attendance, webinar analytics, storage consumption and subscription entitlements.
- Audit logs for authentication, meeting creation, role changes, moderation, recording, export, admin actions and policy changes.
- Retention, deletion, legal hold, privacy export, incident response and organization offboarding.
- RBAC and tenant isolation enforced at API and database layers, not only in UI.

## 7. Tikora-specific integration contract

- Tikora remains the source of consumer identity, username, profile presentation, social graph, blocks, platform messaging, notifications and subscription relationship.
- MeetWave stores a stable external Tikora subject identifier only; it must not create a duplicate account or password.
- MeetWave uses versioned APIs and signed webhooks; it must not directly query Tikora-owned tables in the independent deployment target.
- Tikora blocks and privacy rules must be applied before invitee discovery, direct invitation, profile display and meeting contact suggestions.
- Tikora notifications deliver invitation/reminder/recording-ready events only after user and organization policy checks.
- Tikora Live remains a distinct broadcasting product. MeetWave may interoperate through explicit room/session handoff or shared media infrastructure, but must not rename, replace or change Tikora Live broadcast workflows.

## 8. Quality attributes and acceptance gates

- Reliability: health checks, dependency checks, graceful degradation, reconnect and tested rollback.
- Media: real multi-party audio/video and screen-share tests on supported desktop/mobile browsers and restrictive networks.
- Security: authorization on every resource, short-lived scoped media tokens, rate limiting, replay protection, input validation, audit, secret isolation and penetration tests.
- Privacy: consent, least privilege, tenant boundaries, data retention/deletion and transparent AI/recording behavior.
- Performance: load/soak tests, meeting join latency, media startup, event delivery and recording pipeline throughput.
- Accessibility: keyboard-only, screen reader, caption usability, contrast and responsive layouts.
- Operations: structured logs, traces, metrics, alerting, runbooks, backup/restore, disaster recovery and incident response.
- Compatibility: mobile, desktop, browser support matrix and graceful fallback when platform capabilities are unavailable.

A feature is accepted only when its frontend workflow, backend authorization/business logic, persistence or provider integration, telemetry, documentation and automated/manual tests work end-to-end. UI-only controls, schema-only records, mocks and CI type-checks do not qualify.

## 9. Implementation sequencing

P0 — Foundation and production safety:
1. Independent MeetWave API service and data ownership boundary.
2. Tikora identity federation and API/webhook contracts.
3. Secure meeting lifecycle, invitations, room authorization and LiveKit adapter.
4. Real-time presence/chat, host/co-host roles, waiting room and participant controls.
5. Desktop/mobile meeting experience, screen/app sharing and reconnect.

P1 — Core Zoom parity:
6. Scheduling/recurrence, notifications, calendar.
7. Breakout rooms with real SFU participant migration.
8. Polls, Q&A, whiteboards, annotations and files.
9. Recording/Egress, private storage, playback and consent.
10. Captions/transcripts and accessibility.

P2 — Enterprise and events:
11. Webinar stage, registration, panelists, analytics and replay.
12. Classroom and event workflows.
13. AI summaries/action items with consent and provenance.
14. Organization administration, SSO/SCIM, audit, retention and entitlements.
15. Usage/quality analytics, performance, security and recovery hardening.

P3 — Advanced differentiation:
16. PSTN dial-in, interpretation, simultaneous share, focus mode and remote control where supported.
17. Advanced media diagnostics, quality automation, native client handoff and enterprise integrations.

The original 20 project phases remain the release governance sequence. This product sequence is a feature dependency plan inside those phases, not a replacement for the 20 phases.
