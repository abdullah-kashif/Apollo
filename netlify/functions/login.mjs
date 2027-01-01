import { getStore } from '@netlify/blobs';
import { randomBytes, createHmac } from 'node:crypto';
import { clearCookie, json, passwordOk, sessionCookie, setupProblem } from '../lib/auth.mjs';

const tag = id => createHmac('sha256', process.env.APOLLO_API_KEY)
  .update('login-browser:' + id).digest('hex');
const pause = seconds => json({ error: 'Too many attempts. Try again in ' + seconds + ' seconds.' },
  429, { 'retry-after': String(seconds) });

export default async req => {
  if (req.headers.get('sec-fetch-site') === 'cross-site') return json({ error: 'Forbidden' }, 403);
  if (req.method === 'DELETE') return json({ ok: true }, 200, { 'set-cookie': clearCookie });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (setupProblem()) return json({ error: 'Login unavailable.' }, 503);
  if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
    return json({ error: 'Expected JSON.' }, 415);
  const body = await req.json().catch(() => null);
  if (typeof body?.password !== 'string') return json({ error: 'Password required.' }, 400);

  try {
    const token = (req.headers.get('cookie') || '').match(/(?:^|;\s*)__Host-poc_guard=([a-f0-9]{32})\.([a-f0-9]{64})(?:;|$)/);
    const known = token && token[2] === tag(token[1]);
    const id = known ? token[1] : randomBytes(16).toString('hex');
    const store = getStore({ name: 'login-guard', consistency: 'strong' });
    const last = known ? await store.getWithMetadata(id, { type: 'json' }) : null;
    const now = Date.now();
    const wait = (last?.data?.until || 0) - now;
    if (wait > 0) return pause(Math.ceil(wait / 1000));
    const valid = passwordOk(body.password);
    const recent = last && now - last.data.at < 3600000;
    const count = valid ? 0 : (recent ? last.data.count : 0) + 1;
    const delay = count < 5 ? 0 : Math.min(900, 30 * 2 ** (count - 5));
    if (last || !valid) {
      const result = await store.setJSON(id, { count, at: now, until: now + delay * 1000 },
        last ? { onlyIfMatch: last.etag } : { onlyIfNew: true });
      if (!result.modified) return pause(2);
    }
    if (valid) return json({ ok: true }, 200, { 'set-cookie': sessionCookie() });
    if (delay) return pause(delay);
    const cookie = '__Host-poc_guard=' + id + '.' + tag(id) + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=86400';
    return json({ error: 'Wrong password.' }, 401, known ? {} : { 'set-cookie': cookie });
  } catch {
    return json({ error: 'Login temporarily unavailable. Please retry shortly.' }, 503);
  }
};

// At most 10 tries a minute from one address.
export const config = { path: '/api/login', rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
