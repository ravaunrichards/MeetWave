import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../../../database/migrations/0007_meetwave_transactional_operations.sql", import.meta.url), "utf8");

test("meeting creation is serialized and idempotent", () => {
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /host_subject=p_host_subject AND idempotency_key=p_idempotency_key/);
  assert.match(sql, /INSERT INTO public\.mw_meeting_settings/);
});

test("meeting admission locks the meeting and enforces capacity", () => {
  assert.match(sql, /FROM public\.mw_meetings WHERE id=p_meeting_id FOR UPDATE/);
  assert.match(sql, /v_count>=v_meeting\.max_participants/);
  assert.match(sql, /INVITATION_REQUIRED/);
  assert.match(sql, /REMOVED_FROM_MEETING/);
});

test("transactional functions are not executable by public API roles", () => {
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.mw_create_meeting[\s\S]*FROM PUBLIC,anon,authenticated/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.mw_join_meeting\(uuid,text\) TO service_role/);
});
