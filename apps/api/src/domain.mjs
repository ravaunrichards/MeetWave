import { randomBytes } from 'node:crypto';

export function parseMeetingInput(body = {}) {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title || title.length > 160) {
    const error = new Error('title must contain between 1 and 160 characters');
    error.status = 400;
    throw error;
  }
  const scheduledAt = body.scheduledAt == null ? null : new Date(body.scheduledAt);
  if (scheduledAt && Number.isNaN(scheduledAt.getTime())) {
    const error = new Error('scheduledAt must be a valid ISO-8601 timestamp');
    error.status = 400;
    throw error;
  }
  if (scheduledAt && scheduledAt.getTime() <= Date.now()) {
    const error = new Error('scheduledAt must be in the future');
    error.status = 400;
    throw error;
  }
  const visibility = body.visibility ?? 'private';
  if (!['private', 'unlisted', 'public'].includes(visibility)) {
    const error = new Error('visibility must be private, unlisted or public');
    error.status = 400;
    throw error;
  }
  const maxParticipants = body.maxParticipants ?? 100;
  if (!Number.isInteger(maxParticipants) || maxParticipants < 2 || maxParticipants > 1000) {
    const error = new Error('maxParticipants must be an integer from 2 to 1000');
    error.status = 400;
    throw error;
  }
  return { title, scheduledAt: scheduledAt?.toISOString() ?? null, visibility, maxParticipants };
}

export function makeMeetingCode(bytes = 6) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const values = randomBytes(bytes);
  return Array.from(values, value => alphabet[value % alphabet.length]).join('');
}

export function normalizeSubject(subject) {
  if (typeof subject !== 'string' || subject.length < 1 || subject.length > 255) {
    const error = new Error('Verified identity subject is missing or invalid');
    error.status = 401;
    throw error;
  }
  return subject;
}
