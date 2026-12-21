# MeetWave API Contract v1 — implementation target

**Status:** Draft contract for implementation and integration review. The current Edge Function is an action-dispatch prototype and does not yet implement this versioned REST surface.

## 1. Service boundary

- Base path: `/api/v1`.
- MeetWave owns meeting, participant, invitation, chat, poll, whiteboard, breakout, webinar, attendance, recording and audit behavior.
- Tikora remains the identity provider and source of social relationships, profile presentation, platform notifications and platform moderation decisions.
- No second Tikora account is created.
- MeetWave stores the stable Tikora subject identifier as an external identity reference. MeetWave services must not read or write Tikora-owned tables directly in the final independent deployment.
- Tikora data needed by MeetWave is obtained through documented APIs or signed events, not cross-database writes.

## 2. Authentication and authorization

Every user endpoint requires a verified Tikora-issued access token or a short-lived MeetWave session exchanged from a verified Tikora assertion. Verification must enforce issuer, audience, signature, expiry, not-before and subject. The server derives the subject from the verified token; clients may not submit an authoritative user ID.

Authorization is checked on every request:
- `meetings:read`, `meetings:create`, `meetings:join`, `meetings:manage`
- `participants:manage`, `chat:read`, `chat:write`
- `collaboration:write`, `recordings:manage`, `webinars:manage`
- `organizations:manage`, `admin:meetwave`

Meeting membership, host/co-host role, meeting state, organization boundary and resource ownership are evaluated server-side. Tikora admin privileges do not automatically grant MeetWave organization access; explicit mappings are required.

## 3. HTTP conventions

- JSON request and response bodies; UTF-8.
- HTTPS only in production.
- Every response includes `requestId`.
- Errors use a stable object: `{ "error": { "code": "...", "message": "...", "requestId": "..." } }`.
- Do not return provider secrets, raw SQL errors, stack traces or internal service credentials.
- Pagination uses opaque `cursor` and bounded `limit` (default 25, maximum 100).
- All timestamps are RFC 3339 UTC.
- Mutating requests support `Idempotency-Key`; required for create, invite, registration, poll submission and recording lifecycle commands.
- Rate limits are enforced per subject, organization, IP and endpoint class. Return HTTP 429 with `Retry-After`.

## 4. REST resources

### Meetings
- `POST /meetings` — create instant or scheduled meeting.
- `GET /meetings` — list meetings visible to the caller.
- `GET /meetings/{meetingId}` — meeting details, subject to access policy.
- `PATCH /meetings/{meetingId}` — update title, description, schedule and supported settings.
- `POST /meetings/{meetingId}/join` — request admission and receive a short-lived room-scoped media token only after authorization.
- `POST /meetings/{meetingId}/leave` — leave and close attendance segment.
- `POST /meetings/{meetingId}/end` — host/co-host authorized end.
- `POST /meetings/{meetingId}/lock` and `POST /meetings/{meetingId}/unlock` — host-controlled admission lock.

### Participants and invitations
- `GET /meetings/{meetingId}/participants`
- `PATCH /meetings/{meetingId}/participants/{participantId}`
- `DELETE /meetings/{meetingId}/participants/{participantId}`
- `POST /meetings/{meetingId}/invitations`
- `GET /invitations`
- `POST /invitations/{invitationId}/accept`
- `POST /invitations/{invitationId}/decline`
- `GET /directory/invitees` — Tikora-mediated, privacy- and block-aware discovery; only fields permitted by Tikora policy are returned.

### Waiting room and interaction
- `GET /meetings/{meetingId}/waiting-room`
- `POST /meetings/{meetingId}/waiting-room/requests`
- `POST /meetings/{meetingId}/waiting-room/{participantId}/admit`
- `POST /meetings/{meetingId}/waiting-room/{participantId}/deny`
- `POST /meetings/{meetingId}/hand-raises`
- `DELETE /meetings/{meetingId}/hand-raises/me`
- `GET|POST /meetings/{meetingId}/questions`
- `POST /meetings/{meetingId}/questions/{questionId}/votes`
- `PATCH /meetings/{meetingId}/questions/{questionId}`
- `POST /meetings/{meetingId}/reactions`

