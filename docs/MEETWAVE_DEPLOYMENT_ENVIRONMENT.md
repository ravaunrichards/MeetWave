# MeetWave deployment environment contract

This file lists configuration ownership without storing credentials.

## Standalone web frontend

The current static app uses public configuration constants in `apps/web/app.js`:
- Tikora Supabase URL and public publishable key (used for existing-account sign-in and user verification).
- MeetWave Supabase URL and public publishable key (used as the Edge API gateway `apikey` header).
- MeetWave Edge Function URL.
- Exact MeetWave origin: `https://meetwave-web.onrender.com`.

These values are public client configuration, not secrets. If either public key is rotated or a custom domain is added, update the app and Edge Function allowlist together. Never put service-role keys or LiveKit secrets in browser code.

## Tikora embedded session bridge

Tikora embeds the standalone web app with a `parentOrigin` parameter. The parent verifies the exact MeetWave origin and iframe source, then responds to `MEETWAVE_AUTH_REQUEST` with a short-lived access token from its existing Tikora Supabase session. MeetWave keeps that token in memory only and requests a fresh token for API calls. Direct standalone access uses Tikora email/password sign-in.

## MeetWave Supabase Edge Function

Supabase injects `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the deployed function. The service role is server-side only and is never returned to clients.

Optional server-only LiveKit secrets:
- `LIVEKIT_URL`
- `LIVEKIT_API_KEY`
- `LIVEKIT_API_SECRET`

These three values must belong to the same LiveKit project. They have not been configured in MeetWave yet. The join endpoint can establish a collaboration-only participant session, returning `mediaConfigured: false`, until all three are present. Audio/video and screen sharing remain unavailable. Do not replace them with placeholders.

## Optional Node API service

`apps/api/` is an alternate independent Node/PostgreSQL API foundation and is not the active deployed API. It requires `DATABASE_URL`, `TIKORA_JWKS_URL`, `TIKORA_ISSUER`, `TIKORA_AUDIENCE`, `MEETWAVE_ALLOWED_ORIGINS` and the three server-only LiveKit values. Its Render Blueprint could not be planned because the workspace requires payment information for the Starter web service. Do not deploy it with blank or placeholder values.

## Prototype server

The root `server.js` reads `PORT` (default 3000). It is an unauthenticated in-memory WebRTC prototype, not the production API.
