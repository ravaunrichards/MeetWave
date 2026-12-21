import express from 'express';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { AccessToken } from 'livekit-server-sdk';
import { makeMeetingCode, normalizeSubject, parseMeetingInput } from './domain.mjs';

const required = ['DATABASE_URL', 'TIKORA_JWKS_URL', 'TIKORA_ISSUER', 'TIKORA_AUDIENCE'];
for (const key of required) {
  if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
}
const allowedOrigins = new Set((process.env.MEETWAVE_ALLOWED_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean));
if (allowedOrigins.size === 0) throw new Error('MEETWAVE_ALLOWED_ORIGINS must contain at least one exact HTTPS origin');
for (const origin of allowedOrigins) {
  const parsed = new URL(origin);
  if (parsed.protocol !== 'https:' && process.env.NODE_ENV === 'production') throw new Error('Production origins must use HTTPS');
  if (parsed.origin !== origin) throw new Error('Allowed origins must be exact origins without paths');
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  ssl: process.env.DATABASE_SSL === 'disable' ? false : { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false' },
});
const jwks = createRemoteJWKSet(new URL(process.env.TIKORA_JWKS_URL));
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
app.use(express.json({ limit: '256kb', strict: true }));
app.use((req, res, next) => {
  const origin = req.get('origin');
  if (origin) {
    if (!allowedOrigins.has(origin)) return res.status(403).json({ error: { code: 'ORIGIN_DENIED', message: 'Origin is not allowed' }, requestId: req.id });
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});
app.use((req, res, next) => {
  req.id = req.get('x-request-id')?.slice(0, 100) || randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
});

async function authenticate(req, res, next) {
  try {
    const match = /^Bearer\s+(.+)$/i.exec(req.get('authorization') || '');
    if (!match) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'A Tikora access token is required' }, requestId: req.id });
    const { payload } = await jwtVerify(match[1], jwks, {
      issuer: process.env.TIKORA_ISSUER,
      audience: process.env.TIKORA_AUDIENCE,
      algorithms: (process.env.TIKORA_JWT_ALGORITHMS || 'RS256,ES256').split(','),
    });
    req.subject = normalizeSubject(payload.sub);
    req.token = payload;
    next();
  } catch {
    res.status(401).json({ error: { code: 'AUTH_INVALID', message: 'Tikora access token is invalid or expired' }, requestId: req.id });
  }
}

async function withUser(subject, callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.user_subject', $1, true)", [subject]);
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

function routeError(res, req, error) {
  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) console.error(JSON.stringify({ level: 'error', requestId: req.id, message: error.message }));
  res.status(status).json({
    error: { code: status >= 500 ? 'INTERNAL_ERROR' : 'INVALID_REQUEST', message: status >= 500 ? 'The request could not be completed' : error.message },
    requestId: req.id,
  });
}

app.get('/healthz', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ status: 'ok', service: 'meetwave-api', database: 'ok' }); }
  catch { res.status(503).json({ status: 'degraded', service: 'meetwave-api', database: 'unavailable' }); }
});
app.get('/readyz', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ready: true }); }
  catch { res.status(503).json({ ready: false }); }
});

app.use('/api/v1', authenticate);

