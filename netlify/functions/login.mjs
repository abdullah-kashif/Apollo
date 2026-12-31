import { clearCookie, json, passwordOk, sessionCookie, setupProblem } from '../lib/auth.mjs';

export default async req => {
  if (req.method === 'DELETE') return json({ ok: true }, 200, { 'set-cookie': clearCookie });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const problem = setupProblem();
  if (problem) return json({ error: problem }, 500);
  const { password = '' } = await req.json().catch(() => ({}));
  if (!passwordOk(password)) return json({ error: 'Wrong password.' }, 401);
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie() });
};

// At most 10 tries a minute from one address.
export const config = { path: '/api/login', rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