### Chat and collaboration
- `GET|POST /meetings/{meetingId}/messages`
- `POST /meetings/{meetingId}/attachments`
- `GET /meetings/{meetingId}/attachments/{attachmentId}`
- `GET|POST /meetings/{meetingId}/polls`
- `POST /meetings/{meetingId}/polls/{pollId}/responses`
- `PATCH /meetings/{meetingId}/polls/{pollId}`
- `GET|POST /meetings/{meetingId}/whiteboards`
- `PATCH /meetings/{meetingId}/whiteboards/{whiteboardId}`
- `POST /meetings/{meetingId}/breakout-rooms`
- `GET /meetings/{meetingId}/breakout-rooms`
- `PATCH /meetings/{meetingId}/breakout-rooms/{breakoutRoomId}`
- `POST /meetings/{meetingId}/breakout-rooms/{breakoutRoomId}/assignments`

### Recording, webinars and enterprise
- `POST /meetings/{meetingId}/recordings` — start only after consent and host authorization.
- `POST /meetings/{meetingId}/recordings/{recordingId}/stop`
- `GET /recordings/{recordingId}`
- `GET /recordings/{recordingId}/playback` — short-lived authorized URL only.
- `POST /webinars`, `GET /webinars/{webinarId}`, `POST /webinars/{webinarId}/registrations`
- `GET /organizations`, `POST /organizations`, `PATCH /organizations/{organizationId}`
- `GET|POST /organizations/{organizationId}/teams`
- `GET /organizations/{organizationId}/audit-logs`

## 5. Realtime event contract

Authenticated WebSocket/SSE connections are scoped to the verified subject and explicitly authorized meeting memberships. Events are versioned and carry `eventId`, `eventType`, `schemaVersion`, `occurredAt`, `meetingId` and a minimal payload.

Initial event types:
- `meeting.created`, `meeting.updated`, `meeting.started`, `meeting.ended`
- `participant.joined`, `participant.left`, `participant.removed`, `participant.role_changed`
- `waiting_room.requested`, `waiting_room.admitted`, `waiting_room.denied`
- `chat.message_created`, `poll.created`, `poll.response_recorded`
- `whiteboard.updated`, `breakout.assignment_changed`
- `recording.started`, `recording.processing`, `recording.ready`, `recording.failed`
- `webinar.registration_created`

Clients must tolerate duplicate, delayed and out-of-order delivery and reconcile with the REST resource.

## 6. Signed Tikora webhooks

Webhook envelopes include `id`, `type`, `schemaVersion`, `occurredAt`, `subject`, and a minimal `data` object. Requests use HMAC-SHA256 over timestamp + raw body, a key identifier, constant-time signature comparison, a bounded replay window and unique delivery IDs. Receivers persist delivery IDs for deduplication, retry with exponential backoff and dead-letter after the configured retry policy. Secrets are independently rotated and never logged.

Initial inbound event types:
- `tikora.user.disabled`
- `tikora.user.deleted`
- `tikora.profile.updated`
- `tikora.relationship.blocked`
- `tikora.notification.requested`
- `tikora.subscription.entitlement_changed`

Only explicitly approved event types are consumed. Unknown versions/types are safely rejected or quarantined without granting access.

## 7. Current implementation gap

The current Edge Function exposes a single POST endpoint with an `action` field. It currently contains action handlers for meeting lifecycle, chat, invitee search/invitation, participant removal, settings, co-host assignment, polls, whiteboards, breakout-room metadata, webinar registration, attendance, Q&A, hand raising, reactions, meeting lock and waiting-room controls. It has no idempotency-key implementation or signed webhook receiver, and organization membership is not yet enforced as a first-class tenant boundary. The current implementation still queries Tikora Supabase `profiles` and related tables, so it is not yet independently deployable under this contract.

This document is a target contract, not a claim that the routes, webhooks or guarantees above are already implemented.
