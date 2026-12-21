# MeetWave deployment environment contract

This document lists variable names and ownership. It deliberately contains no credentials or invented production values.

## Standalone web frontend

| Variable | Required | Purpose |
|---|---:|---|
| `VITE_SUPABASE_URL` | Yes | Tikora Supabase project URL used by the browser client |
| `VITE_SUPABASE_ANON_KEY` | Yes | Public Supabase anon/publishable key only |
| `VITE_TIKORA_ORIGIN` | Yes | Exact HTTPS origin of the signed-in Tikora parent window |
| `VITE_TIKORA_APP_URL` | Yes | Tikora return/navigation URL |

The current MeetWave authentication bridge keeps a short-lived Tikora access token in memory only. The parent must validate `event.source` and `event.origin`, answer `MEETWAVE_AUTH_REQUEST`, and send the token only to the exact MeetWave origin. Do not put a refresh token or private key in browser configuration.

## Supabase Edge Function

Supabase injects the standard project variables into deployed Edge Functions:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

The MeetWave API additionally requires:

| Variable | Required | Purpose |
|---|---:|---|
| `MEETWAVE_ALLOWED_ORIGIN` | Yes | Exact browser origin serving the MeetWave frontend; CORS fails closed if unset |
| `LIVEKIT_URL` | Provider-dependent | LiveKit WebSocket endpoint |
| `LIVEKIT_API_KEY` | Provider-dependent | Server-side LiveKit API key |
| `LIVEKIT_API_SECRET` | Provider-dependent | Server-side LiveKit API secret |

LiveKit values must be supplied only through the authorized server-side secret store. Never expose them through `VITE_*`, source files, logs or client responses. Per the current user instruction, LiveKit credential repair/configuration is intentionally skipped; media provider tests remain blocked/unverified.

## Prototype server

The root prototype reads `PORT` (defaults to 3000). It is an unauthenticated in-memory WebRTC starter and must not be deployed as the production MeetWave API.

## Configuration validation

- Origins must be exact origins (scheme + host + optional port), not wildcard URLs or path-bearing URLs.
- Use HTTPS in production.
- Keep Tikora's origin separate from the MeetWave frontend origin.
- Never invent values for the production Supabase project, provider endpoint or secrets.
- A successful frontend build with example values does not prove production environment configuration.
