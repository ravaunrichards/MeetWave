import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { Room, RoomEvent, Track, type Participant } from 'livekit-client'
import { supabase } from './lib/supabase'
import { getTikoraAccessToken } from './lib/tikora-auth'
import './meetwave.css'

type Meeting = {
  id: string
  host_id: string
  title: string
  meeting_code: string
  visibility: 'private' | 'unlisted' | 'public'
  status: 'scheduled' | 'active' | 'ended' | 'cancelled'
  scheduled_at: string | null
  started_at: string | null
  ended_at: string | null
  max_participants: number
  created_at: string
}
type Message = { id: string; sender_id: string; body: string; created_at: string }
type Invitee = { id: string; username: string; display_name: string }
type ActiveMeeting = { id: string; title: string; role: string; roomName: string; meetingCode: string }
type Poll = { id: string; question: string; options: string[]; status: 'open' | 'closed' | 'draft'; created_at: string }
type Whiteboard = { id: string; title: string; document: Record<string, unknown>; updated_at: string }
type WhiteboardStroke = { color: string; width: number; points: Array<{ x: number; y: number }> }
type BreakoutRoom = { id: string; name: string; status: 'open' | 'closed'; livekit_room_name: string }
type Webinar = { id: string; capacity: number; registration_required: boolean }
type Question = { id: string; user_id: string; body: string; status: 'submitted' | 'approved' | 'answered' | 'dismissed'; vote_count: number; created_at: string }
type HandRaise = { user_id: string; raised_at: string }
type ReactionEvent = { id: string; user_id: string; reaction: string; created_at: string }
type WaitingEntry = { id: string; user_id: string; requested_at: string }

async function callMeetWave<T>(action: string, values: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error('MeetWave service configuration is missing.')
  const accessToken = getTikoraAccessToken()
  if (!accessToken) throw new Error('Your Tikora session expired. Reopen MeetWave from Tikora to reconnect.')
  const { data, error } = await supabase.functions.invoke('meetwave-api', {
    body: { action, ...values },
    headers: { Authorization: 'Bearer ' + accessToken },
  })
  if (error) throw new Error(error.message || 'MeetWave request failed.')
  if (data?.error) throw new Error(String(data.error))
  return data as T
}

function ParticipantTile({ participant, local }: { participant: Participant; local: boolean }) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const cameraTrack = participant.getTrackPublication(Track.Source.Camera)?.track
  const screenTrack = participant.getTrackPublication(Track.Source.ScreenShare)?.track
  const videoTrack = screenTrack || cameraTrack
  const audioTrack = participant.getTrackPublication(Track.Source.Microphone)?.track

  useEffect(() => {
    if (!videoTrack || !videoRef.current) return
    videoTrack.attach(videoRef.current)
    return () => { if (videoRef.current) videoTrack.detach(videoRef.current) }
  }, [videoTrack])

  useEffect(() => {
    if (!audioTrack || !audioRef.current) return
    audioTrack.attach(audioRef.current)
    return () => { if (audioRef.current) audioTrack.detach(audioRef.current) }
  }, [audioTrack])

  return (
    <article className="meetwave-participant-tile">
      <video ref={videoRef} autoPlay playsInline muted className="meetwave-video" />
      <audio ref={audioRef} autoPlay />
      {!videoTrack && <div className="meetwave-avatar">{(participant.name || participant.identity).slice(0, 1).toUpperCase()}</div>}
      <span className="meetwave-participant-name">{participant.name || participant.identity}{local ? ' · You' : ''}</span>
    </article>
  )
}

function WhiteboardCanvas({ board, canEdit, onSave }: {
  board: Whiteboard
  canEdit: boolean
  onSave: (document: Record<string, unknown>) => Promise<void>
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const activeStroke = useRef<WhiteboardStroke | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [color, setColor] = useState('#1d4ed8')
  const [width, setWidth] = useState(4)
  const [strokes, setStrokes] = useState<WhiteboardStroke[]>(() =>
    Array.isArray(board.document.strokes) ? board.document.strokes as WhiteboardStroke[] : []
  )

  useEffect(() => {
    setStrokes(Array.isArray(board.document.strokes) ? board.document.strokes as WhiteboardStroke[] : [])
  }, [board.id, board.updated_at])

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    context.clearRect(0, 0, canvas.width, canvas.height)
    for (const stroke of strokes) {
      if (!Array.isArray(stroke.points) || stroke.points.length < 2) continue
      context.beginPath()
      context.moveTo(stroke.points[0].x, stroke.points[0].y)
      for (const point of stroke.points.slice(1)) context.lineTo(point.x, point.y)
      context.strokeStyle = stroke.color
      context.lineWidth = stroke.width
      context.lineCap = 'round'
      context.lineJoin = 'round'
      context.stroke()
    }
  }, [strokes])

  const pointFrom = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget
    const rect = canvas.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(canvas.width, (event.clientX - rect.left) * canvas.width / rect.width)),
      y: Math.max(0, Math.min(canvas.height, (event.clientY - rect.top) * canvas.height / rect.height)),
    }
  }

  const beginStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!canEdit || saving) return
    event.currentTarget.setPointerCapture(event.pointerId)
    activeStroke.current = { color, width, points: [pointFrom(event)] }
  }

  const continueStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    const stroke = activeStroke.current
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!stroke || !context) return
    const point = pointFrom(event)
    const previous = stroke.points[stroke.points.length - 1]
    stroke.points.push(point)
    context.beginPath()
    context.moveTo(previous.x, previous.y)
    context.lineTo(point.x, point.y)
    context.strokeStyle = stroke.color
    context.lineWidth = stroke.width
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.stroke()
  }

  const finishStroke = async () => {
    const stroke = activeStroke.current
    activeStroke.current = null
    if (!stroke || stroke.points.length < 2) return
    const next = [...strokes, stroke]
    setStrokes(next)
    setSaving(true)
    setSaveError('')
    try { await onSave({ ...board.document, strokes: next, canvas: { width: 1200, height: 700 } }) }
    catch { setSaveError('Your drawing could not be saved. Try again.') }
    finally { setSaving(false) }
  }

  const changeStrokes = async (next: WhiteboardStroke[]) => {
    setStrokes(next)
    setSaving(true)
    setSaveError('')
    try { await onSave({ ...board.document, strokes: next, canvas: { width: 1200, height: 700 } }) }
    catch { setSaveError('Your drawing could not be saved. Try again.') }
    finally { setSaving(false) }
  }

  return (
    <article className="meetwave-tool-card meetwave-whiteboard-card">
      <div className="meetwave-whiteboard-heading">
        <strong>{board.title}</strong><small>{saving ? 'Saving…' : 'Saved collaborative board'}</small>
      </div>
      {canEdit && <div className="meetwave-whiteboard-tools">
        <label>Pen colour <input aria-label="Pen colour" type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label>
        <label>Pen size <input aria-label="Pen size" type="range" min="1" max="18" value={width} onChange={(event) => setWidth(Number(event.target.value))} /></label>
        <button disabled={saving || !strokes.length} onClick={() => void changeStrokes(strokes.slice(0, -1))}>Undo</button>
        <button disabled={saving || !strokes.length} onClick={() => void changeStrokes([])}>Clear</button>
      </div>}
      <canvas
        ref={canvasRef}
        width={1200}
        height={700}
        className={canEdit ? 'meetwave-whiteboard-canvas is-editable' : 'meetwave-whiteboard-canvas'}
        aria-label={board.title + ' whiteboard'}
        onPointerDown={beginStroke}
        onPointerMove={continueStroke}
        onPointerUp={() => void finishStroke()}
        onPointerCancel={() => void finishStroke()}
      />
      {saveError && <small role="alert">{saveError}</small>}
      {!canEdit && <small>View only · a host, co-host or presenter can edit this board.</small>}
    </article>
  )
}

