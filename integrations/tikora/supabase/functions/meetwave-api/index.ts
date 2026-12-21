import { createClient } from 'npm:@supabase/supabase-js@2.120.1'
import { AccessToken, RoomServiceClient } from 'npm:livekit-server-sdk@2.21.0'

const allowedOrigins = new Set(
  (Deno.env.get('MEETWAVE_ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
)

function corsHeadersFor(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  }
  if (origin && allowedOrigins.has(origin)) headers['Access-Control-Allow-Origin'] = origin
  return headers
}

function json(body: Record<string, unknown>, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  })
}

function normalizeHttpUrl(value: string): string {
  const endpoint = new URL(value.trim())
  if (endpoint.protocol === 'wss:') endpoint.protocol = 'https:'
  if (endpoint.protocol === 'ws:') endpoint.protocol = 'http:'
  if (endpoint.protocol !== 'https:' && endpoint.hostname !== 'localhost') {
    throw new Error('LIVEKIT_URL must use a secure wss:// endpoint.')
  }
  return endpoint.toString().replace(/\/$/, '')
}

function getLiveKitConfig() {
  const url = Deno.env.get('LIVEKIT_URL') ?? ''
  const apiKey = Deno.env.get('LIVEKIT_API_KEY') ?? ''
  const apiSecret = Deno.env.get('LIVEKIT_API_SECRET') ?? ''
  if (!url || !apiKey || !apiSecret) throw new Error('LiveKit credentials are not configured.')
  if (/^(change.?me|your_|placeholder|example)/i.test(apiKey) || /^(change.?me|your_|placeholder|example)/i.test(apiSecret)) {
    throw new Error('LiveKit credentials contain placeholder values.')
  }
  return { url, httpUrl: normalizeHttpUrl(url), apiKey, apiSecret }
}

function randomMeetingCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('')
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected MeetWave service error.'
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('Origin')
  const corsHeaders = corsHeadersFor(origin)
  const respond = (body: Record<string, unknown>, status = 200) => json(body, status, corsHeaders)
  if (origin && !allowedOrigins.has(origin)) return respond({ error: 'Origin is not allowed.' }, 403)
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405)

  const authorization = request.headers.get('Authorization') ?? ''
  if (!authorization.startsWith('Bearer ')) return respond({ error: 'Authorization required' }, 401)

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return respond({ error: 'MeetWave service is not configured.' }, 503)

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await userClient.auth.getUser()
  if (authError || !authData.user) return respond({ error: 'Invalid session.' }, 401)

  let body: Record<string, unknown>
  try {
    const parsed = await request.json()
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return respond({ error: 'Invalid request body.' }, 400)
    body = parsed as Record<string, unknown>
  } catch {
    return respond({ error: 'Invalid JSON body.' }, 400)
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const userId = authData.user.id
  const action = typeof body.action === 'string' ? body.action : ''

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('id, display_name, username')
    .eq('id', userId)
    .maybeSingle()
  if (profileError || !profile) return respond({ error: 'An active Tikora profile is required to use MeetWave.' }, 403)

  if (action === 'list') {
    const { data: memberships, error: membershipError } = await admin
      .from('meetwave_participants')
      .select('meeting_id')
      .eq('user_id', userId)
      .not('status', 'in', '(removed,blocked)')
    if (membershipError) return respond({ error: 'Could not load your meeting memberships.' }, 500)
    const ids = (memberships ?? []).map((item) => item.meeting_id)
    let query = admin.from('meetwave_meetings').select('id,host_id,title,meeting_code,visibility,status,scheduled_at,started_at,ended_at,max_participants,created_at')
      .order('scheduled_at', { ascending: true, nullsFirst: false }).limit(100)
    const { data: owned, error: ownedError } = await query.eq('host_id', userId)
    if (ownedError) return respond({ error: 'Could not load your meetings.' }, 500)
    let joined: Record<string, unknown>[] = []
    if (ids.length) {
      const result = await admin.from('meetwave_meetings')
        .select('id,host_id,title,meeting_code,visibility,status,scheduled_at,started_at,ended_at,max_participants,created_at')
        .in('id', ids).order('scheduled_at', { ascending: true, nullsFirst: false }).limit(100)
      if (result.error) return respond({ error: 'Could not load meetings you joined.' }, 500)
      joined = (result.data ?? []) as Record<string, unknown>[]
    }
    const combined = new Map<string, Record<string, unknown>>()
    for (const meeting of [...(owned ?? []), ...joined]) combined.set(String(meeting.id), meeting as Record<string, unknown>)
    return respond({ meetings: [...combined.values()] })
  }

  if (action === 'create') {
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    const description = typeof body.description === 'string' ? body.description.trim() : ''
    const scheduledAt = typeof body.scheduledAt === 'string' && body.scheduledAt ? body.scheduledAt : null
    const visibility = body.visibility === 'private' || body.visibility === 'public' ? body.visibility : 'unlisted'
    const maxParticipants = Number.isInteger(body.maxParticipants) ? Number(body.maxParticipants) : 100
    if (title.length < 1 || title.length > 160) return respond({ error: 'Meeting title must contain 1–160 characters.' }, 400)
    if (description.length > 4000) return respond({ error: 'Meeting description is too long.' }, 400)
    if (maxParticipants < 2 || maxParticipants > 500) return respond({ error: 'Meeting capacity must be between 2 and 500.' }, 400)
    if (scheduledAt && (!Number.isFinite(Date.parse(scheduledAt)) || Date.parse(scheduledAt) < Date.now() - 60_000)) {
      return respond({ error: 'Choose a valid future meeting date and time.' }, 400)
    }
    const id = crypto.randomUUID()
    const roomName = 'meetwave-' + id.replaceAll('-', '')
    let inserted: Record<string, unknown> | null = null
    for (let attempt = 0; attempt < 3 && !inserted; attempt += 1) {
      const code = randomMeetingCode()
      const result = await admin.from('meetwave_meetings').insert({
        id, host_id: userId, title, description, meeting_code: code,
        livekit_room_name: roomName, visibility, status: 'scheduled',
        scheduled_at: scheduledAt, started_at: null,
        max_participants: maxParticipants,
      }).select('id,host_id,title,meeting_code,visibility,status,scheduled_at,started_at,max_participants,created_at').single()
      if (!result.error) inserted = result.data as Record<string, unknown>
      else if (result.error.code !== '23505') return respond({ error: 'Could not create the meeting.' }, 500)
    }
    if (!inserted) return respond({ error: 'Could not allocate a unique meeting code. Try again.' }, 503)
    const { error: hostError } = await admin.from('meetwave_participants').insert({
      meeting_id: id, user_id: userId, role: 'host', status: 'invited',
      joined_at: null,
    })
    if (hostError) {
      await admin.from('meetwave_meetings').delete().eq('id', id)
      return respond({ error: 'Could not initialize the meeting host membership.' }, 500)
    }
    await admin.from('meetwave_audit_logs').insert({ meeting_id: id, actor_id: userId, action: 'meeting.created', metadata: { visibility, scheduled: Boolean(scheduledAt) } })
    return respond({ meeting: inserted })
  }

  if (action === 'join') {
    const code = typeof body.meetingCode === 'string' ? body.meetingCode.trim().toUpperCase() : ''
    if (!/^[A-Z0-9]{10,16}$/.test(code)) return respond({ error: 'Enter a valid MeetWave meeting code.' }, 400)
    const { data: joined, error: joinError } = await admin.rpc('meetwave_join_meeting', {
      p_meeting_code: code,
      p_user_id: userId,
    })
    if (joinError || !Array.isArray(joined) || !joined[0]) {
      const message = joinError?.message ?? 'Meeting is unavailable.'
      const status = /invitation|not allowed|capacity|permission/i.test(message) ? 403 : /no longer available/i.test(message) ? 409 : 404
      return respond({ error: message }, status)
    }
    let config: ReturnType<typeof getLiveKitConfig>
    try {
      config = getLiveKitConfig()
      const livekit = new RoomServiceClient(config.httpUrl, config.apiKey, config.apiSecret)
      const rooms = await livekit.listRooms()
      const exists = rooms.some((room) => room.name === joined[0].livekit_room_name)
      if (!exists) {
        await livekit.createRoom({
          name: String(joined[0].livekit_room_name),
          maxParticipants: Number(joined[0].max_participants),
        })
      }
      const token = new AccessToken(config.apiKey, config.apiSecret, {
        identity: userId,
        name: String(profile.display_name || profile.username || 'Tikora member').slice(0, 128),
        ttl: '30m',
      })
      token.addGrant({
        roomJoin: true,
        room: String(joined[0].livekit_room_name),
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      })
      await admin.from('meetwave_audit_logs').insert({ meeting_id: joined[0].meeting_id, actor_id: userId, action: 'meeting.joined', metadata: { role: joined[0].participant_role } })
      return respond({
        url: config.url,
        token: await token.toJwt(),
        meeting: {
          id: joined[0].meeting_id,
          hostId: joined[0].host_id,
          title: joined[0].meeting_title,
          roomName: joined[0].livekit_room_name,
          role: joined[0].participant_role,
          meetingCode: code,
        },
      })
    } catch (error) {
      console.error('[meetwave-api] LiveKit provider connection failed:', errorMessage(error))
      const failedAt = new Date().toISOString()
      await admin.from('meetwave_participants').update({
        status: 'left', left_at: failedAt, updated_at: failedAt,
      }).eq('meeting_id', joined[0].meeting_id).eq('user_id', userId)
      await admin.from('meetwave_attendance').update({ left_at: failedAt })
        .eq('meeting_id', joined[0].meeting_id).eq('participant_id', joined[0].participant_id).is('left_at', null)
      const { count } = await admin.from('meetwave_participants')
        .select('id', { count: 'exact', head: true })
        .eq('meeting_id', joined[0].meeting_id).eq('status', 'joined')
      if ((count ?? 0) === 0) {
        await admin.from('meetwave_meetings').update({
          status: 'scheduled', started_at: null, updated_at: failedAt,
        }).eq('id', joined[0].meeting_id).eq('status', 'active')
      }
      await admin.from('meetwave_audit_logs').insert({
        meeting_id: joined[0].meeting_id, actor_id: userId, action: 'meeting.join_failed',
      })
      return respond({ error: 'LiveKit is not ready. Verify that LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET belong to the same LiveKit project.' }, 503)
    }
  }

  if (action === 'leave') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return respond({ error: 'Valid meeting ID required.' }, 400)
    const { data: participant, error } = await admin.from('meetwave_participants')
      .select('id').eq('meeting_id', meetingId).eq('user_id', userId).maybeSingle()
    if (error || !participant) return respond({ error: 'Meeting membership not found.' }, 404)
    await admin.from('meetwave_participants').update({ status: 'left', left_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', participant.id)
    await admin.from('meetwave_attendance').update({ left_at: new Date().toISOString() })
      .eq('meeting_id', meetingId).eq('participant_id', participant.id).is('left_at', null)
    await admin.from('meetwave_audit_logs').insert({ meeting_id: meetingId, actor_id: userId, action: 'meeting.left' })
    return respond({ left: true })
  }

  if (action === 'end') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return respond({ error: 'Valid meeting ID required.' }, 400)
    const { data: meeting, error } = await admin.from('meetwave_meetings')
      .select('id,host_id,livekit_room_name,status').eq('id', meetingId).maybeSingle()
    if (error || !meeting) return respond({ error: 'Meeting not found.' }, 404)
    if (meeting.host_id !== userId) return respond({ error: 'Only the meeting host can end this meeting.' }, 403)
    if (meeting.status === 'ended' || meeting.status === 'cancelled') return respond({ ended: true, alreadyEnded: true })
    const endedAt = new Date().toISOString()
    const { error: updateError } = await admin.from('meetwave_meetings')
      .update({ status: 'ended', ended_at: endedAt, updated_at: endedAt }).eq('id', meetingId)
    if (updateError) return respond({ error: 'Could not end the meeting in the database.' }, 500)
    await admin.from('meetwave_participants').update({ status: 'left', left_at: endedAt, updated_at: endedAt })
      .eq('meeting_id', meetingId).eq('status', 'joined')
    await admin.from('meetwave_attendance').update({ left_at: endedAt })
      .eq('meeting_id', meetingId).is('left_at', null)
    await admin.from('meetwave_audit_logs').insert({ meeting_id: meetingId, actor_id: userId, action: 'meeting.ended' })
    let providerCleanup = 'not_configured'
    try {
      const config = getLiveKitConfig()
      const livekit = new RoomServiceClient(config.httpUrl, config.apiKey, config.apiSecret)
      await livekit.deleteRoom(String(meeting.livekit_room_name))
      providerCleanup = 'complete'
    } catch (error) {
      providerCleanup = 'failed'
      console.error('[meetwave-api] LiveKit room cleanup failed:', errorMessage(error))
    }
    return respond({ ended: true, providerCleanup })
  }

  if (action === 'send_message' || action === 'list_messages') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return respond({ error: 'Valid meeting ID required.' }, 400)
    const { data: participant, error: participantError } = await admin.from('meetwave_participants')
      .select('id,status').eq('meeting_id', meetingId).eq('user_id', userId).maybeSingle()
    if (participantError || !participant || !['joined', 'left'].includes(participant.status)) {
      return respond({ error: 'Meeting membership is required to access chat.' }, 403)
    }
    if (action === 'list_messages') {
      const { data, error } = await admin.from('meetwave_messages').select('id,sender_id,body,message_type,created_at')
        .eq('meeting_id', meetingId).order('created_at', { ascending: true }).limit(200)
      if (error) return respond({ error: 'Could not load meeting chat.' }, 500)
      return respond({ messages: data ?? [] })
    }
    const message = typeof body.message === 'string' ? body.message.trim() : ''
    if (!message || message.length > 8000) return respond({ error: 'Messages must contain 1–8,000 characters.' }, 400)
    const { data, error } = await admin.from('meetwave_messages')
      .insert({ meeting_id: meetingId, sender_id: userId, body: message, message_type: 'text' })
      .select('id,sender_id,body,message_type,created_at').single()
    if (error) return respond({ error: 'Could not send the meeting message.' }, 500)
    return respond({ message: data })
  }

  if (action === 'search_invitees') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const query = typeof body.query === 'string' ? body.query.trim().replace(/^@/, '') : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || query.length < 2 || query.length > 32) {
      return respond({ error: 'A valid meeting and username search of 2–32 characters are required.' }, 400)
    }
    const { data: meeting } = await admin.from('meetwave_meetings')
      .select('id,host_id').eq('id', meetingId).maybeSingle()
    if (!meeting || meeting.host_id !== userId) return respond({ error: 'Only the meeting host can search invitees.' }, 403)
    const { data: candidates, error } = await admin.from('profiles')
      .select('id,username,display_name')
      .ilike('username', query + '%')
      .neq('id', userId)
      .order('username', { ascending: true })
      .limit(10)
    if (error) return respond({ error: 'Could not search Tikora accounts.' }, 500)
    const ids = (candidates ?? []).map((item) => item.id)
    if (!ids.length) return respond({ users: [] })
    const [outgoing, incoming] = await Promise.all([
      admin.from('blocks').select('blocked_id').eq('blocker_id', userId).in('blocked_id', ids),
      admin.from('blocks').select('blocker_id').eq('blocked_id', userId).in('blocker_id', ids),
    ])
    if (outgoing.error || incoming.error) return respond({ error: 'Could not verify invitation safety.' }, 500)
    const blocked = new Set([
      ...(outgoing.data ?? []).map((item) => item.blocked_id),
      ...(incoming.data ?? []).map((item) => item.blocker_id),
    ])
    return respond({ users: (candidates ?? []).filter((item) => !blocked.has(item.id)) })
  }

  if (action === 'invite') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const inviteeId = typeof body.inviteeId === 'string' ? body.inviteeId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || !/^[0-9a-f-]{36}$/i.test(inviteeId)) {
      return respond({ error: 'Valid meeting and invitee IDs are required.' }, 400)
    }
    const { data: meeting } = await admin.from('meetwave_meetings').select('id,host_id').eq('id', meetingId).maybeSingle()
    if (!meeting || meeting.host_id !== userId) return respond({ error: 'Only the meeting host can invite participants.' }, 403)
    const [outgoingBlock, incomingBlock] = await Promise.all([
      admin.from('blocks').select('blocked_id').eq('blocker_id', userId).eq('blocked_id', inviteeId).maybeSingle(),
      admin.from('blocks').select('blocker_id').eq('blocked_id', userId).eq('blocker_id', inviteeId).maybeSingle(),
    ])
    if (outgoingBlock.data || incomingBlock.data) return respond({ error: 'You cannot invite an account involved in a block relationship.' }, 403)
    const token = crypto.randomUUID() + crypto.randomUUID()
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
    const tokenHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    const { data, error } = await admin.from('meetwave_invitations').upsert({
      meeting_id: meetingId, inviter_id: userId, invitee_id: inviteeId,
      token_hash: tokenHash, status: 'pending',
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    }, { onConflict: 'meeting_id,invitee_id' }).select('id,status,expires_at').single()
    if (error) return respond({ error: 'Could not create the meeting invitation.' }, 500)
    return respond({ invitation: data })
  }

  if (action === 'remove_participant') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const participantId = typeof body.participantId === 'string' ? body.participantId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || !/^[0-9a-f-]{36}$/i.test(participantId)) {
      return respond({ error: 'Valid meeting and participant IDs are required.' }, 400)
    }
    const { data: meeting } = await admin.from('meetwave_meetings')
      .select('id,host_id,livekit_room_name').eq('id', meetingId).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants')
      .select('role').eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!meeting || (meeting.host_id !== userId && actor?.role !== 'co_host')) {
      return respond({ error: 'Only the host or an authorized co-host can remove participants.' }, 403)
    }
    if (participantId === meeting.host_id || participantId === userId) {
      return respond({ error: 'The host cannot remove themselves or another host account.' }, 400)
    }
    const { data: target } = await admin.from('meetwave_participants')
      .select('id,role').eq('meeting_id', meetingId).eq('user_id', participantId).maybeSingle()
    if (!target || target.role === 'host') return respond({ error: 'Participant was not found or cannot be removed.' }, 404)
    const timestamp = new Date().toISOString()
    const { error } = await admin.from('meetwave_participants').update({
      status: 'removed', left_at: timestamp, updated_at: timestamp,
    }).eq('id', target.id)
    if (error) return respond({ error: 'Could not update participant access.' }, 500)
    try {
      const config = getLiveKitConfig()
      const livekit = new RoomServiceClient(config.httpUrl, config.apiKey, config.apiSecret)
      await livekit.removeParticipant(meeting.livekit_room_name, participantId)
    } catch (error) {
      console.error('[meetwave-api] Participant removal from media room failed:', errorMessage(error))
      await admin.from('meetwave_participants').update({ status: 'joined', left_at: null, updated_at: new Date().toISOString() }).eq('id', target.id)
      return respond({ error: 'LiveKit could not remove the participant. Their meeting access was left unchanged.' }, 502)
    }
    await admin.from('meetwave_attendance').update({ left_at: timestamp })
      .eq('meeting_id', meetingId).eq('participant_id', target.id).is('left_at', null)
    await admin.from('meetwave_audit_logs').insert({
      meeting_id: meetingId, actor_id: userId, action: 'participant.removed', metadata: { participant_id: participantId },
    })
    return respond({ success: true })
  }

  if (action === 'get_settings') {
    const { data, error } = await admin.from('meetwave_user_settings')
      .select('preferences').eq('user_id', userId).maybeSingle()
    if (error) return respond({ error: 'Could not load MeetWave settings.' }, 500)
    return respond({ preferences: data?.preferences ?? {} })
  }

  if (action === 'save_settings') {
    const supplied = body.preferences
    if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied)) {
      return respond({ error: 'Settings must be provided as an object.' }, 400)
    }
    const allowed: Record<string, (value: unknown) => boolean> = {
      startMuted: (value) => typeof value === 'boolean',
      startCameraOff: (value) => typeof value === 'boolean',
      noiseSuppression: (value) => typeof value === 'boolean',
      echoCancellation: (value) => typeof value === 'boolean',
      screenShareEnabled: (value) => typeof value === 'boolean',
    }
    const preferences: Record<string, boolean> = {}
    for (const [key, value] of Object.entries(supplied as Record<string, unknown>)) {
      if (!allowed[key] || !allowed[key](value)) return respond({ error: 'Unsupported or invalid setting: ' + key }, 400)
      preferences[key] = value as boolean
    }
    const { error } = await admin.from('meetwave_user_settings').upsert({
      user_id: userId, preferences, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' })
    if (error) return respond({ error: 'Could not save MeetWave settings.' }, 500)
    return respond({ preferences })
  }

  return respond({ error: 'Unsupported MeetWave action.' }, 400)
})
