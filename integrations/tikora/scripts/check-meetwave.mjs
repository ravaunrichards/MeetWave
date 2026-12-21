import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const migration = read('../supabase/migrations/20261221140000_meetwave_core.sql')
const api = read('../supabase/functions/meetwave-api/index.ts')
const ui = read('../web/MeetWave.tsx')
const adapter = read('../web/lib/supabase.ts')
const entry = read('../web/main.tsx')
const webPackage = JSON.parse(read('../web/package.json'))
const workflow = read('../../../.github/workflows/meetwave-web.yml')

const checks = [
  ['MeetWave owns an isolated meeting schema', migration.includes('create table if not exists public.meetwave_meetings') && !migration.includes('create table if not exists public.live_rooms')],
  ['Meeting participant membership is unique per meeting and user', migration.includes('unique (meeting_id, user_id)')],
  ['Meeting joins serialize capacity checks with a row lock', migration.toLowerCase().includes('for update') && migration.includes('v_count >= v_meeting.max_participants')],
  ['Join RPC is executable only by service_role', migration.includes('revoke all on function public.meetwave_join_meeting(text, uuid) from public, anon, authenticated') && migration.includes('grant execute on function public.meetwave_join_meeting(text, uuid) to service_role')],
  ['All MeetWave domain tables enable RLS', migration.includes('alter table public.%I enable row level security')],
  ['Browser API authenticates the Supabase bearer token', api.includes('.auth.getUser()')],
  ['Service-role and LiveKit secrets are read server-side only', api.includes('SUPABASE_SERVICE_ROLE_KEY') && api.includes("Deno.env.get('LIVEKIT_API_SECRET')") && !ui.includes('LIVEKIT_API_SECRET') && !adapter.includes('SERVICE_ROLE') && !entry.includes('LIVEKIT_API_SECRET')],
  ['LiveKit grants are scoped to the requested meeting room', api.includes('roomJoin: true') && api.includes('room: String(joined[0].livekit_room_name)')],
  ['Media access token has a bounded lifetime', api.includes("ttl: '30m'")],
  ['Create, join, leave, end and chat actions are implemented in the API', ['create','join','leave','end','send_message','list_messages'].every((action) => api.includes("action === '" + action + "'"))],
  ['Invitation discovery checks both directions of Tikora block relationships', api.includes(".from('blocks')") && api.includes('incomingBlock')],
  ['Participant removal is host/co-host restricted and audited', api.includes("action === 'remove_participant'") && api.includes("actor?.role !== 'co_host'") && api.includes('participant.removed')],
  ['User preferences are schema-validated before persistence', api.includes("action === 'save_settings'") && api.includes('Unsupported or invalid setting')],
  ['Web app entry point mounts the extracted MeetWave React component', entry.includes('createRoot') && entry.includes('<MeetWave onClose')],
  ['Web app package includes React, Supabase and LiveKit clients', ['react','react-dom','@supabase/supabase-js','livekit-client'].every((name) => Object.hasOwn(webPackage.dependencies, name))],
  ['Browser Supabase adapter uses only the public anon key', adapter.includes('VITE_SUPABASE_ANON_KEY') && !adapter.includes('SERVICE_ROLE') && !adapter.includes('LIVEKIT_API_SECRET')],
  ['CI builds the standalone web app and runs contract checks', workflow.includes('npm run build') && workflow.includes('npm run test:contracts')],
  ['CI does not require a nonexistent npm lockfile cache', !workflow.includes('cache-dependency-path')],
  ['MeetWave API CORS is fail-closed and uses one configured origin', api.includes('MEETWAVE_ALLOWED_ORIGIN') && !api.includes("'Access-Control-Allow-Origin': '*'")],
  ['Collaboration reads are member-scoped and Realtime-enabled', migration.includes('MeetWave members can read polls') && migration.includes('MeetWave members can read whiteboards') && migration.includes("'meetwave_poll_responses'") && migration.includes('alter publication supabase_realtime add table')],
  ['API exposes persisted co-host, poll, whiteboard, breakout, webinar and attendance actions', ['assign_cohost','create_poll','vote_poll','close_poll','create_whiteboard','update_whiteboard','create_breakout_room','assign_breakout_participants','close_breakout_room','create_webinar','register_webinar','list_attendance'].every((action) => api.includes("action === '" + action + "'"))],
  ['Webinar registration uses a row-locked server-side RPC', migration.includes('meetwave_register_webinar') && api.includes("admin.rpc('meetwave_register_webinar'")],
  ['Tikora auth bridge validates exact origin and source window', read('../web/lib/tikora-auth.ts').includes('event.origin !== origin') && read('../web/lib/tikora-auth.ts').includes('event.source === window.opener')],
]

for (const [label, ok] of checks) assert.ok(ok, label)
console.log('MeetWave extraction contract checks passed: ' + checks.length)