export default function MeetWave({ onClose }: { onClose: () => void }) {
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [title, setTitle] = useState('Quick meeting')
  const [scheduleAt, setScheduleAt] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [visibility, setVisibility] = useState<'unlisted' | 'private'>('unlisted')
  const [inviteQuery, setInviteQuery] = useState('')
  const [invitees, setInvitees] = useState<Invitee[]>([])
  const [activeMeeting, setActiveMeeting] = useState<ActiveMeeting | null>(null)
  const [room, setRoom] = useState<Room | null>(null)
  const [participants, setParticipants] = useState<Participant[]>([])
  const [messages, setMessages] = useState<Message[]>([])
  const [messageDraft, setMessageDraft] = useState('')
  const [micEnabled, setMicEnabled] = useState(false)
  const [cameraEnabled, setCameraEnabled] = useState(false)
  const [screenShareEnabled, setScreenShareEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [preferences, setPreferences] = useState({
    startMuted: true, startCameraOff: true, noiseSuppression: true, echoCancellation: true, screenShareEnabled: true,
  })
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [polls, setPolls] = useState<Poll[]>([])
  const [pollQuestion, setPollQuestion] = useState('')
  const [pollOptionsDraft, setPollOptionsDraft] = useState('')
  const [myVotes, setMyVotes] = useState<Record<string, number>>({})
  const [whiteboards, setWhiteboards] = useState<Whiteboard[]>([])
  const [breakoutRooms, setBreakoutRooms] = useState<BreakoutRoom[]>([])
  const [breakoutName, setBreakoutName] = useState('')
  const [selectedBreakoutParticipant, setSelectedBreakoutParticipant] = useState('')
  const [webinarId, setWebinarId] = useState('')
  const [attendance, setAttendance] = useState<Array<Record<string, unknown>>>([])
  const [questions, setQuestions] = useState<Question[]>([])
  const [questionDraft, setQuestionDraft] = useState('')
  const [handRaised, setHandRaised] = useState(false)
  const [handRaises, setHandRaises] = useState<HandRaise[]>([])
  const [recentReactions, setRecentReactions] = useState<ReactionEvent[]>([])
  const [waitingForAdmission, setWaitingForAdmission] = useState(false)
  const [waitingMeetingCode, setWaitingMeetingCode] = useState('')
  const [waitingMeetingId, setWaitingMeetingId] = useState('')
  const [waitingRoomEnabled, setWaitingRoomEnabled] = useState(false)
  const [meetingLocked, setMeetingLocked] = useState(false)
  const [waitingEntries, setWaitingEntries] = useState<WaitingEntry[]>([])

  const refreshMeetings = useCallback(async () => {
    const result = await callMeetWave<{ meetings: Meeting[] }>('list')
    setMeetings(result.meetings || [])
  }, [])

  useEffect(() => {
    void refreshMeetings().catch((err) => setError(err instanceof Error ? err.message : 'Unable to load meetings.'))
  }, [refreshMeetings])
  useEffect(() => {
    let mounted = true
    void callMeetWave<{ preferences: Record<string, boolean> }>('get_settings').then((result) => {
      if (mounted && result.preferences) setPreferences((current) => ({ ...current, ...result.preferences }))
    }).catch(() => { /* Keep safe defaults when settings are unavailable. */ })
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    if (!activeMeeting) return
    let mounted = true
    void Promise.all([
      callMeetWave<{ polls: Poll[]; myVotes: Array<{ poll_id: string; option_index: number }> }>('list_polls', { meetingId: activeMeeting.id }),
      callMeetWave<{ whiteboards: Whiteboard[] }>('list_whiteboards', { meetingId: activeMeeting.id }),
      callMeetWave<{ breakoutRooms: BreakoutRoom[] }>('list_breakout_rooms', { meetingId: activeMeeting.id }),
      callMeetWave<{ questions: Question[] }>('list_questions', { meetingId: activeMeeting.id }),
    ]).then(([pollResult, whiteboardResult, breakoutResult, questionResult]) => {
      if (!mounted) return
      setPolls(pollResult.polls || [])
      setMyVotes(Object.fromEntries((pollResult.myVotes || []).map((vote) => [vote.poll_id, vote.option_index])))
      setWhiteboards(whiteboardResult.whiteboards || [])
      setBreakoutRooms(breakoutResult.breakoutRooms || [])
      setQuestions(questionResult.questions || [])
    }).catch((err) => {
      if (mounted) setError(err instanceof Error ? err.message : 'Could not load meeting collaboration tools.')
    })
    void callMeetWave<{ raised: boolean }>('get_hand_raise', { meetingId: activeMeeting.id })
      .then((result) => { if (mounted) setHandRaised(Boolean(result.raised)) })
      .catch(() => { if (mounted) setHandRaised(false) })
    if (activeMeeting.role === 'host' || activeMeeting.role === 'co_host') {
      void callMeetWave<{ enabled: boolean }>('get_waiting_room', { meetingId: activeMeeting.id })
        .then((result) => { if (mounted) setWaitingRoomEnabled(result.enabled) })
        .catch(() => { if (mounted) setWaitingRoomEnabled(false) })
      void callMeetWave<{ locked: boolean }>('get_meeting_lock', { meetingId: activeMeeting.id })
        .then((result) => { if (mounted) setMeetingLocked(result.locked) })
        .catch(() => { if (mounted) setMeetingLocked(false) })
      void callMeetWave<{ waiting: WaitingEntry[] }>('list_waiting_room', { meetingId: activeMeeting.id })
        .then((result) => { if (mounted) setWaitingEntries(result.waiting || []) })
        .catch(() => { if (mounted) setWaitingEntries([]) })
      void callMeetWave<{ attendance: Array<Record<string, unknown>> }>('list_attendance', { meetingId: activeMeeting.id })
        .then((result) => { if (mounted) setAttendance(result.attendance || []) })
        .catch(() => { if (mounted) setAttendance([]) })
      void callMeetWave<{ handRaises: HandRaise[] }>('list_hand_raises', { meetingId: activeMeeting.id })
        .then((result) => { if (mounted) setHandRaises(result.handRaises || []) })
        .catch(() => { if (mounted) setHandRaises([]) })
    }
    return () => { mounted = false }
  }, [activeMeeting?.id, activeMeeting?.role])

  const updateMeetingLock = async (locked: boolean) => {
    if (!activeMeeting) return
    try {
      const result = await callMeetWave<{ locked: boolean }>('set_meeting_lock', { meetingId: activeMeeting.id, locked })
      setMeetingLocked(result.locked)
      setNotice(result.locked ? 'Meeting locked. New participants cannot join.' : 'Meeting unlocked.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update meeting lock.') }
  }

  const updateWaitingRoom = async (enabled: boolean) => {
    if (!activeMeeting) return
    try {
      const result = await callMeetWave<{ enabled: boolean }>('set_waiting_room', { meetingId: activeMeeting.id, enabled })
      setWaitingRoomEnabled(result.enabled)
      setNotice(result.enabled ? 'Waiting room enabled for new participants.' : 'Waiting room disabled.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update waiting room.') }
  }

  const moderateWaitingEntry = async (waitingId: string, status: 'admitted' | 'denied') => {
    try {
      await callMeetWave('moderate_waiting_room', { waitingId, status })
      setWaitingEntries((current) => current.filter((entry) => entry.id !== waitingId))
      setNotice(status === 'admitted' ? 'Participant admitted.' : 'Participant denied.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not moderate waiting room entry.') }
  }

  const askQuestion = async () => {
    if (!activeMeeting || !questionDraft.trim()) return
    try {
      const result = await callMeetWave<{ question: Question }>('ask_question', {
        meetingId: activeMeeting.id, question: questionDraft.trim(),
      })
      setQuestions((current) => [...current, result.question])
      setQuestionDraft('')
      setNotice('Your question was sent to the meeting Q&A.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not submit question.') }
  }

  const voteQuestion = async (questionId: string) => {
    try {
      const result = await callMeetWave<{ vote_count: number }>('vote_question', { questionId })
      setQuestions((current) => current.map((item) => item.id === questionId ? { ...item, vote_count: result.vote_count } : item))
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not vote for question.') }
  }

  const moderateQuestion = async (questionId: string, status: 'approved' | 'answered' | 'dismissed') => {
    try {
      await callMeetWave('moderate_question', { questionId, status })
      setQuestions((current) => current.map((item) => item.id === questionId ? { ...item, status } : item).filter((item) => item.status !== 'dismissed'))
      setNotice('Question moderation updated.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not moderate question.') }
  }

  const toggleHandRaise = async () => {
    if (!activeMeeting) return
    const next = !handRaised
    try {
      await callMeetWave('toggle_hand_raise', { meetingId: activeMeeting.id, raised: next })
      setHandRaised(next)
      setNotice(next ? 'Your hand is raised.' : 'Your hand is lowered.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update hand raise.') }
  }

  const sendReaction = async (reaction: string) => {
    if (!activeMeeting) return
    try {
      await callMeetWave('send_reaction', { meetingId: activeMeeting.id, reaction })
      setNotice('Reaction sent.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not send reaction.') }
  }

  const createPoll = async () => {
    if (!activeMeeting) return
    const options = pollOptionsDraft.split('\n').map((value) => value.trim()).filter(Boolean)
    try {
      const result = await callMeetWave<{ poll: Poll }>('create_poll', { meetingId: activeMeeting.id, question: pollQuestion, options })
      setPolls((current) => [...current, result.poll])
      setPollQuestion('')
      setPollOptionsDraft('')
      setNotice('Poll created.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create poll.') }
  }

  const votePoll = async (pollId: string, optionIndex: number) => {
    try {
      await callMeetWave('vote_poll', { pollId, optionIndex })
      setMyVotes((current) => ({ ...current, [pollId]: optionIndex }))
      setNotice('Your vote was saved.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save your vote.') }
  }

  const closePoll = async (pollId: string) => {
    try {
      await callMeetWave('close_poll', { pollId })
      setPolls((current) => current.map((poll) => poll.id === pollId ? { ...poll, status: 'closed' } : poll))
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not close poll.') }
  }

  const saveWhiteboard = async (whiteboardId: string, document: Record<string, unknown>) => {
    if (!activeMeeting) return
    const result = await callMeetWave<{ whiteboard: Whiteboard }>('update_whiteboard', {
      meetingId: activeMeeting.id, whiteboardId, document,
    })
    setWhiteboards((current) => current.map((board) => board.id === whiteboardId ? result.whiteboard : board))
  }

  const createWhiteboard = async () => {
    if (!activeMeeting) return
    try {
      const result = await callMeetWave<{ whiteboard: Whiteboard }>('create_whiteboard', { meetingId: activeMeeting.id })
      setWhiteboards((current) => [...current, result.whiteboard])
      setNotice('Whiteboard created. You can now draw and save collaborative strokes.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create whiteboard.') }
  }

  const createBreakoutRoom = async () => {
    if (!activeMeeting || !breakoutName.trim()) return
    try {
      const result = await callMeetWave<{ breakoutRoom: BreakoutRoom }>('create_breakout_room', { meetingId: activeMeeting.id, name: breakoutName })
      setBreakoutRooms((current) => [...current, result.breakoutRoom])
      setBreakoutName('')
      setNotice('Breakout room created. Media-room switching is not enabled yet.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create breakout room.') }
  }

  const assignBreakoutParticipant = async (breakoutRoomId: string) => {
    if (!activeMeeting || !selectedBreakoutParticipant) return
    try {
      await callMeetWave('assign_breakout_participants', {
        meetingId: activeMeeting.id, breakoutRoomId, participantIds: [selectedBreakoutParticipant],
      })
      setNotice('Breakout assignment saved. Participant media remains in the main room until SFU room switching is implemented.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not assign breakout participant.') }
  }

  const createWebinar = async () => {
    if (!activeMeeting) return
    try {
      const result = await callMeetWave<{ webinar: Webinar }>('create_webinar', { meetingId: activeMeeting.id, capacity: 500, registrationRequired: true })
      setWebinarId(result.webinar.id)
      setNotice('Webinar registration created. Registration ID: ' + result.webinar.id)
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create webinar.') }
  }

  const registerWebinar = async () => {
    if (!webinarId.trim()) return
    try {
      await callMeetWave('register_webinar', { webinarId: webinarId.trim() })
      setNotice('Webinar registration confirmed.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not register for webinar.') }
  }

  const assignCohost = async (participantId: string, role: 'co_host' | 'participant') => {
    if (!activeMeeting) return
    try {
      await callMeetWave('assign_cohost', { meetingId: activeMeeting.id, participantId, role })
      setNotice(role === 'co_host' ? 'Co-host permissions granted.' : 'Co-host permissions removed.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update participant role.') }
  }

  const syncParticipants = useCallback((current: Room) => {
    setParticipants([current.localParticipant, ...Array.from(current.remoteParticipants.values())])
  }, [])

  const join = useCallback(async (code: string) => {
    let connectingRoom: Room | null = null
    let joiningMeetingId: string | null = null
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await callMeetWave<{ waiting?: boolean; message?: string; url?: string; token?: string; meeting?: ActiveMeeting & { id: string } }>('join', { meetingCode: code })
      if (result.waiting) {
        setWaitingForAdmission(true)
        setWaitingMeetingCode(code)
        setWaitingMeetingId(result.meeting?.id || '')
        setNotice(result.message || 'Waiting for the host to admit you.')
        return
      }
      if (!result.url || !result.token || !result.meeting) throw new Error('MeetWave returned an incomplete meeting connection.')
      setWaitingForAdmission(false)
      setWaitingMeetingCode('')
      setWaitingMeetingId('')
      joiningMeetingId = result.meeting.id
      const nextRoom = new Room({ adaptiveStream: true, dynacast: true })
      connectingRoom = nextRoom
      nextRoom.on(RoomEvent.ParticipantConnected, () => syncParticipants(nextRoom))
      nextRoom.on(RoomEvent.ParticipantDisconnected, () => syncParticipants(nextRoom))
      nextRoom.on(RoomEvent.TrackSubscribed, () => syncParticipants(nextRoom))
      nextRoom.on(RoomEvent.TrackUnsubscribed, () => syncParticipants(nextRoom))
      nextRoom.on(RoomEvent.LocalTrackPublished, () => syncParticipants(nextRoom))
      nextRoom.on(RoomEvent.LocalTrackUnpublished, () => syncParticipants(nextRoom))
      nextRoom.on(RoomEvent.Disconnected, () => {
        setRoom(null)
        setActiveMeeting(null)
        setParticipants([])
        setMicEnabled(false)
        setCameraEnabled(false)
      })
      await nextRoom.connect(result.url, result.token)
      if (!preferences.startMuted) {
        await nextRoom.localParticipant.setMicrophoneEnabled(true, { echoCancellation: preferences.echoCancellation, noiseSuppression: preferences.noiseSuppression })
        setMicEnabled(true)
      }
      if (!preferences.startCameraOff) {
        await nextRoom.localParticipant.setCameraEnabled(true)
        setCameraEnabled(true)
      }
      setRoom(nextRoom)
      setActiveMeeting(result.meeting)
      syncParticipants(nextRoom)
      setJoinCode('')
      setNotice('Connected to MeetWave. Your microphone and camera are off until you enable them.')
      void refreshMeetings()
    } catch (err) {
      if (connectingRoom) await connectingRoom.disconnect().catch(() => undefined)
      if (joiningMeetingId) await callMeetWave('leave', { meetingId: joiningMeetingId }).catch(() => undefined)
      setError(err instanceof Error ? err.message : 'Could not join this meeting.')
    } finally {
      setBusy(false)
    }
  }, [preferences, refreshMeetings, syncParticipants])

  const savePreferences = async () => {
    setSettingsSaving(true)
    setError('')
    try {
      const result = await callMeetWave<{ preferences: typeof preferences }>('save_settings', { preferences })
      setPreferences((current) => ({ ...current, ...result.preferences }))
      setNotice('MeetWave preferences saved.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save preferences.') }
    finally { setSettingsSaving(false) }
  }

  const createMeeting = async () => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await callMeetWave<{ meeting: Meeting }>('create', {
        title,
        scheduledAt: scheduleAt ? new Date(scheduleAt).toISOString() : null,
        visibility,
        maxParticipants: 100,
      })
      setNotice('Meeting created. Share this meeting code: ' + result.meeting.meeting_code)
      await refreshMeetings()
      if (!scheduleAt) await join(result.meeting.meeting_code)
      setScheduleAt('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the meeting.')
    } finally {
      setBusy(false)
    }
  }

  const searchInvitees = async () => {
    if (!activeMeeting || !inviteQuery.trim()) return
    try {
      const result = await callMeetWave<{ users: Invitee[] }>('search_invitees', {
        meetingId: activeMeeting.id, query: inviteQuery,
      })
      setInvitees(result.users || [])
      if (!result.users?.length) setNotice('No eligible Tikora accounts found for that username.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not search invitees.') }
  }

  const removeParticipant = async (participantId: string) => {
    if (!activeMeeting || !window.confirm('Remove this participant from the meeting?')) return
    try {
      await callMeetWave('remove_participant', { meetingId: activeMeeting.id, participantId })
      setNotice('Participant removed from the meeting.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not remove participant.') }
  }

  const inviteUser = async (invitee: Invitee) => {
    if (!activeMeeting) return
    try {
      await callMeetWave('invite', { meetingId: activeMeeting.id, inviteeId: invitee.id })
      setNotice('Invitation created for @' + invitee.username + '. Share the meeting code with them.')
      setInvitees((current) => current.filter((item) => item.id !== invitee.id))
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not invite this account.') }
  }

  const leaveMeeting = async (endForEveryone: boolean) => {
    if (!room || !activeMeeting) return
    setBusy(true)
    try {
      if (endForEveryone && activeMeeting.role === 'host') {
        await callMeetWave('end', { meetingId: activeMeeting.id })
      } else {
        await callMeetWave('leave', { meetingId: activeMeeting.id })
      }
      await room.disconnect()
      setRoom(null)
      setActiveMeeting(null)
      setParticipants([])
      setMessages([])
      setMicEnabled(false)
      setCameraEnabled(false)
      setScreenShareEnabled(false)
      await refreshMeetings()
      setNotice(endForEveryone ? 'Meeting ended.' : 'You left the meeting.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to leave the meeting cleanly.')
    } finally {
      setBusy(false)
    }
  }

  const toggleMic = async () => {
    if (!room) return
    try {
      await room.localParticipant.setMicrophoneEnabled(!micEnabled, { echoCancellation: preferences.echoCancellation, noiseSuppression: preferences.noiseSuppression })
      setMicEnabled(!micEnabled)
    } catch (err) { setError(err instanceof Error ? err.message : 'Microphone permission failed.') }
  }

  const toggleCamera = async () => {
    if (!room) return
    try {
      await room.localParticipant.setCameraEnabled(!cameraEnabled)
      setCameraEnabled(!cameraEnabled)
      syncParticipants(room)
    } catch (err) { setError(err instanceof Error ? err.message : 'Camera permission failed.') }
  }

  const toggleScreenShare = async () => {
    if (!room || !preferences.screenShareEnabled) return
    try {
      await room.localParticipant.setScreenShareEnabled(!screenShareEnabled)
      setScreenShareEnabled(!screenShareEnabled)
      syncParticipants(room)
    } catch (err) { setError(err instanceof Error ? err.message : 'Screen sharing is unavailable or permission was denied.') }
  }

  const loadMessages = async () => {
    if (!activeMeeting) return
    try {
      const result = await callMeetWave<{ messages: Message[] }>('list_messages', { meetingId: activeMeeting.id })
      setMessages(result.messages || [])
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load meeting chat.') }
  }

  const refreshCollaboration = useCallback(async () => {
    if (!activeMeeting) return
    const [pollResult, whiteboardResult, breakoutResult, questionResult, ownHandRaise] = await Promise.all([
      callMeetWave<{ polls: Poll[]; myVotes: Array<{ poll_id: string; option_index: number }> }>('list_polls', { meetingId: activeMeeting.id }),
      callMeetWave<{ whiteboards: Whiteboard[] }>('list_whiteboards', { meetingId: activeMeeting.id }),
      callMeetWave<{ breakoutRooms: BreakoutRoom[] }>('list_breakout_rooms', { meetingId: activeMeeting.id }),
      callMeetWave<{ questions: Question[] }>('list_questions', { meetingId: activeMeeting.id }),
      callMeetWave<{ raised: boolean }>('get_hand_raise', { meetingId: activeMeeting.id }),
    ])
    setHandRaised(Boolean(ownHandRaise.raised))
    setPolls(pollResult.polls || [])
    setMyVotes(Object.fromEntries((pollResult.myVotes || []).map((vote) => [vote.poll_id, vote.option_index])))
    setWhiteboards(whiteboardResult.whiteboards || [])
    setBreakoutRooms(breakoutResult.breakoutRooms || [])
    setQuestions(questionResult.questions || [])
    if (activeMeeting.role === 'host' || activeMeeting.role === 'co_host') {
      const [handResult, waitingResult, settingResult, lockResult] = await Promise.all([
        callMeetWave<{ handRaises: HandRaise[] }>('list_hand_raises', { meetingId: activeMeeting.id }),
        callMeetWave<{ waiting: WaitingEntry[] }>('list_waiting_room', { meetingId: activeMeeting.id }),
        callMeetWave<{ enabled: boolean }>('get_waiting_room', { meetingId: activeMeeting.id }),
        callMeetWave<{ locked: boolean }>('get_meeting_lock', { meetingId: activeMeeting.id }),
      ])
      setHandRaises(handResult.handRaises || [])
      setWaitingEntries(waitingResult.waiting || [])
      setWaitingRoomEnabled(settingResult.enabled)
      setMeetingLocked(lockResult.locked)
    }
  }, [activeMeeting?.id, activeMeeting?.role])

  const sendMessage = async () => {
    if (!activeMeeting || !messageDraft.trim()) return
    try {
      await callMeetWave('send_message', { meetingId: activeMeeting.id, message: messageDraft })
      setMessageDraft('')
      await loadMessages()
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not send message.') }
  }

  useEffect(() => {
    if (activeMeeting) void loadMessages()
    // Initial history is loaded through the authenticated API; new inserts arrive through Supabase Realtime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMeeting?.id])

  useEffect(() => {
    const client = supabase
    if (!activeMeeting || !client) return
    const token = getTikoraAccessToken()
    if (!token) return
    client.realtime.setAuth(token)
    const channel = client.channel('meetwave-chat:' + activeMeeting.id)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'meetwave_messages',
        filter: 'meeting_id=eq.' + activeMeeting.id,
      }, (payload) => {
        const incoming = payload.new as Message
        setMessages((current) => current.some((item) => item.id === incoming.id)
          ? current : [...current, incoming].slice(-200))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meetwave_polls', filter: 'meeting_id=eq.' + activeMeeting.id }, () => { void refreshCollaboration() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meetwave_poll_responses' }, () => { void refreshCollaboration() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meetwave_whiteboards', filter: 'meeting_id=eq.' + activeMeeting.id }, () => { void refreshCollaboration() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meetwave_breakout_rooms', filter: 'meeting_id=eq.' + activeMeeting.id }, () => { void refreshCollaboration() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meetwave_questions', filter: 'meeting_id=eq.' + activeMeeting.id }, () => { void refreshCollaboration() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meetwave_question_votes' }, () => { void refreshCollaboration() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meetwave_hand_raises', filter: 'meeting_id=eq.' + activeMeeting.id }, () => { void refreshCollaboration() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meetwave_waiting_room', filter: 'meeting_id=eq.' + activeMeeting.id }, () => { void refreshCollaboration() })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'meetwave_reactions', filter: 'meeting_id=eq.' + activeMeeting.id }, (payload) => {
        const incoming = payload.new as ReactionEvent
        setRecentReactions((current) => [...current, incoming].slice(-8))
      })
      .subscribe()
    return () => { void client.removeChannel(channel) }
  }, [activeMeeting?.id, refreshCollaboration])

  useEffect(() => () => { if (room) void room.disconnect() }, [room])

  return (
    <section className="meetwave-shell">
      <header className="meetwave-header">
        <div>
          <p className="meetwave-eyebrow">TIKORA COLLABORATION</p>
          <h1>MeetWave</h1>
          <p>Video meetings, team conversations and shared sessions inside Tikora.</p>
        </div>
        <button className="meetwave-close" onClick={onClose}>Back to Tikora</button>
      </header>

      {error && <div className="meetwave-alert meetwave-error" role="alert">{error}</div>}
      {notice && <div className="meetwave-alert meetwave-notice" role="status">{notice}</div>}

      {!room ? (
        <div className="meetwave-dashboard">
          {waitingForAdmission && <section className="meetwave-panel meetwave-waiting-card" role="status">
            <span className="meetwave-kicker">WAITING ROOM</span>
            <h2>Waiting for the host</h2>
            <p>Your request to join has been sent. You can check again after the host reviews your request.</p>
            <button className="meetwave-primary" disabled={busy} onClick={() => void join(waitingMeetingCode)}>{busy ? 'Checking…' : 'Check admission status'}</button>
            <button className="meetwave-secondary" onClick={() => void (async () => {
              try {
                await callMeetWave('cancel_waiting_room_request', { meetingId: waitingMeetingId })
                setWaitingForAdmission(false)
                setWaitingMeetingCode('')
                setWaitingMeetingId('')
                setNotice('Your pending admission request was cancelled.')
              } catch (err) { setError(err instanceof Error ? err.message : 'Could not cancel your admission request.') }
            })()}>Cancel request</button>
          </section>}
          <section className="meetwave-panel meetwave-create-panel">
            <span className="meetwave-kicker">START OR SCHEDULE</span>
            <h2>Bring everyone together</h2>
            <label>Meeting name
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} />
            </label>
            <label>Meeting access
              <select value={visibility} onChange={(event) => setVisibility(event.target.value as 'unlisted' | 'private')}>
                <option value="unlisted">Anyone with the meeting code</option>
                <option value="private">Private · invited Tikora accounts only</option>
              </select>
            </label>
            <label>Schedule for later (optional)
              <input type="datetime-local" value={scheduleAt} onChange={(event) => setScheduleAt(event.target.value)} />
            </label>
            <button className="meetwave-primary" disabled={busy || !title.trim()} onClick={() => void createMeeting()}>
              {busy ? 'Working…' : scheduleAt ? 'Schedule meeting' : 'Start instant meeting'}
            </button>
            <div className="meetwave-divider"><span>OR JOIN WITH A CODE</span></div>
            <div className="meetwave-join-row">
              <input aria-label="Meeting code" placeholder="Enter meeting code" value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase())} maxLength={16} />
              <button disabled={busy || joinCode.trim().length < 10} onClick={() => void join(joinCode)}>Join</button>
            </div>
          </section>
          <section className="meetwave-panel meetwave-settings-panel">
            <div className="meetwave-section-heading"><div><span className="meetwave-kicker">PREFERENCES</span><h2>MeetWave settings</h2></div></div>
            <div className="meetwave-settings-grid">
              {([
                ['startMuted', 'Start meetings muted'],
                ['startCameraOff', 'Start camera off'],
                ['noiseSuppression', 'Noise suppression preference'],
                ['echoCancellation', 'Echo cancellation preference'],
                ['screenShareEnabled', 'Enable screen sharing'],
              ] as const).map(([key, label]) => <label className="meetwave-setting" key={key}>
                <span>{label}</span><input type="checkbox" checked={preferences[key]} onChange={(event) => setPreferences((current) => ({ ...current, [key]: event.target.checked }))} />
              </label>)}
            </div>
            <button className="meetwave-primary" disabled={settingsSaving} onClick={() => void savePreferences()}>{settingsSaving ? 'Saving…' : 'Save preferences'}</button>
          </section>
          <section className="meetwave-panel">
            <div className="meetwave-section-heading">
              <div><span className="meetwave-kicker">YOUR WORKSPACE</span><h2>Meetings</h2></div>
              <button className="meetwave-refresh" onClick={() => void refreshMeetings()}>Refresh</button>
            </div>
            {meetings.length === 0 ? <p className="meetwave-empty">Your scheduled and recent meetings will appear here.</p> : (
              <div className="meetwave-meeting-list">
                {meetings.map((meeting) => (
                  <article className="meetwave-meeting-row" key={meeting.id}>
                    <div><strong>{meeting.title}</strong><span>{meeting.status} · {meeting.scheduled_at ? new Date(meeting.scheduled_at).toLocaleString() : 'Instant meeting'}</span><code>{meeting.meeting_code}</code></div>
                    {meeting.status !== 'ended' && meeting.status !== 'cancelled' && <button disabled={busy} onClick={() => void join(meeting.meeting_code)}>Join</button>}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="meetwave-live-layout">
          <section className="meetwave-panel meetwave-stage">
            <div className="meetwave-section-heading"><div><span className="meetwave-kicker">LIVE MEETING</span><h2>{activeMeeting?.title}</h2><button className="meetwave-code-copy" onClick={() => { if (activeMeeting?.meetingCode) void navigator.clipboard.writeText(activeMeeting.meetingCode).then(() => setNotice('Meeting code copied.')).catch(() => setError('Could not copy the meeting code.')) }}>Meeting code: {activeMeeting?.meetingCode} · Copy</button></div><span className="meetwave-live-indicator">CONNECTED</span></div>
            <div className="meetwave-video-grid">
              {participants.map((participant) => <div className="meetwave-participant-wrap" key={participant.identity}>
                <ParticipantTile participant={participant} local={participant.identity === room.localParticipant.identity} />
                {(activeMeeting?.role === 'host' || activeMeeting?.role === 'co_host') && participant.identity !== room.localParticipant.identity && <div className="meetwave-participant-actions">
                  {activeMeeting?.role === 'host' && <button onClick={() => void assignCohost(participant.identity, 'co_host')}>Make co-host</button>}
                  <button className="meetwave-remove-participant" onClick={() => void removeParticipant(participant.identity)}>Remove participant</button>
                </div>}
              </div>)}
            </div>
            <div className="meetwave-controls">
              <button className={micEnabled ? 'is-active' : ''} onClick={() => void toggleMic()}>{micEnabled ? 'Mute microphone' : 'Turn on microphone'}</button>
              <button className={cameraEnabled ? 'is-active' : ''} onClick={() => void toggleCamera()}>{cameraEnabled ? 'Turn off camera' : 'Turn on camera'}</button>
              <button className={screenShareEnabled ? 'is-active' : ''} disabled={!preferences.screenShareEnabled} onClick={() => void toggleScreenShare()}>{screenShareEnabled ? 'Stop sharing' : 'Share screen'}</button>
              <button className="meetwave-danger" disabled={busy} onClick={() => void leaveMeeting(activeMeeting?.role === 'host')}>{activeMeeting?.role === 'host' ? 'End meeting' : 'Leave meeting'}</button>
            </div>
          </section>
          <aside className="meetwave-panel meetwave-chat">
            {activeMeeting?.role === 'host' && <section className="meetwave-invite-panel">
              <span className="meetwave-kicker">HOST CONTROLS</span><h2>Invite people</h2>
              <div className="meetwave-chat-compose">
                <input value={inviteQuery} onChange={(event) => setInviteQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void searchInvitees() }} placeholder="Search Tikora username" maxLength={32} />
                <button onClick={() => void searchInvitees()} disabled={inviteQuery.trim().length < 2}>Find</button>
              </div>
              {invitees.map((invitee) => <div className="meetwave-invite-result" key={invitee.id}>
                <span><strong>{invitee.display_name}</strong><small>@{invitee.username}</small></span>
                <button onClick={() => void inviteUser(invitee)}>Invite</button>
              </div>)}
            </section>}
            {(activeMeeting?.role === 'host' || activeMeeting?.role === 'co_host') && <section className="meetwave-invite-panel">
              <span className="meetwave-kicker">ADMISSION</span><h2>Waiting room</h2>
              {activeMeeting?.role === 'host' && <>
                <label className="meetwave-setting"><span>Require host admission for new participants</span><input type="checkbox" checked={waitingRoomEnabled} onChange={(event) => void updateWaitingRoom(event.target.checked)} /></label>
                <label className="meetwave-setting"><span>Lock meeting to new participants</span><input type="checkbox" checked={meetingLocked} onChange={(event) => void updateMeetingLock(event.target.checked)} /></label>
              </>}
              <p>{waitingEntries.length} participant(s) waiting.</p>
              {waitingEntries.map((entry) => <div className="meetwave-invite-result" key={entry.id}>
                <span><strong>{entry.user_id.slice(0, 8)}</strong><small>{new Date(entry.requested_at).toLocaleTimeString()}</small></span>
                <button onClick={() => void moderateWaitingEntry(entry.id, 'admitted')}>Admit</button>
                <button className="meetwave-remove-participant" onClick={() => void moderateWaitingEntry(entry.id, 'denied')}>Deny</button>
              </div>)}
            </section>}
            <span className="meetwave-kicker">MEETING CHAT</span><h2>Conversation</h2>
            <div className="meetwave-chat-history">{messages.map((message) => <article key={message.id}><small>{message.sender_id === room.localParticipant.identity ? 'You' : message.sender_id.slice(0, 8)}</small><p>{message.body}</p></article>)}</div>
            <div className="meetwave-chat-compose"><input value={messageDraft} onChange={(event) => setMessageDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void sendMessage() }} placeholder="Message participants…" maxLength={8000} /><button onClick={() => void sendMessage()} disabled={!messageDraft.trim()}>Send</button></div>

            <section className="meetwave-collaboration-tools">
              <span className="meetwave-kicker">COLLABORATION</span>
              <h2>Polls</h2>
              {(activeMeeting?.role === 'host' || activeMeeting?.role === 'co_host' || activeMeeting?.role === 'presenter') && <div className="meetwave-tool-form">
                <input value={pollQuestion} onChange={(event) => setPollQuestion(event.target.value)} placeholder="Ask a question" maxLength={1000} />
                <textarea value={pollOptionsDraft} onChange={(event) => setPollOptionsDraft(event.target.value)} placeholder="One option per line" rows={3} />
                <button onClick={() => void createPoll()} disabled={!pollQuestion.trim() || pollOptionsDraft.split('\n').filter((value) => value.trim()).length < 2}>Create poll</button>
              </div>}
              {polls.map((poll) => <article className="meetwave-tool-card" key={poll.id}>
                <strong>{poll.question}</strong><small>{poll.status}</small>
                {poll.options.map((option, index) => <button key={index} disabled={poll.status !== 'open'} className={myVotes[poll.id] === index ? 'is-active' : ''} onClick={() => void votePoll(poll.id, index)}>{option}</button>)}
                {(activeMeeting?.role === 'host' || activeMeeting?.role === 'co_host' || activeMeeting?.role === 'presenter') && poll.status === 'open' && <button onClick={() => void closePoll(poll.id)}>Close poll</button>}
              </article>)}

              <div className="meetwave-tool-divider" />
              <h2>Whiteboards</h2>
              {(activeMeeting?.role === 'host' || activeMeeting?.role === 'co_host' || activeMeeting?.role === 'presenter') && <button onClick={() => void createWhiteboard()}>Create whiteboard</button>}
              {whiteboards.map((board) => <WhiteboardCanvas
                key={board.id}
                board={board}
                canEdit={activeMeeting?.role === 'host' || activeMeeting?.role === 'co_host' || activeMeeting?.role === 'presenter'}
                onSave={(document) => saveWhiteboard(board.id, document)}
              />)}

              <div className="meetwave-tool-divider" />
              <h2>Breakout rooms</h2>
              {(activeMeeting?.role === 'host' || activeMeeting?.role === 'co_host') && <div className="meetwave-tool-form">
                <input value={breakoutName} onChange={(event) => setBreakoutName(event.target.value)} placeholder="Breakout room name" maxLength={100} />
                <button onClick={() => void createBreakoutRoom()} disabled={!breakoutName.trim()}>Create room</button>
              </div>}
              {breakoutRooms.map((breakout) => <article className="meetwave-tool-card" key={breakout.id}>
                <strong>{breakout.name}</strong><small>{breakout.status}</small>
                {(activeMeeting?.role === 'host' || activeMeeting?.role === 'co_host') && <>
                  <select value={selectedBreakoutParticipant} onChange={(event) => setSelectedBreakoutParticipant(event.target.value)}>
                    <option value="">Choose participant</option>
                    {participants.filter((person) => person.identity !== room.localParticipant.identity).map((person) => <option key={person.identity} value={person.identity}>{person.name || person.identity}</option>)}
                  </select>
                  <button disabled={!selectedBreakoutParticipant || breakout.status !== 'open'} onClick={() => void assignBreakoutParticipant(breakout.id)}>Assign participant</button>
                </>}
              </article>)}
              <p className="meetwave-tool-note">Breakout assignments are saved, but moving media between rooms is not yet enabled.</p>

              <div className="meetwave-tool-divider" />
              <h2>Webinar</h2>
              {activeMeeting?.role === 'host' && <button onClick={() => void createWebinar()}>Enable webinar registration</button>}
              <input value={webinarId} onChange={(event) => setWebinarId(event.target.value)} placeholder="Webinar ID" />
              <button onClick={() => void registerWebinar()} disabled={!webinarId.trim()}>Register for webinar</button>

              {(activeMeeting?.role === 'host' || activeMeeting?.role === 'co_host') && <>
                <div className="meetwave-tool-divider" />
                <h2>Attendance</h2>
                <p>{attendance.length} attendance records loaded.</p>
              </>}
              <div className="meetwave-tool-divider" />
              <h2>Audience interaction</h2>
              <button className={handRaised ? 'is-active' : ''} onClick={() => void toggleHandRaise()}>{handRaised ? 'Lower hand' : 'Raise hand'}</button>
              {recentReactions.length > 0 && <div className="meetwave-reaction-feed" aria-live="polite">
                {recentReactions.slice(-5).map((item) => <span key={item.id}>{({ thumbs_up: '👍', clap: '👏', heart: '❤️', laugh: '😂', wow: '😮', celebrate: '🎉' } as Record<string, string>)[item.reaction] || '✨'}</span>)}
              </div>}
              <div className="meetwave-reaction-row" aria-label="Meeting reactions">
                <button onClick={() => void sendReaction('thumbs_up')} aria-label="Thumbs up">👍</button>
                <button onClick={() => void sendReaction('clap')} aria-label="Clap">👏</button>
                <button onClick={() => void sendReaction('heart')} aria-label="Heart">❤️</button>
                <button onClick={() => void sendReaction('laugh')} aria-label="Laugh">😂</button>
                <button onClick={() => void sendReaction('wow')} aria-label="Wow">😮</button>
                <button onClick={() => void sendReaction('celebrate')} aria-label="Celebrate">🎉</button>
              </div>
              <div className="meetwave-tool-form">
                <textarea value={questionDraft} onChange={(event) => setQuestionDraft(event.target.value)} maxLength={1500} placeholder="Ask a question…" />
                <button onClick={() => void askQuestion()} disabled={!questionDraft.trim()}>Submit question</button>
              </div>
              <div className="meetwave-question-list">
                {questions.map((question) => <article className="meetwave-tool-card" key={question.id}>
                  <p>{question.body}</p>
                  <small>{question.status} · {question.vote_count} votes</small>
                  <button onClick={() => void voteQuestion(question.id)}>Upvote</button>
                  {(activeMeeting?.role === 'host' || activeMeeting?.role === 'co_host' || activeMeeting?.role === 'presenter') && question.status !== 'answered' && <>
                    <button onClick={() => void moderateQuestion(question.id, 'approved')}>Approve</button>
                    <button onClick={() => void moderateQuestion(question.id, 'answered')}>Mark answered</button>
                    <button onClick={() => void moderateQuestion(question.id, 'dismissed')}>Dismiss</button>
                  </>}
                </article>)}
              </div>
              {(activeMeeting?.role === 'host' || activeMeeting?.role === 'co_host') && <div className="meetwave-hand-raise-list">
                <strong>Raised hands ({handRaises.length})</strong>
                {handRaises.map((item) => <small key={item.user_id}>{item.user_id.slice(0, 8)} · {new Date(item.raised_at).toLocaleTimeString()}</small>)}
              </div>}

            </section>
          </aside>
        </div>
      )}
    </section>
  )
}
