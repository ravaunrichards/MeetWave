# Tikora integration snapshot

This folder contains the extracted MeetWave implementation from Tikora PR #322.

- `web/MeetWave.tsx` and `web/meetwave.css`: original React screen snapshot.
- `supabase/functions/meetwave-api/index.ts`: authenticated Edge Function snapshot.
- `supabase/migrations/20261221140000_meetwave_core.sql`: database migration snapshot.
- `scripts/check-meetwave.mjs`: original contract test snapshot.

This is not yet a self-contained deployable application. The React component imports the Tikora Supabase client from `./lib/supabase`; the adapter and integration host are not included in this extraction. The SQL migration depends on the existing Tikora `profiles`, `blocks`, auth and Supabase schemas. Do not apply it to a different database without adapting and reviewing dependencies. Do not apply it to production until migration history and recovery are verified.

LiveKit provider credentials remain intentionally untouched. The Edge Function is not deployed by this extraction.
