# MeetWave Edge Function deployment record

Function: `meetwave-api`  
Project: `phdnmwkyycstykjxocsr`  
Status at last verification: `ACTIVE`, version 12  
Gateway JWT verification: disabled for this function because it accepts Tikora-issued tokens and performs its own Tikora Auth verification.

## Authentication

The function requires a bearer token. It calls the Tikora Auth `/auth/v1/user` endpoint with the Tikora public publishable key and the supplied access token. It derives the subject from the verified user response. It never trusts a client-supplied subject.

The MeetWave Supabase project injects its own `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; the latter remains server-side. The function performs explicit meeting membership and role checks for each action. Meeting creation uses an advisory transaction lock for idempotency; admission locks the meeting row and checks capacity atomically; question voting is de-duplicated transactionally. When LiveKit secrets are configured, host removal calls RoomService.RemoveParticipant and ending a meeting calls RoomService.DeleteRoom. Waiting-room participants can poll their own admission status; chat restrictions, webinar registration limits and breakout assignment membership are enforced. When LiveKit secrets are configured, host removal calls RoomService.RemoveParticipant and ending a meeting calls RoomService.DeleteRoom. Waiting-room participants can poll their own admission status; chat restrictions, webinar registration limits and breakout assignment membership are enforced.

## CORS

Allowed browser origins currently include:
- `https://meetwave-web.onrender.com`
- `http://localhost:5173`
- `http://localhost:3000`

A custom domain must be added explicitly in the function source and redeployed.

## LiveKit

Optional server-side secrets:
- `LIVEKIT_URL`
- `LIVEKIT_API_KEY`
- `LIVEKIT_API_SECRET`

They are not configured in this project yet. Media join fails closed with `MEDIA_NOT_CONFIGURED`; no fake values are used. Configure all three in the MeetWave Supabase Edge Function secret store only after verifying they belong to the same LiveKit project.

## Release gates

Real authenticated multi-user API tests, LiveKit media tests, mobile/browser permission tests, load tests, signed webhook delivery, rate limiting and production backup/restore acceptance remain outstanding. The Edge Function deployment alone is not production acceptance.
