import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const migration = read('../supabase/migrations/20261221140000_meetwave_core.sql')
const api = read('../supabase/functions/meetwave-api/index.ts')
const ui = read('../web/MeetWave.tsx')
const app = read('../web/main.tsx')
const adapter = read('../web/lib/supabase.ts')
const packageJson = JSON.parse(read('../web/package.json'))
const integrationDoc = read('../../../docs/TIKORA_INTEGRATION_BOUNDARY.md')

const checks = [
  ['MeetWave owns a separate meeting schema', migration.includes('create table if not exists public.meetwave_meetings')],
  ['MeetWave migration does not create Tikora LIVE room tables', !migration.includes('create table if not exists public.live_rooms')],
  ['Meeting membership prevents duplicate user rows', migration.includes('unique (meeting_id, user_id)')],
  ['Meeting joins use row locking and capacity checks', migration.includes('for update') && migration.includes('v_count >= v_meeting.max_participants')],
  ['Join RPC is not callable by anonymous/authenticated clients', migration.includes('revoke all on function public.meetwave_join_meeting(text, uuid) from public, anon, authenticated')],
  ['MeetWave schema enables RLS', migration.includes('enable row level security')],
  ['MeetWave API validates Supabase user sessions', api.includes('.auth.getUser()')],
  ['LiveKit secrets are read by the server only', api.includes("Deno.env.get('LIVEKIT_API_SECRET')") && !ui.includes('LIVEKIT_API_SECRET')],
  ['LiveKit token grants are room-scoped', api.includes('roomJoin: true') && api.includes('livekit_room_name')],
  ['Core meeting actions exist', ['create','join','leave','end','send_message','list_messages'].every(action => api.includes("action === '" + action + "'"))],
  ['Standalone web entry point renders the MeetWave screen', app.includes('<MeetWave onClose') && packageJson.scripts.build.includes('vite build')],
  ['Browser Supabase adapter uses public anon configuration only', adapter.includes('VITE_SUPABASE_ANON_KEY') && !adapter.includes('SERVICE_ROLE')],
  ['MeetWave screen uses server API and LiveKit SDK', ui.includes("functions.invoke('meetwave-api'") && ui.includes("from 'livekit-client'")],
  ['MeetWave chat supports Supabase Realtime', ui.includes('postgres_changes') && migration.includes('alter publication supabase_realtime add table public.meetwave_messages')],
  ['Private invitations are user-bound and expiring', migration.includes('meetwave_invitations') && migration.includes('expires_at')],
  ['Invitee discovery checks Tikora block relationships', api.includes(".from('blocks')") && api.includes('incomingBlock')],
  ['Participant removal includes media removal and audit', api.includes("action === 'remove_participant'") && api.includes('removeParticipant(') && api.includes('participant.removed')],
  ['User preferences are validated and persisted', api.includes("action === 'get_settings'") && api.includes("action === 'save_settings'")],
  ['Integration contract preserves Tikora LIVE separation', integrationDoc.includes('Tikora LIVE') && integrationDoc.includes('must not be replaced')],
  ['No LiveKit API secret is referenced in browser code', !ui.includes('LIVEKIT_API_SECRET') && !ui.includes('LIVEKIT_API_KEY')],
]
for (const [label, ok] of checks) assert.ok(ok, label)
console.log('MeetWave foundation contract checks passed: ' + checks.length)
