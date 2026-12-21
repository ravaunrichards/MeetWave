# MeetWave database deployment record

Dedicated project: `phdnmwkyycstykjxocsr` (Supabase, ca-central-1, ACTIVE_HEALTHY), created in the Tikora organization. The project is separate from Tikora's production project.

Applied migration names:
1. `meetwave_core_0001`
2. `meetwave_collaboration_suite_0002`
3. `meetwave_rls_hardening_0003`
4. `meetwave_policy_consolidation_0004`
5. `meetwave_interaction_controls_0005`
6. `meetwave_hand_raise_policy_cleanup_0006`
7. `meetwave_transactional_operations_0007`

Source-controlled schema files:
- `database/migrations/0001_meetwave_core.sql`
- `database/migrations/0002_meetwave_collaboration_suite.sql`
- `database/migrations/0005_meetwave_interaction_controls.sql`
- `database/migrations/0006_meetwave_hand_raise_policy_cleanup.sql`
- `database/snapshots/meetwave_rls_final_policies.sql` (canonical policy snapshot after live policy consolidation)

The live database has all 19 MeetWave tables. All MeetWave-owned tables have RLS enabled and forced; anon/authenticated direct table grants are revoked. The last security advisor check returned no critical findings; warning-severity advisor checks returned no warnings after policy consolidation.

Migration history note: migrations 0003 and 0004 were applied through the Supabase management interface; their consolidated final state is captured in the policy snapshot rather than duplicated as sequential source files. Before a fresh-project automated replay, reconcile the snapshot with the exact remote migration history.

Do not store the MeetWave database password, service-role key or LiveKit secret in Git.
