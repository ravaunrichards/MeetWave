# Tikora integration boundary

## Ownership

- Repository: `ravaunrichards/MeetWave`
- Product: MeetWave
- Parent platform: Tikora
- Tikora LIVE: separate, existing product; no renaming or replacement.

## Trust boundary

MeetWave does not own Tikora accounts. It accepts an identity assertion through a versioned server-to-server integration contract. The API must validate issuer, audience, signature, expiry, subject and required scopes before resolving a Tikora user UUID. Client-supplied user IDs are never trusted.

No Supabase service-role key, LiveKit API secret, signing private key or internal provider credential may be sent to browser/mobile clients.

## Data ownership

MeetWave owns meeting-specific tables, meeting roles, invitations, attendance, chat, breakout-room data, recording metadata, webinar registrations and preferences. Tikora remains authoritative for profiles, identity, friendships, blocks, messaging, platform notifications and subscription entitlements unless an explicit integration contract delegates a narrow operation.

MeetWave meeting IDs and media room names must not reuse Tikora LIVE room identifiers or direct-call records.

## Deployment boundary

MeetWave can have independent CI/CD and service scaling. Production deployment must wait for:
1. A complete, independently replayable migration chain.
2. A verified restorable database backup and rollback plan.
3. A production-safe identity integration and secrets configuration.
4. Passing security, API, browser/mobile and real media tests.
5. Monitoring, alerting and operational ownership.

## Extraction status (2026-12-21)

The repository preserves its original WebRTC starter and contains a copy of the merged Tikora MeetWave foundation under `integrations/tikora/`. The React screen is not yet standalone: its Supabase client adapter and host application integration remain to be implemented. The Edge Function and SQL migration are extracted source, not deployed infrastructure.

The user's current instruction is to skip LiveKit credential repair. Do not change existing credentials or Tikora LIVE services. Mark LiveKit provider tests as blocked/unverified until separately authorized.
