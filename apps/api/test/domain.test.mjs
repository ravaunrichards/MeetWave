import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMeetingCode, normalizeSubject, parseMeetingInput } from '../src/domain.mjs';

test('valid meeting input is normalized', () => {
  const input = parseMeetingInput({ title: '  Planning  ', visibility: 'unlisted', maxParticipants: 25 });
  assert.equal(input.title, 'Planning');
  assert.equal(input.visibility, 'unlisted');
  assert.equal(input.maxParticipants, 25);
  assert.equal(input.scheduledAt, null);
});

test('meeting input rejects empty title and invalid capacity', () => {
  assert.throws(() => parseMeetingInput({ title: '  ' }), { status: 400 });
  assert.throws(() => parseMeetingInput({ title: 'Review', maxParticipants: 1001 }), { status: 400 });
});

test('meeting input rejects invalid visibility and past schedule', () => {
  assert.throws(() => parseMeetingInput({ title: 'Review', visibility: 'secret' }), { status: 400 });
  assert.throws(() => parseMeetingInput({ title: 'Review', scheduledAt: '2000-01-01T00:00:00Z' }), { status: 400 });
});

test('meeting codes use a human-readable alphabet and expected length', () => {
  const code = makeMeetingCode();
  assert.equal(code.length, 6);
  assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]+$/);
});

test('verified identity subject is required', () => {
  assert.equal(normalizeSubject('tikora-user-123'), 'tikora-user-123');
  assert.throws(() => normalizeSubject(''), { status: 401 });
});
