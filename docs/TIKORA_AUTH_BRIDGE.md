# Secure Tikora authentication bridge

MeetWave does not create a second user identity store. The standalone web app requests a short-lived Tikora Supabase access token from the trusted Tikora parent window.

## Browser protocol

1. Tikora opens MeetWave in a new window (or embeds it in a trusted iframe).
2. MeetWave sends `{ type: "MEETWAVE_AUTH_REQUEST" }` to the exact configured `VITE_TIKORA_ORIGIN`.
3. Tikora verifies the requesting window and responds using the exact MeetWave origin:
   `{ type: "TIKORA_MEETWAVE_AUTH", accessToken: "<short-lived user access JWT>" }`.
4. MeetWave accepts the message only from the configured origin and its opener/parent window, rejects malformed/near-expiry tokens, and keeps the token in memory only.
5. Every Edge Function request sends that token as its bearer authorization. The function calls Supabase Auth `getUser()` and derives the user ID from the verified identity.

## Tikora host example

The host must obtain the current signed-in user's access token from its existing Supabase auth session. It must not send a refresh token, service-role key, LiveKit API secret, or another user's token.

```ts
const meetWaveOrigin = "https://<your-meetwave-host>";
const popup = window.open(meetWaveOrigin, "meetwave", "popup,width=1280,height=800");

window.addEventListener("message", async (event) => {
  if (event.origin !== meetWaveOrigin || event.source !== popup) return;
  if (event.data?.type !== "MEETWAVE_AUTH_REQUEST") return;

  const { data, error } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (error || !accessToken) return;

  popup?.postMessage(
    { type: "TIKORA_MEETWAVE_AUTH", accessToken },
    meetWaveOrigin
  );
});
```

Use the actual deployed MeetWave origin in place of the placeholder and configure the same exact Tikora origin in `VITE_TIKORA_ORIGIN`. The host must ensure its access token is short-lived enough for the intended session and re-send a fresh token after a new authorization request. Configure COOP/CSP so the intended opener relationship is preserved, or use the iframe parent route.

## Security properties and limitations

- No token is stored in localStorage, sessionStorage, cookies or URL parameters by the MeetWave bridge.
- Message origin and source window are both checked.
- The Supabase anon key is public and is not an authentication credential.
- The Edge Function must verify every token and authorize every requested meeting operation.
- This bridge is not a production identity proof until tested against the deployed Tikora origin, auth configuration, browser isolation headers and real expired/revoked sessions.
