# Secure Tikora authentication bridge

MeetWave uses Tikora as its identity provider. The standalone web app can be opened directly (users sign in with their existing Tikora credentials) or embedded inside Tikora with an in-memory access-token bridge. No duplicate user accounts are created.

## Embedded browser protocol

1. Tikora embeds `https://meetwave-web.onrender.com` in an iframe and passes its own exact `window.location.origin` as the `parentOrigin` query parameter.
2. The child validates the parent message origin against that exact `parentOrigin` value and verifies `event.source === window.parent`.
3. MeetWave sends `{ type: "MEETWAVE_AUTH_REQUEST", requestId }` to that exact parent origin.
4. Tikora accepts the request only when `event.origin` is the exact MeetWave origin and `event.source` is the iframe's `contentWindow`.
5. Tikora reads the current access token from its existing Supabase session and replies to the exact MeetWave origin with `{ type: "MEETWAVE_AUTH_RESPONSE", requestId, token }`.
6. MeetWave keeps the token in memory only and uses it as a bearer token for the independent MeetWave Edge API.
7. The Edge Function calls the Tikora Auth `/auth/v1/user` endpoint and derives the user subject from the verified response. A browser-supplied subject or profile ID is never trusted.

## Tikora host implementation

The Tikora component `src/MeetWave.tsx` implements the parent side. It checks both the exact origin and the iframe source before responding, obtains a fresh access token from the existing Supabase session, and never sends a refresh token, service-role key, database password or LiveKit secret.

## Direct access

When opened outside Tikora, the standalone MeetWave site presents a sign-in form backed by the existing Tikora Auth project. This uses the same Tikora account store and does not create a second identity system.

## Security properties and limitations

- Access tokens are not put in query parameters, localStorage, sessionStorage or cookies by the iframe bridge.
- The child requests a fresh access token for API calls; the parent verifies origin and source on every request.
- The public publishable keys in browser code are not authentication credentials.
- The Edge Function performs its own Tikora Auth user verification. Supabase gateway JWT verification is disabled for this function only because it must accept Tikora-issued tokens rather than tokens issued by the independent MeetWave project.
- The Edge Function CORS allowlist currently includes the deployed MeetWave origin and localhost development origins. A custom domain must be explicitly added.
- The bridge still requires real browser testing on the deployed Tikora domain, including expired/revoked sessions, iframe permission behavior and mobile camera/microphone permissions.
