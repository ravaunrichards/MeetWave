# Tikora ↔ MeetWave authentication bridge

MeetWave does not create a second user account system. The Tikora host authenticates the user and hands the active Supabase session to the embedded MeetWave origin using `window.postMessage` with an exact target origin.

Message sent by Tikora:

```ts
{
  type: 'TIKORA_AUTH_SESSION',
  accessToken: string,
  refreshToken: string
}
```

MeetWave validates the parent window source, exact configured origin, message shape and token lengths, then asks Supabase to validate the session through `auth.setSession`. The MeetWave Edge Function independently validates the bearer token with `auth.getUser()`.

MeetWave sends `MEETWAVE_READY`, `MEETWAVE_AUTHENTICATED` or `MEETWAVE_AUTH_ERROR` to the exact trusted origin. Wildcard origins are not accepted.

## Required configuration

- Browser build variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TIKORA_APP_URL`, `VITE_TIKORA_ALLOWED_ORIGINS`.
- Edge Function secret: `MEETWAVE_ALLOWED_ORIGINS` with exact permitted browser origins.
- Existing Supabase session signing and project configuration remain authoritative.

The anon key is public by design. Never put the Supabase service-role key, LiveKit API key/secret or private signing key in a `VITE_*` variable.

## Tikora host requirements

1. Wait for `MEETWAVE_READY` from the exact MeetWave iframe window and expected origin.
2. Send the current access and refresh tokens using `postMessage(payload, exactMeetWaveOrigin)`.
3. Refresh and re-send the session after auth token refresh.
4. Stop sending tokens when the user signs out and reload or clear the embedded MeetWave session.
5. Validate `event.source` and `event.origin` on all messages from MeetWave.

This is a session-sharing bridge for controlled origins, not a general OAuth authorization-code flow. For a separate identity provider or Supabase project, implement a short-lived, single-use server-to-server token exchange instead. The bridge alone does not prove the production Tikora host is configured.
