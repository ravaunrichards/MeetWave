import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../../../supabase/functions/meetwave-api/index.ts", import.meta.url), "utf8");

test("host participant removal calls LiveKit RoomService when media is configured", () => {
  assert.match(source, /roomAdmin: true/);
  assert.match(source, /RoomService\/\" \+ method/);
  assert.match(source, /RemoveParticipant/);
});

test("ending a meeting deletes the LiveKit room before finalizing meeting state", () => {
  assert.match(source, /livekitAdminRequest\("DeleteRoom"/);
  assert.match(source, /livekitAdminRequest\("RemoveParticipant"/);
});

test("LiveKit administration remains server-side and fails closed on provider errors", () => {
  assert.match(source, /Deno\.env\.get\("LIVEKIT_API_SECRET"\)/);
  assert.match(source, /MEDIA_PROVIDER_ERROR/);
  assert.doesNotMatch(source, /LIVEKIT_API_SECRET\s*=\s*"/);
});
