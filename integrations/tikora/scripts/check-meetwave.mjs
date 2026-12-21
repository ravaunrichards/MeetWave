import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const migration = read('../supabase/migrations/20261221140000_meetwave_core.sql')
const api = read('../supabase/functions/meetwave-api/index.ts')
const ui = read('../web/MeetWave.tsx')
const app = read('../web/main.tsx')
const adapter = read('../web/lib/supabase.ts')
const packageJson = JSON.parse(read('../web/package.json'))
const workflow = read('../../../.github/workflows/meetwave-web.yml')
const integrationDoc = read('../../../docs/TIKORA_INTEGRATION_BOUNDARY.md')

const checks = [
  ['MeetWave uses a separate meeting schema, not Tikora LIVE tables', /create table if not exists public\\.meetwave_meetings/.test(migration) && !/create table if not exists public\\.live_rooms/.test(migration)],
  ['Meeting membership prevents duplicate user rows', /unique \\(meeting_id, user_id\\)/.test(migration)],
  ['Meeting joins use row locking and capacity checks', /for update/.test(migration) && /v_count >= v_meeting\\.max_participants/.test(migration)],
  ['Join RPC is not callable by anonymous/authenticated clients', /revoke all on function public\\.meetwave_join_meeting\\(text, uuid\\) from public, anon, authenticated/.test(migration)],
  ['MeetWave tables enable RLS and revoke direct client writes', /enable row level security/.test(migration) && /revoke all on table public\\.%I from anon, authenticated/.test(migration)],
  ['MeetWave API validates Supabase user sessions', /\\.auth\\.getUser\\(\\)/.test(api)],
  ['LiveKit secrets are server-only', /Deno\\.env\\.get\\('LIVEKIT_API_SECRET'\\)/.test(api) && !/LIVEKIT_API_SECRET/.test(ui)],
  ['LiveKit token grants are room-scoped', /roomJoin: true/.test(api) && /room: String\\(joined\\[0\\]\\.livekit_room_name\\)/.test(api)],
  ['Core meeting actions are implemented', ['create','join','leave','end','send_message','list_messages'].every(action => api.includes("action === '" + action + "'"))],
  ['MeetWave screen uses the server API and LiveKit SDK', /functions\\.invoke\\('meetwave-api'/.test(ui) && /from 'livekit-client'/.test(ui)],
  ['Standalone web entry point renders the MeetWave screen', /<MeetWave onClose/.test(app) && packageJson.scripts.build.includes('vite build')],
  ['Browser Supabase adapter only accepts public anon configuration', /VITE_SUPABASE_ANON_KEY/.test(adapter) && !/SERVICE_ROLE/.test(adapter)],
  ['MeetWave meeting chat uses Supabase Realtime', /postgres_changes/.test(ui) && migration.includes('alter publication supabase_realtime add table public.meetwave_messages')],
  ['Private invitations are user-bound and expiring', /meetwave_invitations/.test(migration) && migration.includes('expires_at > now()')],
  ['Invitee discovery checks Tikora block relationships', api.includes(".from('blocks')") && /incomingBlock/.test(api)],
  ['Participant removal is role-gated, reconciled and audited', /action === 'remove_participant'/.test(api) && /removeParticipant\\(/.test(api) && /participant.removed/.test(api)],
  ['User preferences are validated and persisted', /action === 'get_settings'/.test(api) && /action === 'save_settings'/.test(api)],
  ['Integration contract preserves Tikora LIVE separation', /Tikora LIVE/.test(integrationDoc) && /never be replaced or renamed/.test(integrationDoc)],
  ['No client-side LiveKit API secret is referenced', !/LIVEKIT_API_SECRET/.test(ui) && !/LIVEKIT_API_KEY/.test(ui)],
]
for (const [label, ok] of checks) assert.ok(ok, label)
console.log('MeetWave foundation contract checks passed: ' + checks.length)
