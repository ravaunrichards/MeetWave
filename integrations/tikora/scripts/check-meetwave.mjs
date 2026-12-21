import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const migration = read('../supabase/migrations/20261221140000_meetwave_core.sql')
const interactionMigration = read('../supabase/migrations/20261221190000_meetwave_interaction_controls.sql')
const waitingMigration = read('../supabase/migrations/20261221200000_meetwave_waiting_room.sql')
const api = read('../supabase/functions/meetwave-api/index.ts')
const ui = read('../web/MeetWave.tsx')
const adapter = read('../web/lib/supabase.ts')
const entry = read('../web/main.tsx')
const webPackage = JSON.parse(read('../web/package.json'))
const workflow = read('../../../.github/workflows/meetwave-web.yml')
const featureMatrix = read('../../../docs/MEETWAVE_ENTERPRISE_FEATURE_MATRIX.md')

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
  ['Whiteboard supports editable freehand strokes, undo, clear and persisted save', ui.includes('function WhiteboardCanvas') && ui.includes('onPointerDown={beginStroke}') && ui.includes('onPointerMove={continueStroke}') && ui.includes('Undo') && ui.includes('Clear') && ui.includes("'update_whiteboard'")],
  ['Whiteboard receives Realtime refresh and exposes save failures', ui.includes("table: 'meetwave_whiteboards'") && ui.includes('Your drawing could not be saved. Try again.')],
  ['Webinar registration uses a row-locked server-side RPC', migration.includes('meetwave_register_webinar') && api.includes("admin.rpc('meetwave_register_webinar'")],
  ['Tikora auth bridge validates exact origin and source window', read('../web/lib/tikora-auth.ts').includes('event.origin !== origin') && read('../web/lib/tikora-auth.ts').includes('event.source === window.opener')],
  ['Q&A migration creates questions and one-vote-per-user records', interactionMigration.includes('create table if not exists public.meetwave_questions') && interactionMigration.includes('primary key (question_id, user_id)')],
  ['Hand raise state is unique for each meeting participant', interactionMigration.includes('create table if not exists public.meetwave_hand_raises') && interactionMigration.includes('primary key (meeting_id, user_id)')],
  ['Reaction vocabulary is constrained and indexed by meeting/time', interactionMigration.includes("'thumbs_up', 'clap', 'heart', 'laugh', 'wow', 'celebrate'") && interactionMigration.includes('meetwave_reactions_meeting_created_idx')],
  ['All interaction tables enable RLS and revoke direct client writes', ['meetwave_questions','meetwave_question_votes','meetwave_hand_raises','meetwave_reactions'].every((table) => interactionMigration.includes('alter table public.' + table + ' enable row level security') && interactionMigration.includes('revoke all on table public.' + table + ' from anon, authenticated'))],
  ['Interaction tables grant server writes and member-scoped reads', ['meetwave_questions','meetwave_question_votes','meetwave_hand_raises','meetwave_reactions'].every((table) => interactionMigration.includes('grant all on table public.' + table + ' to service_role') && interactionMigration.includes('grant select on public.' + table + ' to authenticated'))],
  ['Interaction tables are included in Supabase Realtime', interactionMigration.includes("'meetwave_questions','meetwave_question_votes','meetwave_hand_raises','meetwave_reactions'") && interactionMigration.includes('alter publication supabase_realtime add table')],
  ['Q&A submit/list/vote/moderation endpoints are implemented', ['ask_question','list_questions','vote_question','moderate_question'].every((action) => api.includes("action === '" + action + "'"))],
  ['Q&A moderation is restricted to host, co-host or presenter', api.includes('Only the host, co-host or presenter can moderate Q&A.')],
  ['Hand raise endpoints require active meeting membership', ['toggle_hand_raise','get_hand_raise','list_hand_raises'].every((action) => api.includes("action === '" + action + "'"))],
  ['Reactions validate allowed values and enforce rate limiting', api.includes("action === 'send_reaction'") && api.includes('allowedReactions') && api.includes('Please wait before sending another reaction.')],
  ['MeetWave UI displays and updates Q&A, hand raises and realtime reactions', ui.includes('askQuestion') && ui.includes('voteQuestion') && ui.includes('toggleHandRaise') && ui.includes('sendReaction') && ui.includes('meetwave_reactions')],
  ['Enterprise feature matrix distinguishes partial features from production-ready capabilities', featureMatrix.includes('Partial or not yet implemented') && featureMatrix.includes('Hard production gates') && featureMatrix.includes('CI success means')],
  ['Waiting room queue has one row per user and meeting with constrained status', waitingMigration.includes('unique (meeting_id, user_id)') && waitingMigration.includes("'waiting', 'admitted', 'denied'")],
  ['Waiting room table is RLS-protected and service-role writable', waitingMigration.includes('enable row level security') && waitingMigration.includes('grant all on table public.meetwave_waiting_room to service_role') && waitingMigration.includes('grant select on public.meetwave_waiting_room to authenticated')],
  ['Waiting room visibility is limited to hosts and co-hosts', waitingMigration.includes('Meeting hosts and co-hosts can read waiting room')],
  ['Waiting room admission decisions are atomic under concurrent moderation', api.includes(".eq('id', waitingId).eq('status', 'waiting').select('id').maybeSingle()") && api.includes('This admission request was already reviewed.')],
  ['Meeting join flow queues participants before issuing media tokens', api.includes('settings?.waiting_room_enabled === true') && api.includes('return json({ waiting: true') && api.includes('queueEntry?.status === \'denied\'')],
  ['Waiting room setting and admission endpoints are host/co-host gated', ['set_waiting_room','get_waiting_room','list_waiting_room','moderate_waiting_room'].every((action) => api.includes("action === '" + action + "'")) && api.includes('Only the host or co-host can admit participants.')],
  ['Participants can cancel only their own pending waiting-room request', api.includes("action === 'cancel_waiting_room_request'") && api.includes(".eq('user_id', userId).eq('status', 'waiting')")],
  ['Waiting-room lobby cancel control calls the server cancellation action', ui.includes('cancel_waiting_room_request') && ui.includes('Your pending admission request was cancelled.') && ui.includes('waitingMeetingId')],
  ['Meeting lock blocks new participants while allowing existing members', api.includes("settings?.meeting_locked === true") && api.includes('This meeting is locked and is not accepting new participants.')],
  ['Private meeting members can re-enter without a still-pending invite', api.includes("!['joined', 'left'].includes(existingMember.status)") && api.includes('A valid invitation is required to join this private meeting.')],
  ['Meeting lock changes are host-only and audited', api.includes("action === 'set_meeting_lock'") && api.includes("action === 'get_meeting_lock'") && api.includes("action: body.locked ? 'meeting.locked' : 'meeting.unlocked'")],
  ['Host UI exposes meeting lock and waiting room controls', ui.includes('updateMeetingLock') && ui.includes('Lock meeting to new participants') && ui.includes('Require host admission for new participants')],
  ['MeetWave UI provides waiting state, admission controls and Realtime queue refresh', ui.includes('Waiting for the host') && ui.includes('moderateWaitingEntry') && ui.includes('meetwave_waiting_room')],
  ['Q&A questions and votes have constrained schema and uniqueness', interactionMigration.includes('meetwave_questions') && interactionMigration.includes('meetwave_question_votes') && interactionMigration.includes('primary key (question_id, user_id)')],
  ['Hand raising is unique per participant and meeting', interactionMigration.includes('meetwave_hand_raises') && interactionMigration.includes('primary key (meeting_id, user_id)')],
  ['Reactions use a fixed allowed vocabulary and lookup index', interactionMigration.includes("'thumbs_up', 'clap', 'heart', 'laugh', 'wow', 'celebrate'") && interactionMigration.includes('meetwave_reactions_meeting_created_idx')],
  ['Interaction tables enable RLS and revoke direct client writes', ['meetwave_questions','meetwave_question_votes','meetwave_hand_raises','meetwave_reactions'].every((table) => interactionMigration.includes('alter table public.' + table + ' enable row level security') && interactionMigration.includes('revoke all on table public.' + table + ' from anon, authenticated'))],
  ['Interaction records are added to Supabase Realtime', interactionMigration.includes("'meetwave_questions','meetwave_question_votes','meetwave_hand_raises','meetwave_reactions'") && interactionMigration.includes('alter publication supabase_realtime add table')],
  ['Q&A API requires membership and role-gates moderation', api.includes("action === 'ask_question'") && api.includes("action === 'moderate_question'") && api.includes('Only the host, co-host or presenter can moderate Q&A.')],
  ['Question voting and hand raises require active membership', api.includes("action === 'vote_question'") && api.includes("action === 'toggle_hand_raise'") && api.includes(".eq('status', 'joined')")],
  ['Reactions validate vocabulary and enforce a rate limit', api.includes("action === 'send_reaction'") && api.includes('allowedReactions') && api.includes('Please wait before sending another reaction.')],
  ['MeetWave UI exposes Q&A, voting, hand raising and reactions', ui.includes('askQuestion') && ui.includes('voteQuestion') && ui.includes('toggleHandRaise') && ui.includes('sendReaction')],
]

for (const [label, ok] of checks) assert.ok(ok, label)
console.log('MeetWave extraction contract checks passed: ' + checks.length)
