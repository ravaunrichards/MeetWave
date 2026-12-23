import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../../../supabase/functions/meetwave-api/index.ts", import.meta.url), "utf8");

test("participant role authorization happens before LiveKit eviction", () => {
  const roleCheck = source.indexOf('if (!targetRole || targetRole === "host"');
  const eviction = source.indexOf('livekitAdminRequest("RemoveParticipant"');
  assert.ok(roleCheck >= 0 && eviction > roleCheck);
});
