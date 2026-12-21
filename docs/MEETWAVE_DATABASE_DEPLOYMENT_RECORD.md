# MeetWave database migration record

The dedicated Supabase project `phdnmwkyycstykjxocsr` was created in the Tikora organization in `ca-central-1` and confirmed `ACTIVE_HEALTHY`.

Applied migrations:
- `meetwave_core_0001`: core meetings, participants and explicit access records; forced RLS.
- `meetwave_collaboration_suite_0002`: meeting settings, invitations, waiting room, messages, polls, Q&A, breakout rooms, recording metadata, webinars and audit log; revoke public API table grants and grant server role.
- `meetwave_rls_hardening_0003`: optimized core policies and added RLS policies to collaboration tables.

The repository migration files are the source-controlled record. The database project is isolated from Tikora's existing production Supabase project. Do not put the database password, service role key or LiveKit secret in Git.
