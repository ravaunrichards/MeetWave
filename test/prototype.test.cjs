'use strict';

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createServer } = require('node:net');
const path = require('node:path');
const WebSocket = require('ws');

let child;
let baseUrl;
let wsUrl;

async function availablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitForHealth(url) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url + '/api/health');
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('MeetWave prototype server did not become healthy.');
}

function connect() {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    const timeout = setTimeout(() => reject(new Error('WebSocket connection timed out')), 4000);
    socket.once('open', () => { clearTimeout(timeout); resolve(socket); });
    socket.once('error', (error) => { clearTimeout(timeout); reject(error); });
  });
}

function nextMessage(socket, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off('message', onMessage);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, 4000);
    function onMessage(raw) {
      let value;
      try { value = JSON.parse(raw.toString()); } catch { return; }
      if (!predicate(value)) return;
      clearTimeout(timeout);
      socket.off('message', onMessage);
      resolve(value);
    }
    socket.on('message', onMessage);
  });
}

before(async () => {
  const port = await availablePort();
  baseUrl = 'http://127.0.0.1:' + port;
  wsUrl = 'ws://127.0.0.1:' + port;
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), NODE_ENV: 'test' },
    stdio: 'ignore',
  });
  await waitForHealth(baseUrl);
});

after(() => {
  if (child && !child.killed) child.kill('SIGTERM');
});

test('health endpoint identifies MeetWave and returns a room count', async () => {
  const response = await fetch(baseUrl + '/api/health');
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.service, 'MeetWave');
  assert.equal(typeof data.rooms, 'number');
});

test('room endpoint validates identifiers and reports empty rooms', async () => {
  const invalid = await fetch(baseUrl + '/api/room/!!');
  assert.equal(invalid.status, 400);
  const valid = await fetch(baseUrl + '/api/room/TEAM-TEST');
  assert.equal(valid.status, 200);
  assert.deepEqual(await valid.json(), { roomId: 'TEAM-TEST', participants: 0 });
});

test('lobby is served with MeetWave branding', async () => {
  const response = await fetch(baseUrl + '/');
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /MeetWave — Video Meetings/);
  assert.match(html, /id="joinForm"/);
});

test('WebSocket room join and participant notifications work', async (t) => {
  const first = await connect();
  const second = await connect();
  t.after(() => { first.close(); second.close(); });

  const firstJoined = nextMessage(first, (message) => message.type === 'joined');
  first.send(JSON.stringify({ type: 'join', roomId: 'TEAM-TEST2', name: 'Host' }));
  const joined = await firstJoined;
  assert.equal(joined.roomId, 'TEAM-TEST2');

  const peerJoined = nextMessage(first, (message) => message.type === 'peer-joined');
  const secondJoined = nextMessage(second, (message) => message.type === 'joined');
  second.send(JSON.stringify({ type: 'join', roomId: 'TEAM-TEST2', name: 'Guest' }));
  const secondResult = await secondJoined;
  assert.equal(secondResult.peers.length, 1);
  const peer = await peerJoined;
  assert.equal(peer.peer.name, 'Guest');
});

test('WebSocket chat is relayed only within the joined room', async (t) => {
  const first = await connect();
  const second = await connect();
  t.after(() => { first.close(); second.close(); });

  const aJoined = nextMessage(first, (message) => message.type === 'joined');
  first.send(JSON.stringify({ type: 'join', roomId: 'CHAT-ROOM', name: 'Alice' }));
  await aJoined;

  const bJoined = nextMessage(second, (message) => message.type === 'joined');
  second.send(JSON.stringify({ type: 'join', roomId: 'CHAT-ROOM', name: 'Bob' }));
  await bJoined;

  const received = nextMessage(second, (message) => message.type === 'chat');
  first.send(JSON.stringify({ type: 'chat', text: 'hello room' }));
  const message = await received;
  assert.equal(message.name, 'Alice');
  assert.equal(message.text, 'hello room');
});
