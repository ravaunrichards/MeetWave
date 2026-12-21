import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const migration = read('supabase/migrations/20261221140000_meetwave_core.sql')
const api = read('supabase/functions/meetwave-api/index.ts')
const ui = read('src/MeetWave.tsx')
const app = read('src/App.tsx')
const config = read('supabase/config.toml')
const workflow = read('.github/workflows/ci.yml')

const checks = [
  ['MeetWave uses a separate meeting schema and not Tikora LIVE tables', /create table if not exists public\.meetwave_meetings/.test(migration) && !/create table if not exists public\.live_rooms/.test(migration)],
  ['Meeting participant membership has a unique user per meeting', /unique \(meeting_id, user_id\)/.test(migration)],
  ['Meeting joins use a row lock and capacity check', /for update/.test(migration) && /v_count >= v_meeting\.max_participants/.test(migration)],
  ['Service-role-only join RPC is not callable by anonymous or authenticated clients', /revoke all on function public\.meetwave_join_meeting\(text, uuid\) from public, anon, authenticated/.test(migration)],
  ['All MeetWave tables enable RLS and client writes are revoked', /alter table public\.%I enable row level security/.test(migration) && /revoke all on table public\.%I from anon, authenticated/.test(migration)],
  ['MeetWave API validates the Supabase user session', /\.auth\.getUser\(\)/.test(api)],
  ['LiveKit credentials are read only by the server function', /Deno\.env\.get\('LIVEKIT_API_SECRET'\)/.test(api) && !/LIVEKIT_API_SECRET/.test(ui)],
  ['LiveKit token grants are scoped to the meeting room', /roomJoin: true/.test(api) && /room: String\(joined\[0\]\.livekit_room_name\)/.test(api)],
  ['Meeting create, join, leave, end and chat actions exist', ['action === \'create\'','action === \'join\'','action === \'leave\'','action === \'end\'','action === \'send_message\''].every((s) => api.includes(s))],
  ['MeetWave screen is registered and linked from Tikora', /'meetwave'/.test(app) && /<MeetWave onClose/.test(app) && /id: 'meetwave' as Screen/.test(app) && /setScreen\(item.id\)/.test(app)],
  ['Screen sharing is implemented through LiveKit publisher controls', /setScreenShareEnabled/.test(ui) && /Share screen/.test(ui)],
  ['Meeting chat is published through Supabase Realtime', /postgres_changes/.test(ui) && migration.includes('alter publication supabase_realtime add table public.meetwave_messages')],
  ['Private meeting invitations are user-bound and expire', /meetwave_invitations/.test(migration) && migration.includes('expires_at > now()')],
  ['Invitee discovery respects Tikora block relationships', api.includes(".from('blocks')") && /incomingBlock/.test(api)],
  ['Participant removal is role-gated, audited and reconciled with LiveKit', /action === 'remove_participant'/.test(api) && /actor\?\.role !== 'co_host'/.test(api) && /removeParticipant\(/.test(api) && /participant.removed/.test(api)],
  ['MeetWave preferences are validated and persisted per user', /action === 'get_settings'/.test(api) && /action === 'save_settings'/.test(api) && /meetwave_user_settings/.test(api) && /setMicrophoneEnabled\(true, \{ echoCancellation: preferences\.echoCancellation, noiseSuppression: preferences\.noiseSuppression \}\)/.test(ui)],
  ['Edge function has an explicit handler-authenticated JWT setting', /\[functions\.meetwave-api\][\s\S]*?verify_jwt = false/.test(config)],
  ['CI type-checks the MeetWave Edge Function', /supabase\/functions\/meetwave-api\/index\.ts/.test(workflow)],
]
for (const [label, ok] of checks) assert.ok(ok, label)
console.log('MeetWave foundation contract checks passed: ' + checks.length)
