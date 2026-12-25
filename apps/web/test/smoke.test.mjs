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

test("standalone web client reuses the shared Tikora Supabase project for MeetWave API calls", () => {
  assert.match(app, /const TIKORA_URL = "https:\/\/wqakxkumflxptmhwktoz\.supabase\.co"/);
  assert.match(app, /const API_URL = TIKORA_URL \+ "\/functions\/v1\/meetwave-api"/);
  assert.match(app, /"apikey":TIKORA_KEY/);
  assert.doesNotMatch(app, /phdnmwkyycstykjxocsr|MEETWAVE_URL|MEETWAVE_KEY/);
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
