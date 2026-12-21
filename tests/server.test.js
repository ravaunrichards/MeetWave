'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.PORT = '0';
const { server, rooms } = require('../server');
const WebSocket = require('ws');

function address() {
  const value = server.address();
  if (!value || typeof value === 'string') throw new Error('Test server is not listening');
  return `http://127.0.0.1:${value.port}`;
}

function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(address().replace('http:', 'ws:'));
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function nextMessage(ws, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WebSocket message')), 2000);
    const onMessage = raw => {
      let data;
      try { data = JSON.parse(raw.toString()); } catch { return; }
      if (!predicate(data)) return;
      clearTimeout(timer);
      ws.off('message', onMessage);
      resolve(data);
    };
    ws.on('message', onMessage);
  });
}

test('health endpoint identifies MeetWave and reports room count', async () => {
  const response = await fetch(address() + '/api/health');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, 'MeetWave');
  assert.equal(typeof body.rooms, 'number');
});

test('room status rejects malformed room identifiers', async () => {
  const response = await fetch(address() + '/api/room/%3Cscript%3E');
  assert.equal(response.status, 400);
});

test('room status returns zero for an unused valid room', async () => {
  const response = await fetch(address() + '/api/room/QA-ROOM-42');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { roomId: 'QA-ROOM-42', participants: 0 });
});

test('WebSocket join validates room code and display name', async () => {
  const ws = await connect();
  const result = nextMessage(ws, m => m.type === 'error');
  ws.send(JSON.stringify({ type: 'join', roomId: 'bad room', name: '' }));
  const message = await result;
  assert.match(message.message, /valid room ID/);
  ws.close();
});

test('WebSocket room join and disconnect update room membership', async () => {
  const ws = await connect();
  const joinedPromise = nextMessage(ws, m => m.type === 'joined');
  ws.send(JSON.stringify({ type: 'join', roomId: 'QA-ROOM-43', name: 'Test User' }));
  const joined = await joinedPromise;
  assert.equal(joined.roomId, 'QA-ROOM-43');
  assert.equal(rooms.get('QA-ROOM-43').size, 1);
  ws.close();
  await new Promise(resolve => ws.once('close', resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(rooms.has('QA-ROOM-43'), false);
});

after(async () => {
  for (const room of rooms.values()) for (const ws of room.values()) ws.close();
  await new Promise(resolve => server.close(resolve));
});