app.post('/api/v1/meetings', async (req, res) => {
  try {
    const input = parseMeetingInput(req.body);
    const idempotencyKey = req.get('idempotency-key');
    if (!idempotencyKey || idempotencyKey.length > 128) {
      return res.status(400).json({ error: { code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Provide an Idempotency-Key header' }, requestId: req.id });
    }
    const meeting = await withUser(req.subject, async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [req.subject + ':' + idempotencyKey]);
      const existing = await client.query(
        'SELECT id, host_subject, title, meeting_code, visibility, status, scheduled_at, max_participants, created_at FROM mw_meetings WHERE host_subject = $1 AND idempotency_key = $2',
        [req.subject, idempotencyKey],
      );
      if (existing.rowCount) return existing.rows[0];
      const code = makeMeetingCode();
      const result = await client.query(
        `INSERT INTO mw_meetings (host_subject, title, meeting_code, visibility, status, scheduled_at, max_participants, idempotency_key)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id, host_subject, title, meeting_code, visibility, status, scheduled_at, max_participants, created_at`,
        [req.subject, input.title, code, input.visibility, input.scheduledAt ? 'scheduled' : 'active', input.scheduledAt, input.maxParticipants, idempotencyKey],
      );
      await client.query(
        `INSERT INTO mw_meeting_access (meeting_id, user_subject, role) VALUES ($1,$2,'host') ON CONFLICT (meeting_id,user_subject) DO NOTHING`,
        [result.rows[0].id, req.subject],
      );
      await client.query(
        `INSERT INTO mw_participants (meeting_id, user_subject, role, status)
         VALUES ($1,$2,'host','joined') ON CONFLICT (meeting_id,user_subject) DO NOTHING`,
        [result.rows[0].id, req.subject],
      );
      return result.rows[0];
    });
    res.status(201).json({ meeting, requestId: req.id });
  } catch (error) { routeError(res, req, error); }
});

app.get('/api/v1/meetings', async (req, res) => {
  try {
    const result = await withUser(req.subject, client => client.query(
      `SELECT DISTINCT m.id, m.title, m.meeting_code, m.visibility, m.status, m.scheduled_at, m.started_at, m.ended_at, m.max_participants, m.created_at
       FROM mw_meetings m LEFT JOIN mw_participants p ON p.meeting_id = m.id
       WHERE m.host_subject = $1 OR (p.user_subject = $1 AND p.status <> 'removed')
       ORDER BY COALESCE(m.scheduled_at,m.created_at) DESC LIMIT 100`,
      [req.subject],
    ));
    res.json({ meetings: result.rows, requestId: req.id });
  } catch (error) { routeError(res, req, error); }
});

app.get('/api/v1/meetings/:meetingId', async (req, res) => {
  try {
    const meeting = await withUser(req.subject, async client => {
      const result = await client.query(
        `SELECT m.id,m.title,m.meeting_code,m.visibility,m.status,m.scheduled_at,m.started_at,m.ended_at,m.max_participants,m.created_at
         FROM mw_meetings m WHERE m.id=$1 AND (
           m.host_subject=$2 OR EXISTS(SELECT 1 FROM mw_participants p WHERE p.meeting_id=m.id AND p.user_subject=$2 AND p.status <> 'removed')
           OR (m.visibility='public' AND m.status IN ('active','scheduled'))
         )`,
        [req.params.meetingId, req.subject],
      );
      if (!result.rowCount) { const e = new Error('Meeting not found'); e.status = 404; throw e; }
      return result.rows[0];
    });
    res.json({ meeting, requestId: req.id });
  } catch (error) { routeError(res, req, error); }
});

app.post('/api/v1/meetings/:meetingId/join', async (req, res) => {
  try {
    if (!process.env.LIVEKIT_URL || !process.env.LIVEKIT_API_KEY || !process.env.LIVEKIT_API_SECRET) {
      return res.status(503).json({ error: { code: 'MEDIA_NOT_CONFIGURED', message: 'Meeting media is not configured on the server' }, requestId: req.id });
    }
    const joined = await withUser(req.subject, async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [req.params.meetingId]);
      const found = await client.query('SELECT id,title,meeting_code,host_subject,status,max_participants FROM mw_meetings WHERE id=$1', [req.params.meetingId]);
      if (!found.rowCount) { const e = new Error('Meeting not found'); e.status = 404; throw e; }
      const meeting = found.rows[0];
      const membership = await client.query('SELECT role,status FROM mw_participants WHERE meeting_id=$1 AND user_subject=$2', [meeting.id, req.subject]);
      if (meeting.status === 'ended' || meeting.status === 'cancelled') { const e = new Error('Meeting is not joinable'); e.status = 409; throw e; }
      if (meeting.host_subject !== req.subject && (!membership.rowCount || membership.rows[0].status === 'removed')) { const e = new Error('Invitation or admission is required'); e.status = 403; throw e; }
      const count = await client.query("SELECT count(*)::int AS n FROM mw_participants WHERE meeting_id=$1 AND status='joined'", [meeting.id]);
      if (!membership.rowCount && count.rows[0].n >= meeting.max_participants) { const e = new Error('Meeting is full'); e.status = 409; throw e; }
      if (meeting.host_subject !== req.subject && !membership.rowCount) {
        await client.query(
          `INSERT INTO mw_meeting_access (meeting_id,user_subject,role) VALUES ($1,$2,'participant') ON CONFLICT (meeting_id,user_subject) DO NOTHING`,
          [meeting.id, req.subject],
        );
      }
      await client.query(
        `INSERT INTO mw_participants (meeting_id,user_subject,role,status)
         VALUES ($1,$2,'participant','joined')
         ON CONFLICT (meeting_id,user_subject) DO UPDATE SET status='joined', updated_at=now()
         WHERE mw_participants.role='participant'`,
        [meeting.id, req.subject],
      );
      return meeting;
    });
    const token = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, {
      identity: req.subject,
      name: typeof req.token.name === 'string' ? req.token.name.slice(0, 80) : req.subject.slice(0, 12),
      ttl: '15m',
    });
    token.addGrant({ roomJoin: true, room: joined.meeting_code, canPublish: true, canSubscribe: true, canPublishData: true });
    const mediaToken = await token.toJwt();
    res.json({ meetingId: joined.id, livekitUrl: process.env.LIVEKIT_URL, token: mediaToken, requestId: req.id });
  } catch (error) { routeError(res, req, error); }
});

app.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' }, requestId: req.id }));
app.use((error, req, res, _next) => {
  if (error instanceof SyntaxError) return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON' }, requestId: req.id });
  routeError(res, req, error);
});

const port = Number(process.env.PORT || 8080);
const server = app.listen(port, () => console.log(JSON.stringify({ level: 'info', event: 'started', port })));
const shutdown = async () => {
  server.close(async () => { await pool.end(); process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
