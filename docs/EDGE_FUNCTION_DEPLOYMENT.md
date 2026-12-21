# MeetWave Edge Function deployment configuration

The function requires the standard Supabase Edge Function environment values for its connected project:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side only)

It also requires an exact browser origin:
- `MEETWAVE_ALLOWED_ORIGIN` — one HTTPS origin, no path and no wildcard.

The LiveKit server values are the existing provider configuration and are intentionally not changed by this work. Do not paste them into GitHub, frontend environment variables, CI logs or this repository.

Deploy the function only after its database migration has been reviewed and applied to the intended non-production environment. Production rollout requires migration reconciliation, verified backup/rollback and real authenticated integration tests.
