import crypto from 'node:crypto';

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function issueToken({ ttlMs = DEFAULT_TTL_MS, now = new Date() } = {}) {
  const token = crypto.randomBytes(32).toString('hex');
  return {
    token,
    hash: hashToken(token),
    expiresAt: new Date(now.getTime() + ttlMs),
  };
}

export function matchesToken(hash, token) {
  if (!hash || !token) {
    return false;
  }
  const candidate = Buffer.from(hashToken(token));
  const expected = Buffer.from(String(hash));
  return (
    candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected)
  );
}

export function isExpired(expiresAt, now = new Date()) {
  if (!expiresAt) {
    return true;
  }
  return new Date(expiresAt).getTime() <= now.getTime();
}
