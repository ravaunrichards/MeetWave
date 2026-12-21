# ADR-001 — Independent MeetWave data ownership with Tikora identity federation

**Status:** Proposed architecture decision for implementation. No production migration is authorized by this ADR.

## Context

The current MeetWave extraction lives in a dedicated GitHub repository, but its Edge Function uses the Tikora Supabase project and its SQL migrations create `public.meetwave_*` tables with foreign keys into Tikora `profiles`. This preserves one identity but creates runtime and deployment coupling to Tikora's database and migration chain.

The product requirement is independent MeetWave development, maintenance, testing, versioning and deployment while retaining Tikora as the identity provider and platform.

## Decision

1. MeetWave owns its own database instance/project and migration history when the standalone backend is implemented.
2. MeetWave stores a stable external subject identifier for each Tikora user (the verified Tikora user UUID) as a non-owning identity reference. It does not create a second login, password store or duplicate Tikora account.
3. MeetWave-owned meeting records reference MeetWave identity-mapping records, not foreign keys into Tikora tables.
4. Tikora profile display data, social graph, block decisions, notifications and entitlements are accessed through authenticated, versioned Tikora APIs or signed webhooks. MeetWave does not directly query Tikora `profiles`, `blocks`, `auth.users` or other platform tables.
5. A server-side identity federation adapter validates Tikora issuer, audience, signature, expiry and subject. If the Tikora token format cannot be independently validated safely, use a short-lived, audience-restricted token exchange at a Tikora-owned endpoint.
6. MeetWave data access is tenant-scoped. Every organization-owned record carries an organization boundary where applicable; database policies and service authorization enforce it.
7. The current three SQL migrations are treated as an extraction snapshot and must be adapted, not blindly applied, when the independent database is provisioned.

## Consequences

- MeetWave can deploy its application and database without deploying Tikora services.
- Tikora remains the single source of user identity and social relationships.
- Cross-platform API availability and webhook delivery become explicit dependencies with health monitoring and retry behavior.
- A one-time migration/adaptation is required before production.
- The current Edge Function and UI integration must be refactored to use the MeetWave API contract instead of Tikora Supabase table access.
- No existing Tikora LIVE, direct-call, social, messaging or identity table is modified by this decision.

## Security and release gates

- Prove token issuer/audience/signature validation with real Tikora tokens and expired/revoked-session cases.
- Test cross-tenant access denial and row-level policy behavior.
- Establish backup, restore and migration rollback for MeetWave's database.
- Confirm webhook signature verification, replay prevention and delivery deduplication.
- Run integration tests against a non-production Tikora environment before production enablement.
- Never migrate or delete existing Tikora meeting/live data as part of this decision.
