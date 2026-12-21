import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('../../../database/migrations/0001_meetwave_core.sql', import.meta.url), 'utf8');

test('MeetWave-owned tables force row-level security', () => {
  for (const table of ['mw_meetings', 'mw_meeting_access', 'mw_participants']) {
    assert.match(sql, new RegExp('ALTER TABLE ' + table + ' ENABLE ROW LEVEL SECURITY', 'i'));
    assert.match(sql, new RegExp('ALTER TABLE ' + table + ' FORCE ROW LEVEL SECURITY', 'i'));
  }
});

test('users cannot self-grant host or co-host access', () => {
  assert.match(sql, /role = 'host'[\s\S]*m\.host_subject = current_setting\('app\.user_subject', true\)/);
  assert.match(sql, /role = 'participant'[\s\S]*m\.visibility = 'public'/);
  assert.doesNotMatch(sql, /CREATE POLICY mw_meeting_access_update/);
});

test('participant self-updates cannot elevate role', () => {
  assert.match(sql, /role = 'participant'[\s\S]*status IN \('joined','left'\)/);
  assert.match(sql, /a\.role = mw_participants\.role/);
});
