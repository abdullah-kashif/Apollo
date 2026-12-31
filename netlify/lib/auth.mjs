import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const HOURS = 12;
const secret = () => createHash('sha256').update(`${process.env.APP_PASSWORD}|${process.env.APOLLO_API_KEY}`).digest();
const same = (a, b) => {
  const h = x => createHash('sha256').update(String(x)).digest();
  return timingSafeEqual(h(a), h(b));
};
const sign = exp => createHmac('sha256', secret()).update(String(exp)).digest('hex');

export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

// A plain sentence if the site is not set up yet, otherwise an empty string.
export function setupProblem() {
  if (!process.env.APOLLO_API_KEY) return 'APOLLO_API_KEY is not set in Netlify.';
  if (!process.env.APP_PASSWORD || process.env.APP_PASSWORD.length < 12) return 'APP_PASSWORD is missing in Netlify or shorter than 12 characters.';
  return '';
}
export const passwordOk = given => same(given, process.env.APP_PASSWORD);

export function sessionCookie() {
  const exp = Date.now() + HOURS * 3600e3;
  return `poc_session=${exp}.${sign(exp)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${HOURS * 3600}`;
}
export const clearCookie = 'poc_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';

export function signedIn(req) {
  const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)poc_session=(\d+)\.([a-f0-9]{64})/);
  return !!m && Number(m[1]) > Date.now() && same(m[2], sign(m[1]));
}
