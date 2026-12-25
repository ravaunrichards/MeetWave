import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const app = await readFile(new URL("../app.js", import.meta.url), "utf8");

test("web app contains the authenticated dashboard and meeting room surfaces", () => {
  for (const id of ["authView", "appView", "loginForm", "meetingCards", "createDialog", "joinDialog", "roomView", "chatForm", "peopleList", "pollList", "questionList"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
});

test("web app uses the shared TIKORA Supabase project for the MeetWave Edge API", () => {
  assert.match(app, /const TIKORA_URL = "https:\/\/wqakxkumflxptmhwktoz\.supabase\.co"/);
  assert.match(app, /const MEETWAVE_EDGE_API_URL = TIKORA_URL \+ "\/functions\/v1\/meetwave-api"/);
  assert.match(app, /functions\/v1\/meetwave-api/);
  assert.match(app, /sb_publishable_GFKf1lypvIpL92Ao-CLj2Q_Y_loD2SV/);
  assert.doesNotMatch(app, /phdnmwkyycstykjxocsr|sb_publishable_Arix6Seg3zyPE5cn6Hb0lA_lbh_6sLd/);
});

test("camera, microphone, and screen sharing require explicit user actions", () => {
  for (const id of ["mediaPermissionPanel", "enableAllMedia", "enableMic", "enableCamera"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(app, /room\.localParticipant\.enableCameraAndMicrophone\(\)/);
  assert.match(app, /room\.localParticipant\.setMicrophoneEnabled\(true\)/);
  assert.match(app, /room\.localParticipant\.setCameraEnabled\(true\)/);
  assert.match(app, /setScreenShareEnabled\(true\)/);
  const connect = app.slice(app.indexOf("async function connectLiveKit"), app.indexOf("async function refreshRoom"));
  assert.doesNotMatch(connect, /enableCameraAndMicrophone/);
});

test("browser bundle does not contain server-side secrets", () => {
  assert.doesNotMatch(app, /SUPABASE_SERVICE_ROLE_KEY|LIVEKIT_API_SECRET|DATABASE_URL|postgresql:\/\//i);
});

test("embedded Tikora authentication uses exact-origin postMessage and in-memory tokens", () => {
  assert.match(app, /MEETWAVE_AUTH_REQUEST/);
  assert.match(app, /MEETWAVE_AUTH_RESPONSE/);
  assert.match(app, /event\.source !== window\.parent/);
  assert.match(app, /event\.origin !== parentOrigin/);
  assert.doesNotMatch(app, /localStorage\.setItem\([^\n]*(access_token|refresh_token)/i);
});

test("waiting-room admission and reactions are exposed to the meeting client", () => {
  assert.match(app, /get_waiting_status/);
  assert.match(app, /list_reactions/);
  assert.match(app, /send_reaction/);
});

test("meeting history management controls are available and the list is bounded", () => {
  for (const id of ["meetingSearch","meetingStatusFilter","meetingSort","clearMeetingFilters","refreshMeetings","selectAllMeetings","clearSelectedMeetings","clearAllMeetings","showHiddenMeetings","restoreSelectedMeetings","restoreAllMeetings"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(html, /meeting-list-scroll/);
  assert.match(app, /hide_all_meetings/);
  assert.match(app, /restore_all_meetings/);
  assert.match(app, /data-hide/);
  assert.match(app, /data-restore/);
});

test("meeting-list clearing is a personal hide operation rather than a shared meeting delete", () => {
  assert.match(app, /api\("hide_meetings"/);
  assert.match(app, /api\("restore_meetings"/);
  assert.match(app, /will not delete or cancel shared meetings/i);
});

test("meeting-list management preserves the existing explicit media permission workflow", () => {
  for (const id of ["mediaPermissionPanel","enableAllMedia","enableMic","enableCamera"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(app, /const MEETWAVE_EDGE_API_URL = TIKORA_URL/);
  assert.match(app, /room\.localParticipant\.enableCameraAndMicrophone\(\)/);
  assert.match(app, /setScreenShareEnabled\(true\)/);
});
