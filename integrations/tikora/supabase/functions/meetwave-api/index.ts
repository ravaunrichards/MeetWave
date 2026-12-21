import { createClient } from 'npm:@supabase/supabase-js@2.120.1'
import { AccessToken, RoomServiceClient } from 'npm:livekit-server-sdk@2.21.0'

const allowedOrigin = (Deno.env.get('MEETWAVE_ALLOWED_ORIGIN') ?? '').trim()
const corsHeaders = {
  // Fail closed until the exact Tikora/MeetWave browser origin is configured.
  'Access-Control-Allow-Origin': allowedOrigin || 'null',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '600',
  'Vary': 'Origin',
}

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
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
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const requestOrigin = request.headers.get('Origin')
  if (requestOrigin && (!allowedOrigin || requestOrigin !== allowedOrigin)) {
    return json({ error: 'MeetWave origin is not allowed. Configure the exact browser origin.' }, 403)
  }

  const authorization = request.headers.get('Authorization') ?? ''
  if (!authorization.startsWith('Bearer ')) return json({ error: 'Authorization required' }, 401)

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return json({ error: 'MeetWave service is not configured.' }, 503)

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await userClient.auth.getUser()
  if (authError || !authData.user) return json({ error: 'Invalid session.' }, 401)

  let body: Record<string, unknown>
  try {
    const parsed = await request.json()
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json({ error: 'Invalid request body.' }, 400)
    body = parsed as Record<string, unknown>
  } catch {
    return json({ error: 'Invalid JSON body.' }, 400)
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
  if (profileError || !profile) return json({ error: 'An active Tikora profile is required to use MeetWave.' }, 403)

  if (action === 'list') {
    const { data: memberships, error: membershipError } = await admin
      .from('meetwave_participants')
      .select('meeting_id')
      .eq('user_id', userId)
      .not('status', 'in', '(removed,blocked)')
    if (membershipError) return json({ error: 'Could not load your meeting memberships.' }, 500)
    const ids = (memberships ?? []).map((item) => item.meeting_id)
    let query = admin.from('meetwave_meetings').select('id,host_id,title,meeting_code,visibility,status,scheduled_at,started_at,ended_at,max_participants,created_at')
      .order('scheduled_at', { ascending: true, nullsFirst: false }).limit(100)
    const { data: owned, error: ownedError } = await query.eq('host_id', userId)
    if (ownedError) return json({ error: 'Could not load your meetings.' }, 500)
    let joined: Record<string, unknown>[] = []
    if (ids.length) {
      const result = await admin.from('meetwave_meetings')
        .select('id,host_id,title,meeting_code,visibility,status,scheduled_at,started_at,ended_at,max_participants,created_at')
        .in('id', ids).order('scheduled_at', { ascending: true, nullsFirst: false }).limit(100)
      if (result.error) return json({ error: 'Could not load meetings you joined.' }, 500)
      joined = (result.data ?? []) as Record<string, unknown>[]
    }
    const combined = new Map<string, Record<string, unknown>>()
    for (const meeting of [...(owned ?? []), ...joined]) combined.set(String(meeting.id), meeting as Record<string, unknown>)
    return json({ meetings: [...combined.values()] })
  }

  if (action === 'create') {
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    const description = typeof body.description === 'string' ? body.description.trim() : ''
    const scheduledAt = typeof body.scheduledAt === 'string' && body.scheduledAt ? body.scheduledAt : null
    const visibility = body.visibility === 'private' || body.visibility === 'public' ? body.visibility : 'unlisted'
    const maxParticipants = Number.isInteger(body.maxParticipants) ? Number(body.maxParticipants) : 100
    if (title.length < 1 || title.length > 160) return json({ error: 'Meeting title must contain 1–160 characters.' }, 400)
    if (description.length > 4000) return json({ error: 'Meeting description is too long.' }, 400)
    if (maxParticipants < 2 || maxParticipants > 500) return json({ error: 'Meeting capacity must be between 2 and 500.' }, 400)
    if (scheduledAt && (!Number.isFinite(Date.parse(scheduledAt)) || Date.parse(scheduledAt) < Date.now() - 60_000)) {
      return json({ error: 'Choose a valid future meeting date and time.' }, 400)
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
      else if (result.error.code !== '23505') return json({ error: 'Could not create the meeting.' }, 500)
    }
    if (!inserted) return json({ error: 'Could not allocate a unique meeting code. Try again.' }, 503)
    const { error: hostError } = await admin.from('meetwave_participants').insert({
      meeting_id: id, user_id: userId, role: 'host', status: 'invited',
      joined_at: null,
    })
    if (hostError) {
      await admin.from('meetwave_meetings').delete().eq('id', id)
      return json({ error: 'Could not initialize the meeting host membership.' }, 500)
    }
    await admin.from('meetwave_audit_logs').insert({ meeting_id: id, actor_id: userId, action: 'meeting.created', metadata: { visibility, scheduled: Boolean(scheduledAt) } })
    return json({ meeting: inserted })
  }

  if (action === 'join') {
    const code = typeof body.meetingCode === 'string' ? body.meetingCode.trim().toUpperCase() : ''
    if (!/^[A-Z0-9]{10,16}$/.test(code)) return json({ error: 'Enter a valid MeetWave meeting code.' }, 400)
    const { data: preMeeting } = await admin.from('meetwave_meetings')
      .select('id,host_id,settings,visibility,status')
      .eq('meeting_code', code).maybeSingle()
    if (!preMeeting || ['ended', 'cancelled'].includes(preMeeting.status)) {
      return json({ error: 'Meeting is unavailable.' }, 404)
    }
    const { data: existingMember } = await admin.from('meetwave_participants').select('status')
      .eq('meeting_id', preMeeting.id).eq('user_id', userId).maybeSingle()
    if (preMeeting.visibility === 'private' && preMeeting.host_id !== userId &&
        (!existingMember || !['joined', 'left'].includes(existingMember.status))) {
      const { data: invitation } = await admin.from('meetwave_invitations').select('id')
        .eq('meeting_id', preMeeting.id).eq('invitee_id', userId).eq('status', 'pending')
        .gt('expires_at', new Date().toISOString()).maybeSingle()
      if (!invitation) return json({ error: 'A valid invitation is required to join this private meeting.' }, 403)
    }
    if (existingMember && ['removed', 'blocked'].includes(existingMember.status)) {
      return json({ error: 'You are not allowed to rejoin this meeting.' }, 403)
    }
    if (preMeeting.settings?.meeting_locked === true && preMeeting.host_id !== userId &&
        (!existingMember || !['invited', 'joined', 'left'].includes(existingMember.status))) {
      return json({ error: 'This meeting is locked and is not accepting new participants.' }, 403)
    }
    if (preMeeting.settings?.waiting_room_enabled === true && preMeeting.host_id !== userId) {
      const { data: queueEntry } = await admin.from('meetwave_waiting_room').select('status')
        .eq('meeting_id', preMeeting.id).eq('user_id', userId).maybeSingle()
      if (queueEntry?.status === 'denied') return json({ error: 'The host denied your meeting admission.' }, 403)
      if (!existingMember || !['joined', 'left'].includes(existingMember.status)) {
        if (queueEntry?.status !== 'admitted') {
          const { error: queueError } = await admin.from('meetwave_waiting_room').upsert({
            meeting_id: preMeeting.id, user_id: userId, status: 'waiting',
            requested_at: new Date().toISOString(), reviewed_at: null, reviewed_by: null,
          }, { onConflict: 'meeting_id,user_id' })
          if (queueError) return json({ error: 'Could not request meeting admission.' }, 500)
          return json({ waiting: true, meeting: { id: preMeeting.id }, message: 'Waiting for the host to admit you.' })
        }
      }
    }
    const { data: joined, error: joinError } = await admin.rpc('meetwave_join_meeting', {
      p_meeting_code: code,
      p_user_id: userId,
    })
    if (joinError || !Array.isArray(joined) || !joined[0]) {
      const message = joinError?.message ?? 'Meeting is unavailable.'
      const status = /invitation|not allowed|capacity|permission/i.test(message) ? 403 : /no longer available/i.test(message) ? 409 : 404
      return json({ error: message }, status)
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
      return json({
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
      return json({ error: 'LiveKit is not ready. Verify that LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET belong to the same LiveKit project.' }, 503)
    }
  }

  if (action === 'leave') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data: participant, error } = await admin.from('meetwave_participants')
      .select('id').eq('meeting_id', meetingId).eq('user_id', userId).maybeSingle()
    if (error || !participant) return json({ error: 'Meeting membership not found.' }, 404)
    await admin.from('meetwave_participants').update({ status: 'left', left_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', participant.id)
    await admin.from('meetwave_attendance').update({ left_at: new Date().toISOString() })
      .eq('meeting_id', meetingId).eq('participant_id', participant.id).is('left_at', null)
    await admin.from('meetwave_audit_logs').insert({ meeting_id: meetingId, actor_id: userId, action: 'meeting.left' })
    return json({ left: true })
  }

  if (action === 'end') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data: meeting, error } = await admin.from('meetwave_meetings')
      .select('id,host_id,livekit_room_name,status').eq('id', meetingId).maybeSingle()
    if (error || !meeting) return json({ error: 'Meeting not found.' }, 404)
    if (meeting.host_id !== userId) return json({ error: 'Only the meeting host can end this meeting.' }, 403)
    if (meeting.status === 'ended' || meeting.status === 'cancelled') return json({ ended: true, alreadyEnded: true })
    const endedAt = new Date().toISOString()
    const { error: updateError } = await admin.from('meetwave_meetings')
      .update({ status: 'ended', ended_at: endedAt, updated_at: endedAt }).eq('id', meetingId)
    if (updateError) return json({ error: 'Could not end the meeting in the database.' }, 500)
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
    return json({ ended: true, providerCleanup })
  }

  if (action === 'send_message' || action === 'list_messages') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data: participant, error: participantError } = await admin.from('meetwave_participants')
      .select('id,status').eq('meeting_id', meetingId).eq('user_id', userId).maybeSingle()
    if (participantError || !participant || !['joined', 'left'].includes(participant.status)) {
      return json({ error: 'Meeting membership is required to access chat.' }, 403)
    }
    if (action === 'list_messages') {
      const { data, error } = await admin.from('meetwave_messages').select('id,sender_id,body,message_type,created_at')
        .eq('meeting_id', meetingId).order('created_at', { ascending: true }).limit(200)
      if (error) return json({ error: 'Could not load meeting chat.' }, 500)
      return json({ messages: data ?? [] })
    }
    const message = typeof body.message === 'string' ? body.message.trim() : ''
    if (!message || message.length > 8000) return json({ error: 'Messages must contain 1–8,000 characters.' }, 400)
    const { data, error } = await admin.from('meetwave_messages')
      .insert({ meeting_id: meetingId, sender_id: userId, body: message, message_type: 'text' })
      .select('id,sender_id,body,message_type,created_at').single()
    if (error) return json({ error: 'Could not send the meeting message.' }, 500)
    return json({ message: data })
  }

  if (action === 'search_invitees') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const query = typeof body.query === 'string' ? body.query.trim().replace(/^@/, '') : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || query.length < 2 || query.length > 32) {
      return json({ error: 'A valid meeting and username search of 2–32 characters are required.' }, 400)
    }
    const { data: meeting } = await admin.from('meetwave_meetings')
      .select('id,host_id').eq('id', meetingId).maybeSingle()
    if (!meeting || meeting.host_id !== userId) return json({ error: 'Only the meeting host can search invitees.' }, 403)
    const { data: candidates, error } = await admin.from('profiles')
      .select('id,username,display_name')
      .ilike('username', query + '%')
      .neq('id', userId)
      .order('username', { ascending: true })
      .limit(10)
    if (error) return json({ error: 'Could not search Tikora accounts.' }, 500)
    const ids = (candidates ?? []).map((item) => item.id)
    if (!ids.length) return json({ users: [] })
    const [outgoing, incoming] = await Promise.all([
      admin.from('blocks').select('blocked_id').eq('blocker_id', userId).in('blocked_id', ids),
      admin.from('blocks').select('blocker_id').eq('blocked_id', userId).in('blocker_id', ids),
    ])
    if (outgoing.error || incoming.error) return json({ error: 'Could not verify invitation safety.' }, 500)
    const blocked = new Set([
      ...(outgoing.data ?? []).map((item) => item.blocked_id),
      ...(incoming.data ?? []).map((item) => item.blocker_id),
    ])
    return json({ users: (candidates ?? []).filter((item) => !blocked.has(item.id)) })
  }

  if (action === 'invite') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const inviteeId = typeof body.inviteeId === 'string' ? body.inviteeId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || !/^[0-9a-f-]{36}$/i.test(inviteeId)) {
      return json({ error: 'Valid meeting and invitee IDs are required.' }, 400)
    }
    const { data: meeting } = await admin.from('meetwave_meetings').select('id,host_id').eq('id', meetingId).maybeSingle()
    if (!meeting || meeting.host_id !== userId) return json({ error: 'Only the meeting host can invite participants.' }, 403)
    const [outgoingBlock, incomingBlock] = await Promise.all([
      admin.from('blocks').select('blocked_id').eq('blocker_id', userId).eq('blocked_id', inviteeId).maybeSingle(),
      admin.from('blocks').select('blocker_id').eq('blocked_id', userId).eq('blocker_id', inviteeId).maybeSingle(),
    ])
    if (outgoingBlock.data || incomingBlock.data) return json({ error: 'You cannot invite an account involved in a block relationship.' }, 403)
    const token = crypto.randomUUID() + crypto.randomUUID()
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
    const tokenHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    const { data, error } = await admin.from('meetwave_invitations').upsert({
      meeting_id: meetingId, inviter_id: userId, invitee_id: inviteeId,
      token_hash: tokenHash, status: 'pending',
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    }, { onConflict: 'meeting_id,invitee_id' }).select('id,status,expires_at').single()
    if (error) return json({ error: 'Could not create the meeting invitation.' }, 500)
    return json({ invitation: data })
  }

  if (action === 'remove_participant') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const participantId = typeof body.participantId === 'string' ? body.participantId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || !/^[0-9a-f-]{36}$/i.test(participantId)) {
      return json({ error: 'Valid meeting and participant IDs are required.' }, 400)
    }
    const { data: meeting } = await admin.from('meetwave_meetings')
      .select('id,host_id,livekit_room_name').eq('id', meetingId).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants')
      .select('role').eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!meeting || (meeting.host_id !== userId && actor?.role !== 'co_host')) {
      return json({ error: 'Only the host or an authorized co-host can remove participants.' }, 403)
    }
    if (participantId === meeting.host_id || participantId === userId) {
      return json({ error: 'The host cannot remove themselves or another host account.' }, 400)
    }
    const { data: target } = await admin.from('meetwave_participants')
      .select('id,role').eq('meeting_id', meetingId).eq('user_id', participantId).maybeSingle()
    if (!target || target.role === 'host') return json({ error: 'Participant was not found or cannot be removed.' }, 404)
    const timestamp = new Date().toISOString()
    const { error } = await admin.from('meetwave_participants').update({
      status: 'removed', left_at: timestamp, updated_at: timestamp,
    }).eq('id', target.id)
    if (error) return json({ error: 'Could not update participant access.' }, 500)
    try {
      const config = getLiveKitConfig()
      const livekit = new RoomServiceClient(config.httpUrl, config.apiKey, config.apiSecret)
      await livekit.removeParticipant(meeting.livekit_room_name, participantId)
    } catch (error) {
      console.error('[meetwave-api] Participant removal from media room failed:', errorMessage(error))
      await admin.from('meetwave_participants').update({ status: 'joined', left_at: null, updated_at: new Date().toISOString() }).eq('id', target.id)
      return json({ error: 'LiveKit could not remove the participant. Their meeting access was left unchanged.' }, 502)
    }
    await admin.from('meetwave_attendance').update({ left_at: timestamp })
      .eq('meeting_id', meetingId).eq('participant_id', target.id).is('left_at', null)
    await admin.from('meetwave_audit_logs').insert({
      meeting_id: meetingId, actor_id: userId, action: 'participant.removed', metadata: { participant_id: participantId },
    })
    return json({ success: true })
  }

  if (action === 'get_settings') {
    const { data, error } = await admin.from('meetwave_user_settings')
      .select('preferences').eq('user_id', userId).maybeSingle()
    if (error) return json({ error: 'Could not load MeetWave settings.' }, 500)
    return json({ preferences: data?.preferences ?? {} })
  }

  if (action === 'save_settings') {
    const supplied = body.preferences
    if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied)) {
      return json({ error: 'Settings must be provided as an object.' }, 400)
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
      if (!allowed[key] || !allowed[key](value)) return json({ error: 'Unsupported or invalid setting: ' + key }, 400)
      preferences[key] = value as boolean
    }
    const { error } = await admin.from('meetwave_user_settings').upsert({
      user_id: userId, preferences, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' })
    if (error) return json({ error: 'Could not save MeetWave settings.' }, 500)
    return json({ preferences })
  }

  if (action === 'assign_cohost') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const participantUserId = typeof body.participantId === 'string' ? body.participantId : ''
    const role = body.role === 'co_host' ? 'co_host' : body.role === 'participant' ? 'participant' : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || !/^[0-9a-f-]{36}$/i.test(participantUserId) || !role) {
      return json({ error: 'Valid meeting, participant and role are required.' }, 400)
    }
    const { data: meeting } = await admin.from('meetwave_meetings').select('id,host_id').eq('id', meetingId).maybeSingle()
    if (!meeting || meeting.host_id !== userId) return json({ error: 'Only the meeting host can manage co-host roles.' }, 403)
    if (participantUserId === userId) return json({ error: 'The host already has host permissions.' }, 400)
    const { data: target, error: targetError } = await admin.from('meetwave_participants')
      .select('id,role,status').eq('meeting_id', meetingId).eq('user_id', participantUserId).maybeSingle()
    if (targetError || !target || target.role === 'host' || !['joined', 'invited'].includes(target.status)) {
      return json({ error: 'Eligible meeting participant was not found.' }, 404)
    }
    const { error } = await admin.from('meetwave_participants').update({ role, updated_at: new Date().toISOString() }).eq('id', target.id)
    if (error) return json({ error: 'Could not update participant role.' }, 500)
    await admin.from('meetwave_audit_logs').insert({ meeting_id: meetingId, actor_id: userId, action: role === 'co_host' ? 'participant.promoted_to_cohost' : 'participant.demoted_from_cohost', metadata: { participant_id: participantUserId } })
    return json({ success: true, role })
  }

  if (action === 'create_poll') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const question = typeof body.question === 'string' ? body.question.trim() : ''
    const options = Array.isArray(body.options) ? body.options.map((item) => typeof item === 'string' ? item.trim() : '') : []
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || question.length < 1 || question.length > 1000 ||
        options.length < 2 || options.length > 20 || options.some((item) => !item || item.length > 200) ||
        new Set(options.map((item) => item.toLocaleLowerCase())).size !== options.length) {
      return json({ error: 'Provide a meeting, a question and 2–20 unique options of up to 200 characters.' }, 400)
    }
    const { data: meeting } = await admin.from('meetwave_meetings').select('id,host_id').eq('id', meetingId).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role,status')
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!meeting || (meeting.host_id !== userId && !['co_host', 'presenter'].includes(actor?.role ?? ''))) {
      return json({ error: 'Only the host, co-host or presenter can create a poll.' }, 403)
    }
    const { data, error } = await admin.from('meetwave_polls').insert({
      meeting_id: meetingId, creator_id: userId, question, options, status: 'open',
    }).select('id,meeting_id,creator_id,question,options,status,created_at').single()
    if (error) return json({ error: 'Could not create the poll.' }, 500)
    await admin.from('meetwave_audit_logs').insert({ meeting_id: meetingId, actor_id: userId, action: 'poll.created', metadata: { poll_id: data.id } })
    return json({ poll: data })
  }

  if (action === 'list_polls') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data: member } = await admin.from('meetwave_participants').select('id')
      .eq('meeting_id', meetingId).eq('user_id', userId).in('status', ['joined', 'left']).maybeSingle()
    if (!member) return json({ error: 'Meeting membership is required to view polls.' }, 403)
    const { data, error } = await admin.from('meetwave_polls')
      .select('id,question,options,status,created_at,closed_at,creator_id')
      .eq('meeting_id', meetingId).order('created_at', { ascending: true }).limit(100)
    if (error) return json({ error: 'Could not load meeting polls.' }, 500)
    const ids = (data ?? []).map((poll) => poll.id)
    let votes: Record<string, unknown>[] = []
    if (ids.length) {
      const result = await admin.from('meetwave_poll_responses').select('poll_id,option_index').eq('user_id', userId).in('poll_id', ids)
      if (result.error) return json({ error: 'Could not load your poll responses.' }, 500)
      votes = (result.data ?? []) as Record<string, unknown>[]
    }
    return json({ polls: data ?? [], myVotes: votes })
  }

  if (action === 'vote_poll') {
    const pollId = typeof body.pollId === 'string' ? body.pollId : ''
    const optionIndex = Number(body.optionIndex)
    if (!/^[0-9a-f-]{36}$/i.test(pollId) || !Number.isInteger(optionIndex) || optionIndex < 0) {
      return json({ error: 'Valid poll ID and option index required.' }, 400)
    }
    const { data: poll } = await admin.from('meetwave_polls').select('id,meeting_id,options,status').eq('id', pollId).maybeSingle()
    if (!poll || poll.status !== 'open' || !Array.isArray(poll.options) || optionIndex >= poll.options.length) {
      return json({ error: 'Poll is closed or the selected option is invalid.' }, 409)
    }
    const { data: member } = await admin.from('meetwave_participants').select('id')
      .eq('meeting_id', poll.meeting_id).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!member) return json({ error: 'Join the meeting before voting.' }, 403)
    const { error } = await admin.from('meetwave_poll_responses').upsert({
      poll_id: pollId, user_id: userId, option_index: optionIndex,
    }, { onConflict: 'poll_id,user_id' })
    if (error) return json({ error: 'Could not save your poll response.' }, 500)
    return json({ success: true })
  }

  if (action === 'close_poll') {
    const pollId = typeof body.pollId === 'string' ? body.pollId : ''
    if (!/^[0-9a-f-]{36}$/i.test(pollId)) return json({ error: 'Valid poll ID required.' }, 400)
    const { data: poll } = await admin.from('meetwave_polls').select('id,meeting_id').eq('id', pollId).maybeSingle()
    if (!poll) return json({ error: 'Poll not found.' }, 404)
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id').eq('id', poll.meeting_id).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role')
      .eq('meeting_id', poll.meeting_id).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (meeting?.host_id !== userId && !['co_host', 'presenter'].includes(actor?.role ?? '')) {
      return json({ error: 'Only the host, co-host or presenter can close this poll.' }, 403)
    }
    const { error } = await admin.from('meetwave_polls').update({ status: 'closed', closed_at: new Date().toISOString() }).eq('id', pollId)
    if (error) return json({ error: 'Could not close the poll.' }, 500)
    return json({ success: true })
  }

  if (action === 'create_whiteboard' || action === 'list_whiteboards') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id').eq('id', meetingId).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role,status')
      .eq('meeting_id', meetingId).eq('user_id', userId).in('status', ['joined', 'left']).maybeSingle()
    if (!meeting || (meeting.host_id !== userId && !actor)) return json({ error: 'Meeting membership is required.' }, 403)
    if (action === 'list_whiteboards') {
      const { data, error } = await admin.from('meetwave_whiteboards')
        .select('id,title,owner_id,document,updated_at,created_at').eq('meeting_id', meetingId)
        .order('created_at', { ascending: true }).limit(50)
      if (error) return json({ error: 'Could not load meeting whiteboards.' }, 500)
      return json({ whiteboards: data ?? [] })
    }
    if (meeting.host_id !== userId && !['co_host', 'presenter'].includes(actor?.role ?? '')) {
      return json({ error: 'Only the host, co-host or presenter can create a whiteboard.' }, 403)
    }
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : 'Meeting whiteboard'
    const { data, error } = await admin.from('meetwave_whiteboards').insert({
      meeting_id: meetingId, owner_id: userId, title: title || 'Meeting whiteboard', document: {},
    }).select('id,title,owner_id,document,updated_at,created_at').single()
    if (error) return json({ error: 'Could not create the whiteboard.' }, 500)
    return json({ whiteboard: data })
  }

  if (action === 'update_whiteboard') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const whiteboardId = typeof body.whiteboardId === 'string' ? body.whiteboardId : ''
    const document = body.document
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || !/^[0-9a-f-]{36}$/i.test(whiteboardId) ||
        !document || typeof document !== 'object' || Array.isArray(document) ||
        new TextEncoder().encode(JSON.stringify(document)).length > 200_000) {
      return json({ error: 'Provide a valid whiteboard and a JSON document smaller than 200 KB.' }, 400)
    }
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id').eq('id', meetingId).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role,status')
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!meeting || (meeting.host_id !== userId && !['co_host', 'presenter'].includes(actor?.role ?? ''))) {
      return json({ error: 'Only the host, co-host or presenter can edit the whiteboard.' }, 403)
    }
    const { data, error } = await admin.from('meetwave_whiteboards').update({
      document, updated_at: new Date().toISOString(),
    }).eq('id', whiteboardId).eq('meeting_id', meetingId)
      .select('id,title,document,updated_at').maybeSingle()
    if (error || !data) return json({ error: 'Could not update the whiteboard.' }, 500)
    return json({ whiteboard: data })
  }

  if (action === 'create_breakout_room' || action === 'list_breakout_rooms') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id').eq('id', meetingId).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role,status')
      .eq('meeting_id', meetingId).eq('user_id', userId).in('status', ['joined', 'left']).maybeSingle()
    if (!meeting || (meeting.host_id !== userId && !actor)) return json({ error: 'Meeting membership is required.' }, 403)
    if (action === 'list_breakout_rooms') {
      const { data, error } = await admin.from('meetwave_breakout_rooms')
        .select('id,name,status,livekit_room_name,created_at,meetwave_breakout_assignments(participant_id)')
        .eq('meeting_id', meetingId).order('created_at', { ascending: true }).limit(50)
      if (error) return json({ error: 'Could not load breakout room assignments.' }, 500)
      return json({ breakoutRooms: data ?? [] })
    }
    if (meeting.host_id !== userId && !['co_host'].includes(actor?.role ?? '')) {
      return json({ error: 'Only the host or a co-host can create breakout rooms.' }, 403)
    }
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name || name.length > 100) return json({ error: 'Breakout room name must contain 1–100 characters.' }, 400)
    const roomId = crypto.randomUUID()
    const { data, error } = await admin.from('meetwave_breakout_rooms').insert({
      meeting_id: meetingId, name, livekit_room_name: 'meetwave-breakout-' + roomId.replaceAll('-', ''),
    }).select('id,name,status,livekit_room_name,created_at').single()
    if (error) return json({ error: 'Could not create the breakout room.' }, 500)
    return json({ breakoutRoom: data })
  }

  if (action === 'assign_breakout_participants') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const breakoutRoomId = typeof body.breakoutRoomId === 'string' ? body.breakoutRoomId : ''
    const participantIds = Array.isArray(body.participantIds) ? [...new Set(body.participantIds.filter((id): id is string => typeof id === 'string'))] : []
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || !/^[0-9a-f-]{36}$/i.test(breakoutRoomId) ||
        participantIds.length < 1 || participantIds.length > 100 || participantIds.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) {
      return json({ error: 'Provide a meeting, breakout room and 1–100 valid participant IDs.' }, 400)
    }
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id').eq('id', meetingId).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role')
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!meeting || (meeting.host_id !== userId && actor?.role !== 'co_host')) return json({ error: 'Only the host or co-host can assign breakout rooms.' }, 403)
    const { data: breakout } = await admin.from('meetwave_breakout_rooms').select('id')
      .eq('id', breakoutRoomId).eq('meeting_id', meetingId).eq('status', 'open').maybeSingle()
    if (!breakout) return json({ error: 'Open breakout room not found.' }, 404)
    const { data: participants } = await admin.from('meetwave_participants').select('id,user_id')
      .eq('meeting_id', meetingId).in('user_id', participantIds).eq('status', 'joined')
    if ((participants ?? []).length !== participantIds.length) return json({ error: 'Every assigned account must be an active meeting participant.' }, 400)
    const participantRecordIds = (participants ?? []).map((participant) => participant.id)
    const { error: clearError } = await admin.from('meetwave_breakout_assignments').delete().in('participant_id', participantRecordIds)
    if (clearError) return json({ error: 'Could not clear previous breakout assignments.' }, 500)
    const assignments = participantRecordIds.map((participantId) => ({ breakout_room_id: breakoutRoomId, participant_id: participantId }))
    const { error } = await admin.from('meetwave_breakout_assignments').insert(assignments)
    if (error) return json({ error: 'Could not save breakout assignments.' }, 500)
    return json({ assigned: assignments.length })
  }

  if (action === 'close_breakout_room') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const breakoutRoomId = typeof body.breakoutRoomId === 'string' ? body.breakoutRoomId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || !/^[0-9a-f-]{36}$/i.test(breakoutRoomId)) return json({ error: 'Valid meeting and breakout room IDs required.' }, 400)
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id').eq('id', meetingId).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role')
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!meeting || (meeting.host_id !== userId && actor?.role !== 'co_host')) return json({ error: 'Only the host or co-host can close breakout rooms.' }, 403)
    const { error } = await admin.from('meetwave_breakout_rooms').update({ status: 'closed' })
      .eq('id', breakoutRoomId).eq('meeting_id', meetingId)
    if (error) return json({ error: 'Could not close breakout room.' }, 500)
    return json({ success: true })
  }

  if (action === 'create_webinar') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const capacity = Number.isInteger(body.capacity) ? Number(body.capacity) : 500
    const registrationRequired = body.registrationRequired !== false
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || capacity < 2 || capacity > 10000) return json({ error: 'Valid meeting and webinar capacity between 2 and 10,000 required.' }, 400)
    const { data: meeting } = await admin.from('meetwave_meetings').select('id,host_id').eq('id', meetingId).maybeSingle()
    if (!meeting || meeting.host_id !== userId) return json({ error: 'Only the meeting host can create a webinar.' }, 403)
    const { data, error } = await admin.from('meetwave_webinars').insert({
      meeting_id: meetingId, organizer_id: userId, registration_required: registrationRequired, capacity,
    }).select('id,meeting_id,organizer_id,registration_required,capacity,created_at').single()
    if (error) return json({ error: 'Could not create the webinar.' }, 500)
    return json({ webinar: data })
  }

  if (action === 'register_webinar') {
    const webinarId = typeof body.webinarId === 'string' ? body.webinarId : ''
    if (!/^[0-9a-f-]{36}$/i.test(webinarId)) return json({ error: 'Valid webinar ID required.' }, 400)
    const { data: webinar } = await admin.from('meetwave_webinars').select('id,meeting_id,capacity').eq('id', webinarId).maybeSingle()
    if (!webinar) return json({ error: 'Webinar not found.' }, 404)
    const { data: meeting } = await admin.from('meetwave_meetings').select('id,host_id,visibility,status').eq('id', webinar.meeting_id).maybeSingle()
    if (!meeting || ['ended', 'cancelled'].includes(meeting.status)) return json({ error: 'Webinar is no longer available.' }, 409)
    if (meeting.visibility === 'private' && meeting.host_id !== userId) {
      const { data: invitation } = await admin.from('meetwave_invitations').select('id')
        .eq('meeting_id', meeting.id).eq('invitee_id', userId).eq('status', 'pending')
        .gt('expires_at', new Date().toISOString()).maybeSingle()
      if (!invitation) return json({ error: 'A valid invitation is required to register for this private webinar.' }, 403)
    }
    const { data: registrationId, error } = await admin.rpc('meetwave_register_webinar', {
      p_webinar_id: webinarId, p_user_id: userId,
    })
    if (error || !registrationId) {
      const isFull = /registration is full/i.test(error?.message ?? '')
      return json({ error: isFull ? 'Webinar registration is full.' : 'Could not register for the webinar.' }, isFull ? 409 : 500)
    }
    const { data } = await admin.from('meetwave_webinar_registrations')
      .select('id,status,created_at').eq('id', registrationId).single()
    return json({ registration: data })
  }

  if (action === 'list_attendance') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id').eq('id', meetingId).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role')
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!meeting || (meeting.host_id !== userId && actor?.role !== 'co_host')) return json({ error: 'Only the host or co-host can view attendance.' }, 403)
    const { data, error } = await admin.from('meetwave_attendance')
      .select('id,participant_id,joined_at,left_at,duration_seconds,meetwave_participants(user_id,role)')
      .eq('meeting_id', meetingId).order('joined_at', { ascending: true }).limit(1000)
    if (error) return json({ error: 'Could not load attendance records.' }, 500)
    return json({ attendance: data ?? [] })
  }

  if (action === 'ask_question') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const question = typeof body.question === 'string' ? body.question.trim() : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || question.length < 1 || question.length > 1500) {
      return json({ error: 'Provide a valid meeting and a question of 1–1,500 characters.' }, 400)
    }
    const { data: member } = await admin.from('meetwave_participants').select('id')
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!member) return json({ error: 'Join the meeting before submitting a question.' }, 403)
    const { data, error } = await admin.from('meetwave_questions').insert({
      meeting_id: meetingId, user_id: userId, body: question, status: 'submitted',
    }).select('id,meeting_id,user_id,body,status,is_anonymous,created_at').single()
    if (error) return json({ error: 'Could not submit your question.' }, 500)
    return json({ question: { ...data, vote_count: 0 } })
  }

  if (action === 'list_questions') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data: member } = await admin.from('meetwave_participants').select('id')
      .eq('meeting_id', meetingId).eq('user_id', userId).in('status', ['joined', 'left']).maybeSingle()
    if (!member) return json({ error: 'Meeting membership is required to view Q&A.' }, 403)
    const { data, error } = await admin.from('meetwave_questions')
      .select('id,meeting_id,user_id,body,status,is_anonymous,created_at')
      .eq('meeting_id', meetingId).neq('status', 'dismissed')
      .order('created_at', { ascending: true }).limit(200)
    if (error) return json({ error: 'Could not load meeting questions.' }, 500)
    const ids = (data ?? []).map((item) => item.id)
    const voteCounts: Record<string, number> = {}
    if (ids.length) {
      const votes = await admin.from('meetwave_question_votes').select('question_id').in('question_id', ids)
      if (votes.error) return json({ error: 'Could not load question votes.' }, 500)
      for (const vote of votes.data ?? []) voteCounts[vote.question_id] = (voteCounts[vote.question_id] ?? 0) + 1
    }
    return json({ questions: (data ?? []).map((item) => ({ ...item, vote_count: voteCounts[item.id] ?? 0 })) })
  }

  if (action === 'vote_question') {
    const questionId = typeof body.questionId === 'string' ? body.questionId : ''
    if (!/^[0-9a-f-]{36}$/i.test(questionId)) return json({ error: 'Valid question ID required.' }, 400)
    const { data: question } = await admin.from('meetwave_questions').select('id,meeting_id,status').eq('id', questionId).maybeSingle()
    if (!question || question.status === 'dismissed') return json({ error: 'Question is unavailable.' }, 404)
    const { data: member } = await admin.from('meetwave_participants').select('id')
      .eq('meeting_id', question.meeting_id).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!member) return json({ error: 'Join the meeting before voting.' }, 403)
    const { error } = await admin.from('meetwave_question_votes').upsert({
      question_id: questionId, user_id: userId,
    }, { onConflict: 'question_id,user_id', ignoreDuplicates: true })
    if (error) return json({ error: 'Could not record your vote.' }, 500)
    const votes = await admin.from('meetwave_question_votes').select('user_id', { count: 'exact', head: true }).eq('question_id', questionId)
    if (votes.error) return json({ error: 'Vote saved, but the vote total could not be refreshed.' }, 500)
    return json({ success: true, vote_count: votes.count ?? 0 })
  }

  if (action === 'moderate_question') {
    const questionId = typeof body.questionId === 'string' ? body.questionId : ''
    const status = ['approved', 'answered', 'dismissed'].includes(String(body.status)) ? String(body.status) : ''
    if (!/^[0-9a-f-]{36}$/i.test(questionId) || !status) return json({ error: 'Valid question and moderation status required.' }, 400)
    const { data: question } = await admin.from('meetwave_questions').select('id,meeting_id').eq('id', questionId).maybeSingle()
    if (!question) return json({ error: 'Question not found.' }, 404)
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id').eq('id', question.meeting_id).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role,status')
      .eq('meeting_id', question.meeting_id).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!meeting || (meeting.host_id !== userId && !['co_host', 'presenter'].includes(actor?.role ?? ''))) {
      return json({ error: 'Only the host, co-host or presenter can moderate Q&A.' }, 403)
    }
    const { error } = await admin.from('meetwave_questions').update({
      status, updated_at: new Date().toISOString(),
    }).eq('id', questionId)
    if (error) return json({ error: 'Could not update question status.' }, 500)
    await admin.from('meetwave_audit_logs').insert({
      meeting_id: question.meeting_id, actor_id: userId, action: 'question.moderated',
      metadata: { question_id: questionId, status },
    })
    return json({ success: true, status })
  }

  if (action === 'toggle_hand_raise') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const raised = body.raised === true
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || typeof body.raised !== 'boolean') {
      return json({ error: 'Meeting ID and hand-raise state are required.' }, 400)
    }
    const { data: member } = await admin.from('meetwave_participants').select('id')
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!member) return json({ error: 'Join the meeting before raising your hand.' }, 403)
    const { error } = await admin.from('meetwave_hand_raises').upsert({
      meeting_id: meetingId, user_id: userId, is_raised: raised,
      raised_at: raised ? new Date().toISOString() : undefined,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'meeting_id,user_id' })
    if (error) return json({ error: 'Could not update hand-raise status.' }, 500)
    return json({ success: true, raised })
  }

  if (action === 'get_hand_raise') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data: member } = await admin.from('meetwave_participants').select('id')
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!member) return json({ error: 'Join the meeting to check hand-raise status.' }, 403)
    const { data, error } = await admin.from('meetwave_hand_raises').select('is_raised')
      .eq('meeting_id', meetingId).eq('user_id', userId).maybeSingle()
    if (error) return json({ error: 'Could not load your hand-raise status.' }, 500)
    return json({ raised: data?.is_raised ?? false })
  }

  if (action === 'list_hand_raises') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id').eq('id', meetingId).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role,status')
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!meeting || (meeting.host_id !== userId && actor?.role !== 'co_host')) {
      return json({ error: 'Only the host or co-host can view the hand-raise queue.' }, 403)
    }
    const { data, error } = await admin.from('meetwave_hand_raises')
      .select('user_id,raised_at').eq('meeting_id', meetingId).eq('is_raised', true)
      .order('raised_at', { ascending: true }).limit(500)
    if (error) return json({ error: 'Could not load hand raises.' }, 500)
    return json({ handRaises: data ?? [] })
  }

  if (action === 'send_reaction') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    const reaction = typeof body.reaction === 'string' ? body.reaction : ''
    const allowedReactions = ['thumbs_up', 'clap', 'heart', 'laugh', 'wow', 'celebrate']
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || !allowedReactions.includes(reaction)) {
      return json({ error: 'Choose a valid meeting and reaction.' }, 400)
    }
    const { data: member } = await admin.from('meetwave_participants').select('id')
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!member) return json({ error: 'Join the meeting before sending reactions.' }, 403)
    const since = new Date(Date.now() - 5000).toISOString()
    const recent = await admin.from('meetwave_reactions').select('id', { count: 'exact', head: true })
      .eq('meeting_id', meetingId).eq('user_id', userId).gte('created_at', since)
    if (recent.error) return json({ error: 'Could not verify reaction rate limit.' }, 500)
    if ((recent.count ?? 0) >= 5) return json({ error: 'Please wait before sending another reaction.' }, 429)
    const { data, error } = await admin.from('meetwave_reactions').insert({
      meeting_id: meetingId, user_id: userId, reaction,
    }).select('id,reaction,created_at,user_id').single()
    if (error) return json({ error: 'Could not send reaction.' }, 500)
    return json({ reaction: data })
  }

  if (action === 'set_meeting_lock') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || typeof body.locked !== 'boolean') {
      return json({ error: 'Meeting ID and lock state are required.' }, 400)
    }
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id,settings')
      .eq('id', meetingId).maybeSingle()
    if (!meeting || meeting.host_id !== userId) return json({ error: 'Only the meeting host can lock or unlock the meeting.' }, 403)
    const settings = meeting.settings && typeof meeting.settings === 'object' ? meeting.settings : {}
    const nextSettings = { ...settings, meeting_locked: body.locked }
    const { error } = await admin.from('meetwave_meetings').update({
      settings: nextSettings, updated_at: new Date().toISOString(),
    }).eq('id', meetingId)
    if (error) return json({ error: 'Could not update meeting lock.' }, 500)
    await admin.from('meetwave_audit_logs').insert({
      meeting_id: meetingId, actor_id: userId, action: body.locked ? 'meeting.locked' : 'meeting.unlocked',
    })
    return json({ locked: body.locked })
  }

  if (action === 'get_meeting_lock') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id,settings')
      .eq('id', meetingId).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role,status')
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!meeting || (meeting.host_id !== userId && actor?.role !== 'co_host')) {
      return json({ error: 'Only the host or co-host can view meeting lock status.' }, 403)
    }
    return json({ locked: meeting.settings?.meeting_locked === true })
  }

  if (action === 'set_waiting_room') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId) || typeof body.enabled !== 'boolean') {
      return json({ error: 'Meeting ID and enabled state are required.' }, 400)
    }
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id,settings')
      .eq('id', meetingId).maybeSingle()
    if (!meeting || meeting.host_id !== userId) return json({ error: 'Only the meeting host can change waiting room settings.' }, 403)
    const settings = meeting.settings && typeof meeting.settings === 'object' ? meeting.settings : {}
    const nextSettings = { ...settings, waiting_room_enabled: body.enabled }
    const { error } = await admin.from('meetwave_meetings').update({
      settings: nextSettings, updated_at: new Date().toISOString(),
    }).eq('id', meetingId)
    if (error) return json({ error: 'Could not update waiting room settings.' }, 500)
    await admin.from('meetwave_audit_logs').insert({
      meeting_id: meetingId, actor_id: userId, action: 'waiting_room.setting_changed',
      metadata: { enabled: body.enabled },
    })
    return json({ enabled: body.enabled })
  }

  if (action === 'get_waiting_room') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id,settings')
      .eq('id', meetingId).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role,status')
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!meeting || (meeting.host_id !== userId && actor?.role !== 'co_host')) {
      return json({ error: 'Only the host or co-host can manage the waiting room.' }, 403)
    }
    return json({ enabled: meeting.settings?.waiting_room_enabled === true })
  }

  if (action === 'list_waiting_room') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id')
      .eq('id', meetingId).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role,status')
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!meeting || (meeting.host_id !== userId && actor?.role !== 'co_host')) {
      return json({ error: 'Only the host or co-host can view the waiting room.' }, 403)
    }
    const { data, error } = await admin.from('meetwave_waiting_room')
      .select('id,user_id,status,requested_at').eq('meeting_id', meetingId).eq('status', 'waiting')
      .order('requested_at', { ascending: true }).limit(500)
    if (error) return json({ error: 'Could not load the waiting room queue.' }, 500)
    return json({ waiting: data ?? [] })
  }

  if (action === 'cancel_waiting_room_request') {
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : ''
    if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return json({ error: 'Valid meeting ID required.' }, 400)
    const { data, error } = await admin.from('meetwave_waiting_room').delete()
      .eq('meeting_id', meetingId).eq('user_id', userId).eq('status', 'waiting')
      .select('id').maybeSingle()
    if (error) return json({ error: 'Could not cancel the admission request.' }, 500)
    if (!data) return json({ error: 'No pending admission request was found.' }, 404)
    await admin.from('meetwave_audit_logs').insert({
      meeting_id: meetingId, actor_id: userId, action: 'waiting_room.request_cancelled',
    })
    return json({ success: true })
  }

  if (action === 'moderate_waiting_room') {
    const waitingId = typeof body.waitingId === 'string' ? body.waitingId : ''
    const status = body.status === 'admitted' || body.status === 'denied' ? body.status : ''
    if (!/^[0-9a-f-]{36}$/i.test(waitingId) || !status) return json({ error: 'Valid waiting entry and decision required.' }, 400)
    const { data: entry } = await admin.from('meetwave_waiting_room').select('id,meeting_id,user_id')
      .eq('id', waitingId).eq('status', 'waiting').maybeSingle()
    if (!entry) return json({ error: 'Waiting room entry not found or already reviewed.' }, 404)
    const { data: meeting } = await admin.from('meetwave_meetings').select('host_id')
      .eq('id', entry.meeting_id).maybeSingle()
    const { data: actor } = await admin.from('meetwave_participants').select('role,status')
      .eq('meeting_id', entry.meeting_id).eq('user_id', userId).eq('status', 'joined').maybeSingle()
    if (!meeting || (meeting.host_id !== userId && actor?.role !== 'co_host')) {
      return json({ error: 'Only the host or co-host can admit participants.' }, 403)
    }
    const { data: reviewed, error } = await admin.from('meetwave_waiting_room').update({
      status, reviewed_at: new Date().toISOString(), reviewed_by: userId,
    }).eq('id', waitingId).eq('status', 'waiting').select('id').maybeSingle()
    if (error) return json({ error: 'Could not update waiting room entry.' }, 500)
    if (!reviewed) return json({ error: 'This admission request was already reviewed.' }, 409)
    await admin.from('meetwave_audit_logs').insert({
      meeting_id: entry.meeting_id, actor_id: userId,
      action: status === 'admitted' ? 'waiting_room.participant_admitted' : 'waiting_room.participant_denied',
      metadata: { participant_id: entry.user_id },
    })
    return json({ success: true, status })
  }

  return json({ error: 'Unsupported MeetWave action.' }, 400)
})
