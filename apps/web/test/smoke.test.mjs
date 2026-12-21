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

test("web app calls the independent MeetWave Edge API with separate public keys", () => {
  assert.match(app, /const MEETWAVE_URL = "https:\/\/phdnmwkyycstykjxocsr\.supabase\.co"/);
  assert.match(app, /functions\/v1\/meetwave-api/);
  assert.match(app, /sb_publishable_GFKf1lypvIpL92Ao-CLj2Q_Y_loD2SV/);
  assert.match(app, /sb_publishable_Arix6Seg3zyPE5cn6Hb0lA_lbh_6sLd/);
});

test("browser bundle does not contain server-side secrets", () => {
  assert.doesNotMatch(app, /SUPABASE_SERVICE_ROLE_KEY|LIVEKIT_API_SECRET|DATABASE_URL|postgresql:\/\//i);
});
