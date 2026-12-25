import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const MEETWAVE_URL = Deno.env.get("SUPABASE_URL")!;
const MEETWAVE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TIKORA_URL = "https://wqakxkumflxptmhwktoz.supabase.co";
const TIKORA_PUBLISHABLE_KEY = "sb_publishable_GFKf1lypvIpL92Ao-CLj2Q_Y_loD2SV";
const LIVEKIT_URL = Deno.env.get("LIVEKIT_URL") ?? "";
const LIVEKIT_API_KEY = Deno.env.get("LIVEKIT_API_KEY") ?? "";
const LIVEKIT_API_SECRET = Deno.env.get("LIVEKIT_API_SECRET") ?? "";
const db = createClient(MEETWAVE_URL, MEETWAVE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const headers = {
  "Access-Control-Allow-Origin": "https://meetwave-web.onrender.com",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, idempotency-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message); this.status = status; this.code = code;
  }
}
function response(status: number, body: unknown, origin?: string | null) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Access-Control-Allow-Origin": origin || "https://meetwave-web.onrender.com", "Vary": "Origin" } });
}
function requireString(value: unknown, name: string, max: number) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new ApiError(400, "INVALID_INPUT", name + " is required and must be at most " + max + " characters");
  }
  return value.trim();
}
function makeCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, b => alphabet[b % alphabet.length]).join("");
}
async function authenticate(req: Request) {
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) throw new ApiError(401, "AUTH_REQUIRED", "A Tikora access token is required");
  const r = await fetch(TIKORA_URL + "/auth/v1/user", {
    headers: { apikey: TIKORA_PUBLISHABLE_KEY, Authorization: "Bearer " + token },
  });
  if (!r.ok) throw new ApiError(401, "AUTH_INVALID", "Tikora access token is invalid or expired");
  const user = await r.json();
  if (typeof user.id !== "string" || !user.id) throw new ApiError(401, "AUTH_INVALID", "Tikora identity could not be verified");
  return { subject: user.id, email: typeof user.email === "string" ? user.email : null };
}
async function dbResult<T>(query: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new ApiError(500, "DATABASE_ERROR", "MeetWave could not complete the database operation");
  if (data === null) throw new ApiError(404, "NOT_FOUND", "The requested MeetWave record was not found");
  return data;
}
async function membership(meetingId: string, subject: string) {
  const { data, error } = await db.from("mw_meeting_access").select("role").eq("meeting_id", meetingId).eq("user_subject", subject).maybeSingle();
  if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to verify meeting membership");
  return data as { role: string } | null;
}
async function meetingRole(meetingId: string, subject: string) {
  const m = await membership(meetingId, subject);
  return m?.role ?? null;
}
async function requireHost(meetingId: string, subject: string) {
  const role = await meetingRole(meetingId, subject);
  if (role !== "host" && role !== "co_host") throw new ApiError(403, "HOST_REQUIRED", "Host or co-host permission is required");
  return role;
}
async function audit(meetingId: string, subject: string, eventType: string, details: Record<string, unknown> = {}) {
  const { error } = await db.from("mw_meeting_audit").insert({ meeting_id: meetingId, actor_subject: subject, event_type: eventType, details });
  if (error) console.error("audit_write_failed", eventType);
}
async function getMeeting(meetingId: string) {
  const { data, error } = await db.from("mw_meetings").select("*").eq("id", meetingId).maybeSingle();
  if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to load meeting");
  if (!data) throw new ApiError(404, "MEETING_NOT_FOUND", "Meeting not found");
  return data;
}
async function livekitAdminRequest(method: string, payload: Record<string, unknown>, roomName: string) {
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) return false;
  const { SignJWT } = await import("npm:jose@5");
  const adminToken = await new SignJWT({ video: { roomAdmin: true, room: roomName } })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(LIVEKIT_API_KEY).setSubject("meetwave-server").setIssuedAt().setExpirationTime("5m")
    .sign(new TextEncoder().encode(LIVEKIT_API_SECRET));
  const apiBase = new URL(LIVEKIT_URL.replace("wss:", "https:").replace("ws:", "http:")).origin;
  const result = await fetch(apiBase + "/twirp/livekit.RoomService/" + method, {
    method: "POST",
    headers: { Authorization: "Bearer " + adminToken, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!result.ok) {
    console.error("livekit_admin_operation_failed", method, result.status);
    throw new ApiError(502, "MEDIA_PROVIDER_ERROR", "LiveKit could not complete the requested host operation");
  }
  return true;
}

async function createMeeting(input: Record<string, unknown>, subject: string, idem: string | null) {
  const title = requireString(input.title, "title", 160);
  const visibility = input.visibility ?? "private";
  if (!["private", "unlisted", "public"].includes(String(visibility))) throw new ApiError(400, "INVALID_VISIBILITY", "Invalid meeting visibility");
  const max = input.maxParticipants ?? 100;
  if (!Number.isInteger(max) || Number(max) < 2 || Number(max) > 1000) throw new ApiError(400, "INVALID_CAPACITY", "maxParticipants must be between 2 and 1000");
  if (!idem || idem.length > 128) throw new ApiError(400, "IDEMPOTENCY_KEY_REQUIRED", "Provide an Idempotency-Key header");
  let scheduledAt: string | null = null;
  if (input.scheduledAt != null) {
    const date = new Date(String(input.scheduledAt));
    if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) throw new ApiError(400, "INVALID_SCHEDULE", "scheduledAt must be a future timestamp");
    scheduledAt = date.toISOString();
  }
  const { data: created, error: createError } = await db.rpc("mw_create_meeting", {
    p_host_subject: subject,
    p_title: title,
    p_meeting_code: makeCode(),
    p_visibility: String(visibility),
    p_status: scheduledAt ? "scheduled" : "active",
    p_scheduled_at: scheduledAt,
    p_max_participants: Number(max),
    p_idempotency_key: idem,
  });
  if (createError || !created) {
    const code = createError?.code === "23505" ? "MEETING_CODE_COLLISION" : "MEETING_CREATE_FAILED";
    throw new ApiError(createError?.code === "23505" ? 409 : 500, code, "Unable to create meeting");
  }
  await audit(created.id, subject, "meeting.created");
  return created;
}
async function joinMeeting(meetingId: string, subject: string) {
  const meeting = await getMeeting(meetingId);
  if (meeting.status === "ended" || meeting.status === "cancelled") throw new ApiError(409, "MEETING_CLOSED", "Meeting is no longer joinable");
  const existingRole = await meetingRole(meetingId, subject);
  let role = existingRole;
  if (!role && meeting.visibility === "private") throw new ApiError(403, "INVITATION_REQUIRED", "An invitation or host admission is required");
  if (!role) role = "participant";
  const { data: settings } = await db.from("mw_meeting_settings").select("*").eq("meeting_id", meetingId).maybeSingle();
  if (settings?.meeting_locked && role !== "host" && role !== "co_host") throw new ApiError(423, "MEETING_LOCKED", "The host has locked this meeting");
  const priorParticipant = await db.from("mw_participants").select("status").eq("meeting_id", meetingId).eq("user_subject", subject).maybeSingle();
  if (priorParticipant.data?.status === "removed") throw new ApiError(403, "REMOVED_FROM_MEETING", "The host removed you from this meeting");
  if (settings?.waiting_room_enabled && !existingRole && role !== "host" && role !== "co_host") {
    await db.from("mw_waiting_room").upsert({ meeting_id: meetingId, user_subject: subject, status: "waiting" }, { onConflict: "meeting_id,user_subject" });
    await db.from("mw_participants").upsert({ meeting_id: meetingId, user_subject: subject, role: "participant", status: "waiting" }, { onConflict: "meeting_id,user_subject" });
    await audit(meetingId, subject, "participant.waiting");
    return { waiting: true, meetingId };
  }
  const { count } = await db.from("mw_participants").select("*", { count: "exact", head: true }).eq("meeting_id", meetingId).eq("status", "joined");
  if ((count ?? 0) >= meeting.max_participants && role !== "host" && role !== "co_host") throw new ApiError(409, "MEETING_FULL", "Meeting participant limit has been reached");
  const { data: joinResult, error: joinError } = await db.rpc("mw_join_meeting", {
    p_meeting_id: meetingId,
    p_user_subject: subject,
  });
  if (joinError || !joinResult) {
    const message = joinError?.message ?? "";
    if (message.includes("MEETING_FULL")) throw new ApiError(409, "MEETING_FULL", "Meeting participant limit has been reached");
    if (message.includes("INVITATION_REQUIRED")) throw new ApiError(403, "INVITATION_REQUIRED", "An invitation or host admission is required");
    if (message.includes("REMOVED_FROM_MEETING")) throw new ApiError(403, "REMOVED_FROM_MEETING", "The host removed you from this meeting");
    throw new ApiError(500, "JOIN_FAILED", "Unable to join meeting");
  }
  role = joinResult.role;
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
    await audit(meetingId, subject, "participant.joined_without_media");
    return { waiting: false, joined: true, meetingId, mediaConfigured: false, mediaError: "MEDIA_NOT_CONFIGURED" };
  }
  const { SignJWT } = await import("npm:jose@5");
  const mediaToken = await new SignJWT({
    name: subject.slice(0, 12),
    video: { roomJoin: true, room: meeting.meeting_code, canPublish: true, canSubscribe: true, canPublishData: true },
  }).setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(LIVEKIT_API_KEY).setSubject(subject).setIssuedAt().setExpirationTime("15m")
    .sign(new TextEncoder().encode(LIVEKIT_API_SECRET));
  await audit(meetingId, subject, "participant.joined");
  return { waiting: false, meetingId, livekitUrl: LIVEKIT_URL, token: mediaToken };
}

