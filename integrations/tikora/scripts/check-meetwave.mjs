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
  ['MeetWave owns an isolated meeting schema', /create table if not exists public\\.meetwave_meetings/.test(migration) && !/create table if not exists public\\.live_rooms/.test(migration)],
  ['Meeting participant membership is unique per meeting and user', /unique \\(meeting_id, user_id\\)/.test(migration)],
  ['Meeting joins serialize capacity checks with a row lock', /for update/.test(migration) && /v_count >= v_meeting\\.max_participants/.test(migration)],
  ['Join RPC is executable only by service_role', /revoke all on function public\\.meetwave_join_meeting\\(text, uuid\\) from public, anon, authenticated/.test(migration) && /grant execute on function public\\.meetwave_join_meeting\\(text, uuid\\) to service_role/.test(migration)],
  ['All MeetWave domain tables enable RLS', /alter table public\\.%I enable row level security/.test(migration)],
  ['Browser API authenticates the Supabase bearer token', /\\.auth\\.getUser\\(\\)/.test(api)],
  ['Service-role and LiveKit secrets are read server-side only', /SUPABASE_SERVICE_ROLE_KEY/.test(api) && /Deno\\.env\\.get\\('LIVEKIT_API_SECRET'\\)/.test(api) && !/LIVEKIT_API_SECRET|SUPABASE_SERVICE_ROLE_KEY/.test(ui + adapter + entry)],
  ['LiveKit grants are scoped to the requested meeting room', /roomJoin: true/.test(api) && /room: String\\(joined\\[0\\]\\.livekit_room_name\\)/.test(api)],
  ['Media access token has a bounded lifetime', /ttl: '30m'/.test(api)],
  ['Create, join, leave, end and chat actions are implemented in the API', ['create','join','leave','end','send_message','list_messages'].every((action) => api.includes("action === '" + action + "'"))],
  ['Invitation discovery checks both directions of Tikora block relationships', /from\\('blocks'\\)/.test(api) && /incomingBlock/.test(api)],
  ['Participant removal is host/co-host restricted and audited', /action === 'remove_participant'/.test(api) && /actor\\?\\.role !== 'co_host'/.test(api) && /participant.removed/.test(api)],
  ['User preferences are schema-validated before persistence', /action === 'save_settings'/.test(api) && /Unsupported or invalid setting/.test(api)],
  ['Web app entry point mounts the extracted MeetWave React component', /createRoot/.test(entry) && /<MeetWave onClose/.test(entry)],
  ['Web app package includes React, Supabase and LiveKit clients', ['react','react-dom','@supabase/supabase-js','livekit-client'].every((name) => Object.hasOwn(webPackage.dependencies, name))],
  ['Browser Supabase adapter uses only the public anon key', /VITE_SUPABASE_ANON_KEY/.test(adapter) && !/SERVICE_ROLE|LIVEKIT_API_SECRET/.test(adapter)],
  ['CI builds the standalone web app and runs contract checks', /npm run build/.test(workflow) && /check-meetwave\\.mjs/.test(workflow)],
  ['CI does not require a nonexistent npm lockfile cache', !/cache-dependency-path/.test(workflow)),
]

for (const [label, ok] of checks) assert.ok(ok, label)
console.log('MeetWave extraction contract checks passed: ' + checks.length)
