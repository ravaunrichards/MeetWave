import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const TIKORA_URL = "https://wqakxkumflxptmhwktoz.supabase.co";
const TIKORA_KEY = "sb_publishable_GFKf1lypvIpL92Ao-CLj2Q_Y_loD2SV";
const MEETWAVE_EDGE_API_URL = TIKORA_URL + "/functions/v1/meetwave-api";
const auth = createClient(TIKORA_URL, TIKORA_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
const parentOrigin = new URLSearchParams(location.search).get("parentOrigin");
const embeddedInTikora = window.parent !== window && !!parentOrigin;
const API_URL = MEETWAVE_EDGE_API_URL;
let parentToken = null;
let session = null, currentMeeting = null, currentRole = null, room = null, micEnabled = false, cameraEnabled = false, handRaised = false, refreshTimer = null;
let meetingRows = [], selectedMeetingIds = new Set(), showingHiddenMeetings = false, meetingSearch = "", meetingStatus = "all", meetingSort = "newest";
function requestParentToken() {
  if (!embeddedInTikora) return Promise.resolve(null);
  return new Promise(resolve => {
    const requestId = crypto.randomUUID();
    let timer;
    const finish = token => { clearTimeout(timer); window.removeEventListener("message", onMessage); resolve(token); };
    const onMessage = event => {
      if (event.source !== window.parent || event.origin !== parentOrigin || event.data?.type !== "MEETWAVE_AUTH_RESPONSE" || event.data?.requestId !== requestId) return;
      finish(typeof event.data.token === "string" ? event.data.token : null);
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: "MEETWAVE_AUTH_REQUEST", requestId }, parentOrigin);
    timer = setTimeout(() => finish(null), 5000);
  });
}
const $ = id => document.getElementById(id);
const show = (id, yes=true) => $(id).classList.toggle("hidden", !yes);
const toast = message => { $("toast").textContent = message; show("toast"); clearTimeout(toast.timer); toast.timer=setTimeout(()=>show("toast",false),3500); };
async function api(action, payload={}, idem=null) {
  const sharedToken = embeddedInTikora ? await requestParentToken() : null;
  const { data } = await auth.auth.getSession(); const token = sharedToken || data.session?.access_token;
  if (!token) throw new Error("Your Tikora session expired. Please sign in again.");
  const headers = { "Content-Type":"application/json", "apikey":TIKORA_KEY, "Authorization":"Bearer "+token };
  if (idem) headers["Idempotency-Key"] = idem;
  const r = await fetch(API_URL, { method:"POST", headers, body:JSON.stringify({action,...payload}) });
  const body = await r.json().catch(()=>({error:{message:"Invalid API response"}}));
  if (!r.ok) throw new Error(body.error?.message || "MeetWave request failed");
  return body;
}
function setAuthView(isSignedIn) { show("authView",!isSignedIn); show("appView",isSignedIn); }
async function loadProfile() {
  const {data}=parentToken ? await auth.auth.getUser(parentToken) : await auth.auth.getUser(); const user=data.user;
  $("profileName").textContent=user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Tikora user";
  $("profileEmail").textContent=user?.email || "";
  $("profileAvatar").textContent=($("profileName").textContent[0]||"M").toUpperCase();
}
async function signIn(e) {
  e.preventDefault(); $("authError").textContent="";
  const {error}=await auth.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});
  if(error){$("authError").textContent=error.message;return;}
  await boot();
}
async function processDeepLink(){const query=new URLSearchParams(location.search);const inviteToken=query.get("invite");const queryMeeting=query.get("meeting");if(inviteToken){try{const accepted=await api("accept_invitation",{inviteToken});history.replaceState({}, "", location.pathname+"?meeting="+accepted.meetingId);await openMeeting(accepted.meetingId);}catch(e){toast(e.message);}}else if(queryMeeting){await openMeeting(queryMeeting);}}
async function boot() {
  if (embeddedInTikora) {
    // Embedded MeetWave must use the already-authenticated TIKORA parent session.
    // Never fall back to a second, independent sign-in screen inside TIKORA.
    parentToken = await requestParentToken();
    if (!parentToken) {
      setAuthView(false);
      $("loginForm").hidden = true;
      $("authError").textContent = "Your TIKORA session could not be shared with MeetWave. Return to TIKORA, sign in there, and reopen MeetWave.";
      return;
    }
    const { data, error } = await auth.auth.getUser(parentToken);
    if (error || !data.user) {
      parentToken = null;
      setAuthView(false);
      $("loginForm").hidden = true;
      $("authError").textContent = "Your TIKORA session could not be verified. Return to TIKORA, refresh your session, and reopen MeetWave.";
      return;
    }
    session = { user: data.user };
    setAuthView(true);
    await loadProfile();
    await loadMeetings();
    await processDeepLink();
    return;
  }

  // Direct standalone visits retain the normal TIKORA sign-in flow.
  const {data}=await auth.auth.getSession();
  session=data.session;
  setAuthView(!!session);
  if(session){await loadProfile();await loadMeetings();await processDeepLink();}
}
function switchView(name) {
  for(const v of ["home","meetings","calendar","room"]) show(v+"View",v===name);
  $("pageTitle").textContent=({home:"Overview",meetings:"Meetings",calendar:"Schedule",room:"Meeting room"})[name];
  document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===name));
}
function escapeHtml(value){return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function filteredMeetings(){
  const q=meetingSearch.trim().toLowerCase();
  return [...meetingRows]
    .filter(m=>meetingStatus==="all"||m.status===meetingStatus)
    .filter(m=>!q||[m.title,m.meeting_code,m.id,m.status].some(value=>String(value||"").toLowerCase().includes(q)))
    .sort((a,b)=>{const av=new Date(a.scheduled_at||a.created_at).getTime();const bv=new Date(b.scheduled_at||b.created_at).getTime();return meetingSort==="newest"?bv-av:av-bv;});
}
function renderMeetings(){
  const rows=filteredMeetings();
  const card=(m,manage=false)=>`<article class="meeting-card">
    <div class="card-top">${manage?`<label class="meeting-select"><input type="checkbox" data-select-meeting="${escapeHtml(m.id)}" ${selectedMeetingIds.has(m.id)?"checked":""} aria-label="Select ${escapeHtml(m.title)}"></label>`:""}
      <div class="meeting-icon">▣</div><span class="meeting-status">${escapeHtml(m.status)}</span></div>
    <h3>${escapeHtml(m.title)}</h3><p>Code: <b>${escapeHtml(m.meeting_code)}</b></p>
    <p>${m.scheduled_at?"Scheduled "+new Date(m.scheduled_at).toLocaleString():"Created "+new Date(m.created_at).toLocaleString()}</p>
    <div class="card-actions">${showingHiddenMeetings&&manage?`<button class="btn primary" data-restore="${escapeHtml(m.id)}">Restore</button>`:`<button class="btn primary" data-join="${escapeHtml(m.id)}">Open meeting</button><button class="btn outline" data-copy="${escapeHtml(m.id)}">Invite</button>${manage?`<button class="btn outline" data-hide="${escapeHtml(m.id)}">Remove</button>`:""}`}</div>
  </article>`;
  const empty=showingHiddenMeetings?"No hidden meetings. Your list is clear.":"No meetings match your search or filters.";
  $("meetingCards").innerHTML=rows.slice(0,6).map(m=>card(m,false)).join("")||"<div class='empty'>"+empty+"</div>";
  $("allMeetingCards").innerHTML=rows.map(m=>card(m,true)).join("")||"<div class='empty'>"+empty+"</div>";
  $("meetingListCount").textContent=rows.length+" shown · "+meetingRows.length+" in this view";
  $("selectedMeetingCount").textContent=selectedMeetingIds.size+" selected";
  $("clearSelectedMeetings").disabled=selectedMeetingIds.size===0;
  $("restoreSelectedMeetings").disabled=selectedMeetingIds.size===0;
  $("meetingListTitle").textContent=showingHiddenMeetings?"Hidden meetings":"Your meetings";
  $("showHiddenMeetings").textContent=showingHiddenMeetings?"Back to meetings":"Hidden meetings";
  $("clearSelectedMeetings").classList.toggle("hidden",showingHiddenMeetings);
  $("clearAllMeetings").classList.toggle("hidden",showingHiddenMeetings);
  $("restoreSelectedMeetings").classList.toggle("hidden",!showingHiddenMeetings);
  $("restoreAllMeetings").classList.toggle("hidden",!showingHiddenMeetings);
  $("selectAllMeetings").checked=rows.length>0&&rows.every(m=>selectedMeetingIds.has(m.id));
}
async function loadMeetings(showHidden=showingHiddenMeetings){
  try{
    const r=await api("list_meetings",{showHidden});
    meetingRows=r.meetings||[];selectedMeetingIds.clear();renderMeetings();
  }catch(e){$("meetingCards").innerHTML="<div class='empty'>"+escapeHtml(e.message)+"</div>";$("allMeetingCards").innerHTML=$("meetingCards").innerHTML;}
}
async function hideMeetings(ids){
  const meetingIds=[...new Set(ids)].filter(Boolean);if(!meetingIds.length)return;
  if(!confirm("Remove "+meetingIds.length+" meeting(s) from your personal list? This will not delete or cancel shared meetings."))return;
  try{await api("hide_meetings",{meetingIds});toast("Meetings cleared from your list. You can restore them from Hidden meetings.");await loadMeetings(false);}
  catch(e){toast(e.message);}
}
async function clearEntireMeetingList(){
  if(!meetingRows.length)return;
  if(!confirm("Clear your entire personal meeting list? Shared meetings will not be deleted or cancelled, and you can restore them later."))return;
  try{const r=await api("hide_all_meetings");toast((r.hiddenCount||0)+" meeting(s) cleared from your list.");showingHiddenMeetings=false;await loadMeetings(false);}
  catch(e){toast(e.message);}
}
async function restoreMeetings(ids){
  const meetingIds=[...new Set(ids)].filter(Boolean);if(!meetingIds.length)return;
  try{const r=await api("restore_meetings",{meetingIds});toast((r.restoredCount||0)+" meeting(s) restored.");await loadMeetings(true);}
  catch(e){toast(e.message);}
}
async function restoreEntireMeetingList(){
  if(!meetingRows.length)return;
  try{const r=await api("restore_all_meetings");toast((r.restoredCount||0)+" hidden meeting(s) restored.");await loadMeetings(true);}
  catch(e){toast(e.message);}
}
async function createMeeting(title,visibility,max,schedule=null) {
  const id=crypto.randomUUID();
  const r=await api("create_meeting",{title,visibility,maxParticipants:Number(max),scheduledAt:schedule},id);
  await loadMeetings(); return r.meeting;
}
async function openMeeting(id) {
  try {
    const r=await api("get_meeting",{meetingId:id}); currentMeeting=r.meeting; currentRole=r.role;
    $("roomTitle").textContent=currentMeeting.title; $("roomCode").textContent=currentMeeting.meeting_code;
    $("localDisplayName").textContent=$("profileName").textContent; $("localAvatar").textContent=$("profileAvatar").textContent;
    switchView("room"); show("mediaNotice",false);
    const joined=await api("join_meeting",{meetingId:id});
    if(joined.waiting){$("mediaNotice").textContent="You are in the waiting room. The host must admit you.";show("mediaNotice");if(refreshTimer)clearInterval(refreshTimer);refreshTimer=setInterval(async()=>{try{const state=await api("get_waiting_status",{meetingId:id});if(state.waitingStatus==="admitted"){clearInterval(refreshTimer);refreshTimer=null;toast("The host admitted you.");await openMeeting(id);}else if(state.waitingStatus==="denied"){clearInterval(refreshTimer);refreshTimer=null;$("mediaNotice").textContent="The host did not admit this request.";}}catch(e){if(e.message.includes("No waiting-room request")){clearInterval(refreshTimer);refreshTimer=null;}}},4000);return;}
    if(!joined.mediaConfigured){$("mediaNotice").textContent="LiveKit media is not configured yet. Chat, participant management, polls and Q&A are available; audio/video and screen sharing are not yet active.";show("mediaNotice");}
    else await connectLiveKit(joined);
    await refreshRoom();
    if(refreshTimer)clearInterval(refreshTimer);
    refreshTimer=setInterval(refreshRoom,4000);
  } catch(e){toast(e.message);if(e.message.includes("session")){await auth.auth.signOut();boot();}}
}
function updateMediaControls() {
  $("micBtn").classList.toggle("off",!micEnabled);
  $("micBtn").querySelector("small").textContent=micEnabled?"Mute":"Start mic";
  $("camBtn").classList.toggle("off",!cameraEnabled);
  $("camBtn").querySelector("small").textContent=cameraEnabled?"Stop video":"Start camera";
}
function mediaErrorMessage(error, device) {
  const name=error?.name||"";
  if(name==="NotAllowedError"||name==="PermissionDeniedError") return device+" access was blocked. Select the lock/site-controls icon beside the address bar, allow "+device.toLowerCase()+" access, then try again.";
  if(name==="NotFoundError"||name==="DevicesNotFoundError") return "No "+device.toLowerCase()+" was found. Connect or enable a device and try again.";
  if(name==="NotReadableError"||name==="TrackStartError") return device+" is busy or unavailable. Close other apps using it and try again.";
  if(name==="SecurityError") return "Device access requires a secure HTTPS page. Open MeetWave using its secure website address.";
  return error?.message||device+" could not be enabled.";
}
function updateMediaStatus(message) { $("mediaPermissionStatus").textContent=message; }
function renderLocalMedia() {
  if(!room)return;
  for(const pub of room.localParticipant.videoTrackPublications.values()){
    if(pub.track){const el=pub.track.attach();el.className="local-track";el.autoplay=true;el.playsInline=true;$("videoGrid").appendChild(el);}
  }
}
async function enableAllMedia() {
  if(!room)return toast("The media connection is not ready yet.");
  try {
    await room.localParticipant.enableCameraAndMicrophone();
    micEnabled=true;cameraEnabled=true;updateMediaControls();renderLocalMedia();
    updateMediaStatus("Microphone and camera are enabled. Use the controls below to mute or stop video.");
    toast("Microphone and camera enabled.");
  } catch(e) {
    updateMediaStatus(mediaErrorMessage(e,"Camera or microphone"));
    $("mediaPermissionHelp").textContent="If access was denied, change the site permissions in your browser settings and press Enable again.";
    toast(mediaErrorMessage(e,"Camera or microphone"));
  }
}
async function enableSingleMedia(device) {
  if(!room)return toast("The media connection is not ready yet.");
  const isMic=device==="microphone";
  try {
    if(isMic){await room.localParticipant.setMicrophoneEnabled(true);micEnabled=true;}
    else {await room.localParticipant.setCameraEnabled(true);cameraEnabled=true;renderLocalMedia();}
    updateMediaControls();
    updateMediaStatus((isMic?"Microphone":"Camera")+" enabled. You can change it at any time using the meeting controls.");
  } catch(e) {
    const message=mediaErrorMessage(e,isMic?"Microphone":"Camera");
    updateMediaStatus(message);$("mediaPermissionHelp").textContent="Allow access in your browser's site settings, then try again.";toast(message);
  }
}
async function connectLiveKit(joined) {
  try {
    const {Room,RoomEvent}=await import("https://cdn.jsdelivr.net/npm/livekit-client/dist/livekit-client.esm.mjs");
    room=new Room({adaptiveStream:true,dynacast:true});
    room.on(RoomEvent.TrackSubscribed,(track,publication,participant)=>{const el=track.attach();el.className="remote-track";el.autoplay=true;el.playsInline=true;$("videoGrid").appendChild(el);});
    room.on(RoomEvent.TrackUnsubscribed,track=>track.detach().forEach(el=>el.remove()));
    room.on(RoomEvent.Disconnected,()=>{micEnabled=false;cameraEnabled=false;updateMediaControls();});
    await room.connect(joined.livekitUrl,joined.token);
    $("videoGrid").innerHTML="<div class='video-placeholder'><div class='avatar big'>"+escapeHtml(($("profileName").textContent||"Y")[0])+"</div><b>"+escapeHtml($("profileName").textContent||"You")+"</b><span>Turn on your camera to share video</span></div>";
    show("mediaPermissionPanel");
    updateMediaControls();
    updateMediaStatus("Connected to the meeting. Choose which devices to allow; your browser will request permission.");
  } catch(e){$("mediaNotice").textContent="Media connection failed: "+e.message;show("mediaNotice");}
}
async function refreshRoom() {
  if(!currentMeeting)return;
  try{
    const [people,messages,polls,questions,hands,waiting,reactions]=await Promise.all([
      api("list_participants",{meetingId:currentMeeting.id}),api("list_messages",{meetingId:currentMeeting.id}),
      api("list_polls",{meetingId:currentMeeting.id}),api("list_questions",{meetingId:currentMeeting.id}),
      api("list_hands",{meetingId:currentMeeting.id}).catch(()=>({hands:[]})),
      (currentRole==="host"||currentRole==="co_host")?api("list_waiting_room",{meetingId:currentMeeting.id}).catch(()=>({waiting:[]})):Promise.resolve({waiting:[]}),
      api("list_reactions",{meetingId:currentMeeting.id}).catch(()=>({reactions:[]}))
    ]);
    $("peopleCount").textContent=people.participants.length;
    $("peopleList").innerHTML=people.participants.map(p=>{const self=p.user_subject===session.user.id;const raised=(hands.hands||[]).some(x=>x.user_subject===p.user_subject);const controls=(currentRole==="host"||currentRole==="co_host")&&!self&&p.status!=="removed"?`<button class="text-btn" data-promote="${p.user_subject}">Co-host</button><button class="text-btn" data-remove="${p.user_subject}">Remove</button>`:"";return `<div class="person-row"><div><b>${raised?"✋ ":""}${escapeHtml(self?"You":p.user_subject.slice(0,12))}</b><small>${escapeHtml(p.role)} · ${escapeHtml(p.status)}</small></div><span>${controls}</span></div>`;}).join("") + (waiting.waiting||[]).map(p=>`<div class="person-row waiting-row"><div><b>${escapeHtml(p.user_subject.slice(0,12))}</b><small>Waiting for admission</small></div><span><button class="text-btn" data-admit="${p.user_subject}">Admit</button><button class="text-btn" data-deny="${p.user_subject}">Deny</button></span></div>`).join("");
    $("messages").innerHTML=messages.messages.length?messages.messages.map(m=>`<div class="chat-message"><b>${escapeHtml(m.sender_subject===session.user.id?"You":m.sender_subject.slice(0,12))}</b>${escapeHtml(m.message)}</div>`).join(""):"<p class='empty'>No messages yet.</p>";
    $("messages").scrollTop=$("messages").scrollHeight;
    $("pollList").innerHTML=polls.polls.map(p=>`<div class="poll-card"><b>${escapeHtml(p.question)}</b>${p.options.map((o,i)=>`<button class="poll-option" data-vote="${p.id}" data-option="${i}">${escapeHtml(o)}</button>`).join("")}<small>${escapeHtml(p.status)}</small></div>`).join("")||"<p class='empty'>No polls yet.</p>";
    $("reactionFeed").innerHTML=(reactions.reactions||[]).slice(0,8).map(r=>`<span title="${escapeHtml(r.user_subject.slice(0,12))}">${escapeHtml(r.reaction)}</span>`).join("");
    $("questionList").innerHTML=questions.questions.map(q=>`<div class="question-row"><b>${escapeHtml(q.anonymous?"Anonymous":q.asker_subject===session.user.id?"You":q.asker_subject.slice(0,12))}</b><p>${escapeHtml(q.question)}</p><button class="text-btn" data-upvote="${q.id}">▲ ${q.upvotes}</button></div>`).join("")||"<p class='empty'>No questions yet.</p>";
  }catch(e){console.warn(e);}
}
function openCreate(){ $("createError").textContent=""; $("createDialog").showModal();}
async function submitCreate(e){e.preventDefault();try{const m=await createMeeting($("createTitle").value,$("createVisibility").value,$("createLimit").value);$("createDialog").close();await openMeeting(m.id);}catch(e){$("createError").textContent=e.message;}}
async function scheduleSubmit(e){e.preventDefault();$("scheduleError").textContent="";try{const m=await createMeeting($("scheduleTitle").value,$("scheduleVisibility").value,$("scheduleLimit").value,new Date($("scheduleAt").value).toISOString());toast("Meeting scheduled.");switchView("meetings");}catch(e){$("scheduleError").textContent=e.message;}}
async function joinByCode(e){e.preventDefault();$("joinError").textContent="";try{const r=await api("get_meeting_by_code",{meetingCode:$("joinCode").value.trim().toUpperCase()});$("joinDialog").close();await openMeeting(r.meeting.id);}catch(e){$("joinError").textContent=e.message;}}
async function sendChat(e){e.preventDefault();const message=$("chatInput").value.trim();if(!message)return;try{await api("send_message",{meetingId:currentMeeting.id,message});$("chatInput").value="";await refreshRoom();}catch(e){toast(e.message);}}
async function sendQuestion(e){e.preventDefault();const question=$("questionInput").value.trim();if(!question)return;try{await api("ask_question",{meetingId:currentMeeting.id,question});$("questionInput").value="";await refreshRoom();}catch(e){toast(e.message);}}
async function signOut(){if(room){room.disconnect();room=null;}if(refreshTimer)clearInterval(refreshTimer);await auth.auth.signOut();session=null;setAuthView(false);}
$("loginForm").addEventListener("submit",signIn);$("signOut").addEventListener("click",signOut);
document.querySelectorAll(".nav-item").forEach(b=>b.addEventListener("click",()=>switchView(b.dataset.view)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>switchView(b.dataset.go)));
$("newMeeting").addEventListener("click",openCreate);$("startInstant").addEventListener("click",openCreate);$("scheduleFromHero").addEventListener("click",()=>switchView("calendar"));
document.querySelectorAll("[data-create]").forEach(b=>b.addEventListener("click",openCreate));
$("closeDialog").addEventListener("click",()=>$("createDialog").close());$("createForm").addEventListener("submit",submitCreate);
$("quickJoin").addEventListener("click",()=>$("joinDialog").showModal());$("closeJoin").addEventListener("click",()=>$("joinDialog").close());$("joinCodeForm").addEventListener("submit",joinByCode);
$("scheduleForm").addEventListener("submit",scheduleSubmit);$("chatForm").addEventListener("submit",sendChat);$("questionForm").addEventListener("submit",sendQuestion);
$("meetingSearch").addEventListener("input",e=>{meetingSearch=e.target.value;renderMeetings();});
$("meetingStatusFilter").addEventListener("change",e=>{meetingStatus=e.target.value;renderMeetings();});
$("meetingSort").addEventListener("change",e=>{meetingSort=e.target.value;renderMeetings();});
$("clearMeetingFilters").addEventListener("click",()=>{meetingSearch="";meetingStatus="all";meetingSort="newest";$("meetingSearch").value="";$("meetingStatusFilter").value="all";$("meetingSort").value="newest";renderMeetings();});
$("refreshMeetings").addEventListener("click",()=>void loadMeetings(showingHiddenMeetings));
$("selectAllMeetings").addEventListener("change",e=>{if(e.target.checked)filteredMeetings().forEach(m=>selectedMeetingIds.add(m.id));else filteredMeetings().forEach(m=>selectedMeetingIds.delete(m.id));renderMeetings();});
$("clearSelectedMeetings").addEventListener("click",()=>void hideMeetings([...selectedMeetingIds]));
$("clearAllMeetings").addEventListener("click",()=>void clearEntireMeetingList());
$("restoreSelectedMeetings").addEventListener("click",()=>void restoreMeetings([...selectedMeetingIds]));
$("restoreAllMeetings").addEventListener("click",()=>void restoreEntireMeetingList());
$("showHiddenMeetings").addEventListener("click",()=>{showingHiddenMeetings=!showingHiddenMeetings;meetingSearch="";meetingStatus="all";$("meetingSearch").value="";$("meetingStatusFilter").value="all";void loadMeetings(showingHiddenMeetings);});
document.addEventListener("click",async e=>{
 const join=e.target.closest("[data-join]");if(join)await openMeeting(join.dataset.join);
 const copy=e.target.closest("[data-copy]");if(copy){try{await navigator.clipboard.writeText(location.origin+location.pathname+"?meeting="+copy.dataset.copy);toast("Meeting link copied.");}catch{toast("Copy unavailable.");}}
 const hide=e.target.closest("[data-hide]");if(hide){await hideMeetings([hide.dataset.hide]);}
 const restore=e.target.closest("[data-restore]");if(restore){await restoreMeetings([restore.dataset.restore]);}
 const selected=e.target.closest("[data-select-meeting]");if(selected){if(selected.checked)selectedMeetingIds.add(selected.dataset.selectMeeting);else selectedMeetingIds.delete(selected.dataset.selectMeeting);renderMeetings();}
 const vote=e.target.closest("[data-vote]");if(vote){try{await api("vote_poll",{meetingId:currentMeeting.id,pollId:vote.dataset.vote,option:Number(vote.dataset.option)});toast("Vote recorded.");}catch(err){toast(err.message);}}
 const up=e.target.closest("[data-upvote]");if(up){try{await api("vote_question",{meetingId:currentMeeting.id,questionId:up.dataset.upvote});await refreshRoom();}catch(err){toast(err.message);}}
 const promote=e.target.closest("[data-promote]");if(promote){try{await api("promote_cohost",{meetingId:currentMeeting.id,userSubject:promote.dataset.promote});toast("Co-host role assigned.");await refreshRoom();}catch(err){toast(err.message);}}
 const remove=e.target.closest("[data-remove]");if(remove){if(!confirm("Remove this participant from the meeting?"))return;try{await api("remove_participant",{meetingId:currentMeeting.id,userSubject:remove.dataset.remove});toast("Participant removed.");await refreshRoom();}catch(err){toast(err.message);}}
 const admit=e.target.closest("[data-admit]");if(admit){try{await api("admit_participant",{meetingId:currentMeeting.id,userSubject:admit.dataset.admit});await refreshRoom();}catch(err){toast(err.message);}}
 const deny=e.target.closest("[data-deny]");if(deny){try{await api("deny_participant",{meetingId:currentMeeting.id,userSubject:deny.dataset.deny});await refreshRoom();}catch(err){toast(err.message);}}
});
document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===b));for(const t of ["chat","people","polls","qa"])show(t+"Tab",b.dataset.tab===t);}));
$("copyInvite").addEventListener("click",async()=>{const email=prompt("Enter the invitee email address");if(!email)return;try{const r=await api("create_invitation",{meetingId:currentMeeting.id,email});const link=location.origin+location.pathname+"?invite="+encodeURIComponent(r.inviteToken);await navigator.clipboard.writeText(link);toast("Secure invitation link copied. It is intended for "+email+".");}catch(e){toast(e.message);}});
$("endMeeting").addEventListener("click",async()=>{if(!confirm("End this meeting for everyone?"))return;try{await api("end_meeting",{meetingId:currentMeeting.id});if(room){room.disconnect();room=null;}currentMeeting=null;switchView("meetings");await loadMeetings();}catch(e){toast(e.message);}});
$("leaveBtn").addEventListener("click",()=>{if(room){room.disconnect();room=null;}currentMeeting=null;if(refreshTimer)clearInterval(refreshTimer);switchView("meetings");});
$("micBtn").addEventListener("click",async()=>{if(!room)return toast("Media is not connected.");try{const next=!micEnabled;await room.localParticipant.setMicrophoneEnabled(next);micEnabled=next;updateMediaControls();updateMediaStatus(next?"Microphone is on.":"Microphone is muted.");}catch(e){toast(mediaErrorMessage(e,"Microphone"));updateMediaStatus(mediaErrorMessage(e,"Microphone"));}});
$("camBtn").addEventListener("click",async()=>{if(!room)return toast("Media is not connected.");try{const next=!cameraEnabled;await room.localParticipant.setCameraEnabled(next);cameraEnabled=next;updateMediaControls();if(next)renderLocalMedia();updateMediaStatus(next?"Camera is on.":"Camera is off.");}catch(e){toast(mediaErrorMessage(e,"Camera"));updateMediaStatus(mediaErrorMessage(e,"Camera"));}});
$("enableAllMedia").addEventListener("click",enableAllMedia);$("enableMic").addEventListener("click",()=>enableSingleMedia("microphone"));$("enableCamera").addEventListener("click",()=>enableSingleMedia("camera"));
$("shareBtn").addEventListener("click",async()=>{if(!room)return toast("Media is not connected.");try{await room.localParticipant.setScreenShareEnabled(true);toast("Screen sharing started. Use your browser or operating-system sharing bar to stop it.");}catch(e){toast(mediaErrorMessage(e,"Screen sharing"));}});
$("handBtn").addEventListener("click",async()=>{if(!currentMeeting)return;try{handRaised=!handRaised;await api("raise_hand",{meetingId:currentMeeting.id,raised:handRaised});$("handBtn").querySelector("small").textContent=handRaised?"Lower hand":"Raise hand";await refreshRoom();}catch(e){toast(e.message);}});
$("reactBtn").addEventListener("click",async()=>{if(!currentMeeting)return;const reaction=prompt("Choose a reaction: 👍 👏 ❤️ 😂 😮 🎉 👎","👏");if(!reaction)return;try{await api("send_reaction",{meetingId:currentMeeting.id,reaction});toast("Reaction sent.");await refreshRoom();}catch(e){toast(e.message);}});
$("newPoll").addEventListener("click",async()=>{if(!currentMeeting)return;const question=prompt("Poll question");if(!question)return;const opts=prompt("Enter options separated by commas");if(!opts)return;try{await api("create_poll",{meetingId:currentMeeting.id,question,options:opts.split(",").map(x=>x.trim()),publish:true});await refreshRoom();}catch(e){toast(e.message);}});
window.addEventListener("popstate",()=>{const id=new URLSearchParams(location.search).get("meeting");if(id)openMeeting(id);});
updateMediaControls();
await boot();