async function dispatch(action: string, input: Record<string, unknown>, subject: string, email: string | null, idem: string | null) {
  const meetingId = typeof input.meetingId === "string" ? input.meetingId : "";
  switch (action) {
    case "create_meeting": return { meeting: await createMeeting(input, subject, idem) };
    case "list_meetings": {
      // Expire abandoned rooms and missed scheduled sessions; preserve records for audit/history.
      const now = new Date();
      const nowIso = now.toISOString();
      const staleActiveBefore = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
      const staleScheduledBefore = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
      const [staleActive, staleScheduled] = await Promise.all([
        db.from("mw_meetings").update({ status: "ended", ended_at: nowIso, updated_at: nowIso })
          .eq("status", "active").lt("created_at", staleActiveBefore).select("id"),
        db.from("mw_meetings").update({ status: "cancelled", updated_at: nowIso })
          .eq("status", "scheduled").not("scheduled_at", "is", null).lt("scheduled_at", staleScheduledBefore).select("id"),
      ]);
      if (staleActive.error || staleScheduled.error) throw new ApiError(500, "CLEANUP_FAILED", "Unable to expire stale meetings safely");
      const staleIds = [...(staleActive.data ?? []), ...(staleScheduled.data ?? [])];
      if (staleIds.length) {
        const auditRows = staleIds.map((meeting: any) => ({
          meeting_id: meeting.id, actor_subject: "system:meetwave-cleanup",
          event_type: "meeting.auto_expired",
          details: { reason: "stale_meeting_cleanup", cleanup_at: nowIso },
        }));
        const { error: auditError } = await db.from("mw_meeting_audit").insert(auditRows);
        if (auditError) console.error("stale_meeting_audit_write_failed");
      }
      const own = await db.from("mw_meetings").select("*").eq("host_subject", subject)
        .order("created_at", { ascending: false }).limit(100);
      const memberships = await db.from("mw_meeting_access").select("meeting_id").eq("user_subject", subject);
      if (own.error || memberships.error) throw new ApiError(500, "DATABASE_ERROR", "Unable to list meetings");
      const ids = (memberships.data ?? []).map((x: any) => x.meeting_id).filter((id: string) => !(own.data ?? []).some((m: any) => m.id === id));
      const extra = ids.length ? await db.from("mw_meetings").select("*").in("id", ids)
        .order("created_at", { ascending: false }).limit(100) : { data: [], error: null };
      if (extra.error) throw new ApiError(500, "DATABASE_ERROR", "Unable to list meetings");
      const unique = new Map<string, any>();
      for (const meeting of [...(own.data ?? []), ...(extra.data ?? [])]) unique.set(String(meeting.id), meeting);
      const { data: hiddenRows, error: hiddenError } = await db.from("mw_meeting_list_state")
        .select("meeting_id").eq("user_subject", subject);
      if (hiddenError) throw new ApiError(500, "DATABASE_ERROR", "Unable to load your meeting-list preferences");
      const hiddenIds = new Set((hiddenRows ?? []).map((row: any) => String(row.meeting_id)));
      const showHidden = input.showHidden === true;
      const visible = [...unique.values()]
        .filter(meeting => hiddenIds.has(String(meeting.id)) === showHidden)
        .sort((a,b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0,100)
        .map(meeting => ({ ...meeting, is_hidden:hiddenIds.has(String(meeting.id)) }));
      return { meetings:visible, hiddenCount:hiddenIds.size, cleanup:{ expiredActive:staleActive.data?.length ?? 0, expiredScheduled:staleScheduled.data?.length ?? 0 } };
    }
    case "hide_meetings":
    case "restore_meetings": {
      const supplied = Array.isArray(input.meetingIds) ? input.meetingIds : [];
      const meetingIds = [...new Set(supplied.filter((id): id is string => typeof id === "string"))];
      const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      if (!meetingIds.length || meetingIds.length > 100 || meetingIds.length !== supplied.length || meetingIds.some(id => !isUuid(id))) {
        throw new ApiError(400, "INVALID_MEETING_IDS", "Select between 1 and 100 valid meetings");
      }
      if (action === "hide_meetings") {
        const { data: accessible, error } = await db.from("mw_meeting_access").select("meeting_id")
          .eq("user_subject", subject).in("meeting_id", meetingIds);
        if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to verify meeting-list access");
        const accessibleIds = new Set((accessible ?? []).map((row: any) => String(row.meeting_id)));
        if (meetingIds.some(id => !accessibleIds.has(id))) throw new ApiError(403, "ACCESS_DENIED", "You can only clear meetings from your own list");
        const { error: writeError } = await db.from("mw_meeting_list_state").upsert(
          meetingIds.map(meeting_id => ({ user_subject:subject, meeting_id, hidden_at:new Date().toISOString() })),
          { onConflict:"user_subject,meeting_id" },
        );
        if (writeError) throw new ApiError(500, "DATABASE_ERROR", "Unable to clear the selected meetings");
        return { success:true, hiddenCount:meetingIds.length };
      }
      const { data, error } = await db.from("mw_meeting_list_state").delete()
        .eq("user_subject", subject).in("meeting_id", meetingIds).select("meeting_id");
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to restore the selected meetings");
      return { success:true, restoredCount:data?.length ?? 0 };
    }
    case "hide_all_meetings":
    case "restore_all_meetings": {
      if (action === "hide_all_meetings") {
        let hiddenCount = 0;
        for (let offset = 0; ; offset += 1000) {
          const { data: accessible, error } = await db.from("mw_meeting_access").select("meeting_id")
            .eq("user_subject", subject).order("meeting_id").range(offset, offset + 999);
          if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to load your meeting memberships");
          if (!accessible?.length) break;
          const { error: writeError } = await db.from("mw_meeting_list_state").upsert(
            accessible.map((row: any) => ({ user_subject:subject, meeting_id:String(row.meeting_id), hidden_at:new Date().toISOString() })),
            { onConflict:"user_subject,meeting_id" },
          );
          if (writeError) throw new ApiError(500, "DATABASE_ERROR", "Unable to clear your meeting list");
          hiddenCount += accessible.length;
          if (accessible.length < 1000) break;
        }
        return { success:true, hiddenCount };
      }
      const { data, error } = await db.from("mw_meeting_list_state").delete()
        .eq("user_subject", subject).select("meeting_id");
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to restore your hidden meetings");
      return { success:true, restoredCount:data?.length ?? 0 };
    }
    case "get_meeting": {
      const meeting = await getMeeting(meetingId);
      const role = await meetingRole(meetingId, subject);
      if (!role && meeting.visibility === "private") throw new ApiError(403, "ACCESS_DENIED", "You do not have access to this meeting");
      return { meeting, role };
    }
    case "get_meeting_by_code": {
      const code = requireString(input.meetingCode, "meetingCode", 12).toUpperCase();
      const { data: meeting, error } = await db.from("mw_meetings").select("*").eq("meeting_code", code).maybeSingle();
      if (error || !meeting) throw new ApiError(404, "MEETING_NOT_FOUND", "Meeting code was not found");
      const role = await meetingRole(meeting.id, subject);
      if (!role && meeting.visibility === "private") throw new ApiError(403, "ACCESS_DENIED", "This meeting is private; an invitation is required");
      return { meeting, role };
    }
    case "list_participants": {
      const role = await meetingRole(meetingId, subject);
      if (!role) throw new ApiError(403, "ACCESS_DENIED", "Meeting membership is required");
      const { data, error } = await db.from("mw_participants").select("user_subject,role,status,joined_at").eq("meeting_id", meetingId).order("joined_at", { ascending: true }).limit(1000);
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to load participants");
      return { participants: data };
    }
    case "join_meeting": return await joinMeeting(meetingId, subject);
    case "leave_meeting": {
      const role = await meetingRole(meetingId, subject);
      if (!role) throw new ApiError(403, "ACCESS_DENIED", "Meeting membership is required");
      if (role === "host") throw new ApiError(403, "HOST_REQUIRED", "The host must end the meeting for everyone");
      const { error } = await db.from("mw_participants")
        .update({ status: "left", updated_at: new Date().toISOString() })
        .eq("meeting_id", meetingId).eq("user_subject", subject);
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to record meeting departure");
      await audit(meetingId, subject, "participant.left");
      return { left: true };
    }
    case "end_meeting": {
      const actorRole = await requireHost(meetingId, subject);
      if (actorRole !== "host") throw new ApiError(403, "HOST_REQUIRED", "Only the meeting host can end the meeting for everyone");
      const meeting = await getMeeting(meetingId);
      await livekitAdminRequest("DeleteRoom", { room: meeting.meeting_code }, meeting.meeting_code);
      const { data, error } = await db.from("mw_meetings").update({ status: "ended", ended_at: new Date().toISOString() }).eq("id", meetingId).select("*").single();
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to end meeting");
      await audit(meetingId, subject, "meeting.ended"); return { meeting: data };
    }
    case "update_settings": {
      await requireHost(meetingId, subject);
      const allowed = ["waiting_room_enabled","meeting_locked","mute_on_entry","participant_screen_share","participant_chat","participant_rename","recording_policy","captions_enabled"];
      const patch: Record<string, unknown> = {};
      for (const key of allowed) if (key in input) patch[key] = input[key];
      if (Object.keys(patch).length === 0) throw new ApiError(400, "EMPTY_UPDATE", "No supported settings were provided");
      patch.updated_at = new Date().toISOString();
      const { data, error } = await db.from("mw_meeting_settings").upsert({ meeting_id: meetingId, ...patch }, { onConflict: "meeting_id" }).select("*").single();
      if (error) throw new ApiError(400, "INVALID_SETTINGS", "Unable to update meeting settings");
      await audit(meetingId, subject, "meeting.settings_updated", { keys: Object.keys(patch) }); return { settings: data };
    }
    case "admit_participant":
    case "deny_participant": {
      await requireHost(meetingId, subject);
      const target = requireString(input.userSubject, "userSubject", 255);
      const status = action === "admit_participant" ? "admitted" : "denied";
      const { data: waitingRequest, error } = await db.from("mw_waiting_room").update({ status, reviewed_by: subject, reviewed_at: new Date().toISOString() }).eq("meeting_id", meetingId).eq("user_subject", target).eq("status", "waiting").select("user_subject").maybeSingle();
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to update waiting room");
      if (!waitingRequest) throw new ApiError(404, "WAITING_REQUEST_NOT_FOUND", "No pending waiting-room request exists for that participant");
      if (status === "admitted") {
        await db.from("mw_meeting_access").upsert({ meeting_id: meetingId, user_subject: target, role: "participant" }, { onConflict: "meeting_id,user_subject" });
        await db.from("mw_participants").upsert({ meeting_id: meetingId, user_subject: target, role: "participant", status: "invited" }, { onConflict: "meeting_id,user_subject" });
      }
      await audit(meetingId, subject, "participant." + status, { target }); return { status };
    }
    case "create_invitation": {
      await requireHost(meetingId, subject);
      const inviteeEmail = requireString(input.email, "email", 254).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteeEmail)) throw new ApiError(400, "INVALID_EMAIL", "Enter a valid invitee email address");
      const token = crypto.randomUUID() + crypto.randomUUID();
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
      const tokenHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
      const { data, error } = await db.from("mw_meeting_invitations").insert({ meeting_id: meetingId, invitee_email: inviteeEmail, token_hash: tokenHash, invited_by: subject }).select("id,meeting_id,invitee_email,status,expires_at").single();
      if (error) throw new ApiError(500, "INVITATION_FAILED", "Unable to create invitation");
      await audit(meetingId, subject, "invitation.created", { invitationId: data.id });
      return { invitation: data, inviteToken: token };
    }
    case "accept_invitation": {
      const token = requireString(input.inviteToken, "inviteToken", 128);
      if (!email) throw new ApiError(403, "EMAIL_REQUIRED", "Your Tikora account must have a verified email address to accept this invitation");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
      const tokenHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
      const { data: invite, error } = await db.from("mw_meeting_invitations").select("*").eq("token_hash", tokenHash).eq("status", "pending").gt("expires_at", new Date().toISOString()).maybeSingle();
      if (error || !invite || invite.invitee_email?.toLowerCase() !== email.toLowerCase()) throw new ApiError(403, "INVITATION_INVALID", "This invitation is invalid, expired, or belongs to another email address");
      const accepted = await db.from("mw_meeting_invitations").update({ status: "accepted", invitee_subject: subject }).eq("id", invite.id).eq("status", "pending");
      if (accepted.error) throw new ApiError(500, "INVITATION_FAILED", "Unable to accept invitation");
      const access = await db.from("mw_meeting_access").upsert({ meeting_id: invite.meeting_id, user_subject: subject, role: "participant" }, { onConflict: "meeting_id,user_subject" });
      const participant = await db.from("mw_participants").upsert({ meeting_id: invite.meeting_id, user_subject: subject, role: "participant", status: "invited" }, { onConflict: "meeting_id,user_subject" });
      if (access.error || participant.error) throw new ApiError(500, "INVITATION_FAILED", "Invitation accepted but meeting access could not be provisioned");
      await audit(invite.meeting_id, subject, "invitation.accepted", { invitationId: invite.id });
      return { accepted: true, meetingId: invite.meeting_id };
    }
    case "get_waiting_status": {
      const { data, error } = await db.from("mw_waiting_room").select("status,requested_at,reviewed_at").eq("meeting_id", meetingId).eq("user_subject", subject).maybeSingle();
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to check waiting-room status");
      if (!data) throw new ApiError(404, "WAITING_REQUEST_NOT_FOUND", "No waiting-room request exists");
      return { waitingStatus: data.status };
    }
    case "list_waiting_room": {
      await requireHost(meetingId, subject);
      const { data, error } = await db.from("mw_waiting_room").select("user_subject,status,requested_at").eq("meeting_id", meetingId).eq("status", "waiting").order("requested_at");
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to load waiting room");
      return { waiting: data };
    }
    case "remove_participant": {
      await requireHost(meetingId, subject);
      const target = requireString(input.userSubject, "userSubject", 255);
      if (target === subject) throw new ApiError(400, "INVALID_TARGET", "Use end meeting or leave meeting for your own session");
      const targetRole = await meetingRole(meetingId, target);
      if (!targetRole || targetRole === "host" || (await meetingRole(meetingId, subject)) === "co_host" && targetRole === "co_host") throw new ApiError(403, "INVALID_TARGET", "You cannot remove this meeting role");
      const meeting = await getMeeting(meetingId);
      await livekitAdminRequest("RemoveParticipant", { room: meeting.meeting_code, identity: target }, meeting.meeting_code);
      const { error } = await db.from("mw_participants").update({ status: "removed", updated_at: new Date().toISOString() }).eq("meeting_id", meetingId).eq("user_subject", target);
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to remove participant");
      await db.from("mw_meeting_access").delete().eq("meeting_id", meetingId).eq("user_subject", target);
      await audit(meetingId, subject, "participant.removed", { target });
      return { removed: true };
    }
    case "promote_cohost": {
      const actorRole = await requireHost(meetingId, subject);
      if (actorRole !== "host") throw new ApiError(403, "HOST_REQUIRED", "Only the meeting host can appoint co-hosts");
      const target = requireString(input.userSubject, "userSubject", 255);
      if (target === subject) throw new ApiError(400, "INVALID_TARGET", "You are already the meeting host");
      const { data, error } = await db.from("mw_meeting_access").update({ role: "co_host" }).eq("meeting_id", meetingId).eq("user_subject", target).select("*").maybeSingle();
      if (error || !data) throw new ApiError(404, "PARTICIPANT_NOT_FOUND", "Participant access was not found");
      await db.from("mw_participants").update({ role: "co_host" }).eq("meeting_id", meetingId).eq("user_subject", target);
      await audit(meetingId, subject, "participant.promoted_to_cohost", { target });
      return { promoted: true };
    }
    case "raise_hand": {
      if (!await meetingRole(meetingId, subject)) throw new ApiError(403, "ACCESS_DENIED", "Meeting membership is required");
      const raised = input.raised !== false;
      const { error } = await db.from("mw_hand_raises").upsert({ meeting_id: meetingId, user_subject: subject, raised_at: raised ? new Date().toISOString() : null, is_raised: raised }, { onConflict: "meeting_id,user_subject" });
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to update hand raise");
      return { raised };
    }
    case "list_hands": {
      if (!await meetingRole(meetingId, subject)) throw new ApiError(403, "ACCESS_DENIED", "Meeting membership is required");
      const { data, error } = await db.from("mw_hand_raises").select("user_subject,raised_at").eq("meeting_id", meetingId).eq("is_raised", true).order("raised_at");
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to load raised hands");
      return { hands: data };
    }
    case "list_reactions": {
      if (!await meetingRole(meetingId, subject)) throw new ApiError(403, "ACCESS_DENIED", "Meeting membership is required");
      const { data, error } = await db.from("mw_meeting_reactions").select("id,user_subject,reaction,created_at").eq("meeting_id", meetingId).order("created_at", { ascending: false }).limit(100);
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to load reactions");
      return { reactions: data };
    }
    case "send_reaction": {
      if (!await meetingRole(meetingId, subject)) throw new ApiError(403, "ACCESS_DENIED", "Meeting membership is required");
      const reaction = requireString(input.reaction, "reaction", 32);
      if (!["👍","👏","❤️","😂","😮","🎉","👎"].includes(reaction)) throw new ApiError(400, "INVALID_REACTION", "Unsupported reaction");
      const { data, error } = await db.from("mw_meeting_reactions").insert({ meeting_id: meetingId, user_subject: subject, reaction }).select("*").single();
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to send reaction");
      return { reaction: data };
    }
    case "send_message": {
      const role = await meetingRole(meetingId, subject);
      if (!role) throw new ApiError(403, "ACCESS_DENIED", "Meeting membership is required");
      const message = requireString(input.message, "message", 4000);
      const { data: settings } = await db.from("mw_meeting_settings").select("participant_chat").eq("meeting_id", meetingId).maybeSingle();
      if (settings?.participant_chat === "disabled" || settings?.participant_chat === "host_only" && role !== "host" && role !== "co_host") throw new ApiError(403, "CHAT_RESTRICTED", "The host has restricted meeting chat");
      const { data, error } = await db.from("mw_meeting_messages").insert({ meeting_id: meetingId, sender_subject: subject, message }).select("*").single();
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to send message");
      return { message: data };
    }
    case "list_messages": {
      if (!await meetingRole(meetingId, subject)) throw new ApiError(403, "ACCESS_DENIED", "Meeting membership is required");
      const { data, error } = await db.from("mw_meeting_messages").select("id,sender_subject,message,message_type,created_at,edited_at").eq("meeting_id", meetingId).is("deleted_at", null).order("created_at").limit(500);
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to load messages");
      return { messages: data };
    }
    case "create_poll": {
      await requireHost(meetingId, subject);
      const question = requireString(input.question, "question", 1000);
      if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 20 || input.options.some(x => typeof x !== "string" || !x.trim() || x.length > 200)) throw new ApiError(400, "INVALID_OPTIONS", "Polls require 2 to 20 non-empty options");
      const { data, error } = await db.from("mw_polls").insert({ meeting_id: meetingId, created_by: subject, question, options: input.options, anonymous: !!input.anonymous, multiple_choice: !!input.multipleChoice, status: input.publish ? "open" : "draft" }).select("*").single();
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to create poll");
      await audit(meetingId, subject, "poll.created", { pollId: data.id }); return { poll: data };
    }
    case "vote_poll": {
      const pollId = requireString(input.pollId, "pollId", 64);
      const { data: poll, error: pollError } = await db.from("mw_polls").select("*").eq("id", pollId).eq("meeting_id", meetingId).single();
      if (pollError || !poll || poll.status !== "open" || poll.closes_at && new Date(poll.closes_at).getTime() <= Date.now()) throw new ApiError(404, "POLL_NOT_OPEN", "Poll is not open");
      if (!await meetingRole(meetingId, subject)) throw new ApiError(403, "ACCESS_DENIED", "Meeting membership is required");
      const choices = Array.isArray(input.options) ? input.options : [input.option];
      if (!choices.length || (!poll.multiple_choice && choices.length !== 1) || choices.some((x: any) => !Number.isInteger(x) || x < 0 || x >= poll.options.length)) throw new ApiError(400, "INVALID_VOTE", "Invalid poll option selection");
      const { error } = await db.from("mw_poll_votes").upsert({ poll_id: pollId, voter_subject: subject, selected_options: choices }, { onConflict: "poll_id,voter_subject" });
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to save vote");
      return { recorded: true };
    }
    case "list_polls": {
      if (!await meetingRole(meetingId, subject)) throw new ApiError(403, "ACCESS_DENIED", "Meeting membership is required");
      const { data, error } = await db.from("mw_polls").select("id,question,options,anonymous,multiple_choice,status,created_at,closes_at").eq("meeting_id", meetingId).order("created_at");
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to load polls");
      return { polls: data };
    }
    case "ask_question": {
      if (!await meetingRole(meetingId, subject)) throw new ApiError(403, "ACCESS_DENIED", "Meeting membership is required");
      const question = requireString(input.question, "question", 2000);
      const { data, error } = await db.from("mw_meeting_questions").insert({ meeting_id: meetingId, asker_subject: subject, question, anonymous: !!input.anonymous }).select("*").single();
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to submit question");
      return { question: data };
    }
    case "list_questions": {
      if (!await meetingRole(meetingId, subject)) throw new ApiError(403, "ACCESS_DENIED", "Meeting membership is required");
      const { data, error } = await db.from("mw_meeting_questions").select("id,question,anonymous,status,upvotes,created_at,answered_at").eq("meeting_id", meetingId).order("upvotes", { ascending: false }).order("created_at");
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to load questions");
      return { questions: data };
    }
    case "vote_question": {
      if (!await meetingRole(meetingId, subject)) throw new ApiError(403, "ACCESS_DENIED", "Meeting membership is required");
      const questionId = requireString(input.questionId, "questionId", 64);
      const { data: voted, error } = await db.rpc("mw_vote_question", {
        p_question_id: questionId,
        p_meeting_id: meetingId,
        p_user_subject: subject,
      });
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to record question vote");
      return { recorded: true };
    }
    case "moderate_question": {
      await requireHost(meetingId, subject);
      const questionId = requireString(input.questionId, "questionId", 64);
      const status = input.status;
      if (!["answered","dismissed","open"].includes(String(status))) throw new ApiError(400, "INVALID_STATUS", "Invalid question status");
      const { data, error } = await db.from("mw_meeting_questions").update({ status, answered_by: status === "answered" ? subject : null, answered_at: status === "answered" ? new Date().toISOString() : null }).eq("id", questionId).eq("meeting_id", meetingId).select("*").single();
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to moderate question");
      return { question: data };
    }
    case "create_webinar": {
      await requireHost(meetingId, subject);
      const { data, error } = await db.from("mw_webinars").insert({ meeting_id: meetingId, registration_required: input.registrationRequired !== false, approval_required: !!input.approvalRequired, attendee_limit: Number.isInteger(input.attendeeLimit) ? input.attendeeLimit : null, questions_enabled: input.questionsEnabled !== false, attendee_chat_enabled: !!input.attendeeChatEnabled }).select("*").single();
      if (error) throw new ApiError(409, "WEBINAR_EXISTS_OR_INVALID", "Unable to create webinar settings");
      await audit(meetingId, subject, "webinar.created"); return { webinar: data };
    }
    case "register_webinar": {
      const webinarId = requireString(input.webinarId, "webinarId", 64);
      const { data: webinar, error: werr } = await db.from("mw_webinars").select("*").eq("id", webinarId).maybeSingle();
      if (werr || !webinar) throw new ApiError(404, "WEBINAR_NOT_FOUND", "Webinar not found");
      if (webinar.attendee_limit) {
        const { count } = await db.from("mw_webinar_registrations").select("*", { count: "exact", head: true }).eq("webinar_id", webinarId).in("status", ["pending","approved"]);
        if ((count ?? 0) >= webinar.attendee_limit) throw new ApiError(409, "WEBINAR_FULL", "Webinar registration limit has been reached");
      }
      const displayName = requireString(input.displayName, "displayName", 120);
      const { data, error } = await db.from("mw_webinar_registrations").insert({ webinar_id: webinarId, user_subject: subject, display_name: displayName, status: webinar.approval_required ? "pending" : "approved" }).select("*").single();
      if (error) throw new ApiError(409, "REGISTRATION_FAILED", "Registration could not be completed");
      return { registration: data };
    }
    case "create_breakout_room": {
      await requireHost(meetingId, subject);
      const name = requireString(input.name, "name", 120);
      const { data, error } = await db.from("mw_breakout_rooms").insert({ meeting_id: meetingId, name }).select("*").single();
      if (error) throw new ApiError(409, "BREAKOUT_ROOM_CONFLICT", "Unable to create breakout room");
      await audit(meetingId, subject, "breakout.created", { roomId: data.id }); return { room: data };
    }
    case "assign_breakout_room": {
      await requireHost(meetingId, subject);
      const roomId = requireString(input.roomId, "roomId", 64);
      const target = requireString(input.userSubject, "userSubject", 255);
      const room = await db.from("mw_breakout_rooms").select("id").eq("id", roomId).eq("meeting_id", meetingId).maybeSingle();
      if (!room.data) throw new ApiError(404, "BREAKOUT_NOT_FOUND", "Breakout room not found");
      const participant = await db.from("mw_meeting_access").select("user_subject").eq("meeting_id", meetingId).eq("user_subject", target).maybeSingle();
      if (!participant.data) throw new ApiError(404, "PARTICIPANT_NOT_FOUND", "Only meeting participants can be assigned to breakout rooms");
      const { error } = await db.from("mw_breakout_assignments").upsert({ room_id: roomId, user_subject: target, assigned_by: subject }, { onConflict: "room_id,user_subject" });
      if (error) throw new ApiError(500, "DATABASE_ERROR", "Unable to assign participant");
      return { assigned: true };
    }
    default: throw new ApiError(400, "UNKNOWN_ACTION", "Unsupported MeetWave action");
  }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const allowedOrigins = new Set(["https://meetwave-web.onrender.com", "http://localhost:5173", "http://localhost:3000"]);
  if (origin && !allowedOrigins.has(origin)) return response(403, { error: { code: "ORIGIN_DENIED", message: "Origin is not allowed" } }, "https://meetwave-web.onrender.com");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...headers, "Access-Control-Allow-Origin": origin || "https://meetwave-web.onrender.com", "Vary": "Origin" } });
  if (req.method !== "POST") return response(405, { error: { code: "METHOD_NOT_ALLOWED", message: "Use POST" } }, origin);
  try {
    const { subject, email } = await authenticate(req);
    const input = await req.json();
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new ApiError(400, "INVALID_BODY", "JSON object required");
    const action = requireString(input.action, "action", 80);
    const requestId = crypto.randomUUID();
    const result = await dispatch(action, input, subject, email, req.headers.get("idempotency-key"));
    return response(200, { ...result, requestId }, origin);
  } catch (error) {
    const e = error instanceof ApiError ? error : new ApiError(500, "INTERNAL_ERROR", "MeetWave could not complete the request");
    if (e.status >= 500) console.error("meetwave_api_error", e.code);
    return response(e.status, { error: { code: e.code, message: e.message }, requestId: crypto.randomUUID() }, origin);
  }
});
