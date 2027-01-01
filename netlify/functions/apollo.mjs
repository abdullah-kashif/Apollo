// The only code that talks to Apollo. The API key stays here and never reaches the browser.
import { getStore } from '@netlify/blobs';
import { json, setupProblem, signedIn } from '../lib/auth.mjs';

const BASE = 'https://api.apollo.io/api/v1';
const ID = /^[a-f0-9]{24}$/;
// Strip spaces, line breaks and quotes that can come along when the key is pasted into Netlify.
const apiKey = () => String(process.env.APOLLO_API_KEY || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
const contacts = () => getStore({ name: 'contacts', consistency: 'strong' });

async function apollo(method, path, query, body) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(query || {}))
    for (const x of Array.isArray(v) ? v : [v]) url.searchParams.append(Array.isArray(v) ? `${k}[]` : k, String(x));
  const res = await fetch(url, {
    method,
    headers: { 'x-api-key': apiKey(), 'content-type': 'application/json', accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const reason = d => d?.error_details?.message || d?.error_message || (typeof d?.error === 'string' ? d.error : '') || d?.message || '';
function fail({ status, data }) {
  const help = {
    401: 'Apollo rejected the API key. Check APOLLO_API_KEY in Netlify.',
    402: 'Apollo says you are out of credits.',
    403: 'This Apollo key is not allowed to do that. Use a master key, or check that your plan includes API access.',
    422: 'Apollo could not accept that request.',
    429: 'Apollo is receiving too many requests. Wait a minute, then try again.',
  };
  return json({ error: [help[status] || `Apollo returned an error (${status}).`, reason(data)].filter(Boolean).join(' ').slice(0, 400), apollo: status }, 502);
}
const strings = (v, n) => (Array.isArray(v) ? v : []).filter(x => typeof x === 'string' && x.trim()).slice(0, n).map(x => x.trim().slice(0, 120));

const retention = 30 * 86400000;
async function changeTrash(b,restore) {
  if (!Array.isArray(b.ids) || !b.ids.length || b.ids.length>25 || !b.ids.every(id=>typeof id==='string' && ID.test(id)))
    return json({error:'Select valid contacts.'},400);
  const store=contacts();
  const changes=await Promise.allSettled([...new Set(b.ids)].map(async id=>{
    const rec=await store.getWithMetadata(id,{type:'json'});
    if (!rec || !rec.data?.id || Boolean(rec.data.deletedAt)!==restore) return;
    const data={...rec.data};
    if (restore) {
      if(Date.now()-data.deletedAt>=retention)return;
      delete data.deletedAt;
    } else data.deletedAt=Date.now();
    const result=await store.setJSON(id,data,{onlyIfMatch:rec.etag});
    if(result.modified)return id;
  }));
  return json({[restore?'restored':'deleted']:changes.map(x=>x.value).filter(Boolean)});
}

// Keep shared balance changes by Pakistan calendar day. Ignore top-ups.
async function usage(left) {
  const store=getStore({name:'credit-meter',consistency:'strong'});
  for(let i=0;i<4;i++){
    const record=await store.getWithMetadata('meter',{type:'json'});
    const day=new Date(Date.now()+5*3600000).toISOString().slice(0,10);
    const month=day.slice(0,7), old=record?.data;
    const delta=old?Math.max(0,old.left-left):0;
    const data={day,month,left,since:old?.since||day,
      daily:(old?.day===day?old.daily:0)+delta,
      monthly:(old?.month===month?old.monthly:0)+delta};
    if(old?.left===left && old.day===day)return old;
    const saved=await store.setJSON('meter',data,record?{onlyIfMatch:record.etag}:{onlyIfNew:true});
    if(saved.modified)return data;
    // Never apply an older balance after a concurrent update.
    return await store.get('meter',{type:'json'});
  }
}
async function reserve(ids,phone){
  const locks=getStore({name:'reveal-guards',consistency:'strong'}), store=contacts();
  const held=[];
  try {
    for(const id of [...ids].sort()){
      const old=await locks.getWithMetadata(id,{type:'json'});
      if(old?.data?.until>Date.now())return 'A lookup is already in progress. Check saved contacts in a minute.';
      const result=await locks.setJSON(id,{until:Date.now()+60000},old?{onlyIfMatch:old.etag}:{onlyIfNew:true});
      if(!result.modified)return 'Another lookup started. Refresh the shared list.';
      held.push([id,result.etag]);
    }
    for(const id of ids){
      const p=await store.get(id,{type:'json'});
      if(!p?.id)continue;
      if(p.deletedAt){if(Date.now()-p.deletedAt<retention)return 'This contact is in Trash. Restore it instead.';continue}
      if(phone ? (p.phones?.length||p.req||p.noPhone) : (p.email||p.noEmail))return 'Contact already checked. Refresh the shared list before continuing.';
    }
    held.length=0;
    return '';
  }finally{
    await Promise.allSettled(held.filter(x=>x[1]).map(([id,etag])=>locks.setJSON(id,{until:0},{onlyIfMatch:etag})));
  }
}
const routes = {
  async 'POST companies'(b) {
    const name = String(b.name || '').trim().slice(0,120);
    if (name.length < 2) return json({error:'Enter a company name.'},400);
    const directory = b.confirmOneCredit === true;
    const query = {q_organization_name:name, page:1, per_page:directory ? 100 : 20};
    const r = directory ? await apollo('POST','/mixed_companies/search',query)
      : await apollo('POST','/accounts/search',null,query);
    if (r.status !== 200) return fail(r);
    const companies = [];
    for (const item of [...(r.data.organizations || []), ...(r.data.accounts || [])]) {
      const raw = item.primary_domain || item.domain || item.website_url || item.organization?.primary_domain;
      if (!raw || !item.name) continue;
      try {
        const domain = new URL('https://' + String(raw).replace(/^https?:\/\//i,'')).hostname.replace(/^www\./,'');
        if (domain.includes('.') && !companies.some(c=>c.domain===domain)) companies.push({name:item.name,domain});
      } catch {}
    }
    return json({companies});
  },

  async 'POST search'(b) {
    const domains = strings(b.domains, 20);
    if (!domains.length) return json({ error: 'Enter a company website.' }, 400);
    const q = { q_organization_domains_list: domains, per_page: 25, page: Math.min(500, Math.max(1, Number(b.page) || 1)) };
    const titles = strings(b.titles, 30), country = strings([b.country], 1);
    if (titles.length) q.person_titles = titles;
    if (country.length) q.person_locations = country;
    if (b.verified) q.contact_email_status = ['verified'];
    if (typeof b.q === 'string' && b.q.trim()) q.q_keywords = b.q.trim().slice(0, 200);
    const r = await apollo('POST', '/mixed_people/api_search', q);
    if (r.status !== 200) return fail(r);
    return json({ total: r.data.total_entries ?? r.data.pagination?.total_entries ?? 0, people: r.data.people || [] });
  },

  // Spends credits. The page always asks first.
  async 'POST reveal'(b) {
    const ids = strings(b.ids, 11);
    if (!ids.length || ids.length > 10 || !ids.every(i => ID.test(i))) return json({ error: 'Send 1 to 10 valid people.' }, 400);
    if(new Set(ids).size!==ids.length)return json({error:'Select each person only once.'},400);
    const block=await reserve(ids,b.phone===true);
    if(block)return json({error:block},409);
    const q = b.phone === true ? { reveal_phone_number: true, poll_only: true } : {};
    const r = await apollo('POST', '/people/bulk_match', q, { details: ids.map(id => ({ id })) });
    if (r.status !== 200) return fail(r);
    const pending = r.data.phone_enrichment?.status === 'pending';
    return json({
      matches: r.data.matches || [],
      phoneRequest: b.phone === true && pending ? String(r.data.request_id_str || '') : '',
    });
  },

  async 'POST phones'(b) {
    const id = String(b.request || '');
    if (!/^-?\d{1,20}$/.test(id)) return json({ error: 'That phone lookup is not valid.' }, 400);
    const r = await apollo('GET', `/webhook_result/${id}`);
    const code = `${r.data.error_details?.code || ''} ${r.data.error_code || ''}`;
    if (r.status === 404 && /pending/i.test(code)) return json({ state: 'pending' });
    if (r.status === 404 || r.status === 410) return json({ state: 'gone' });
    if (r.status !== 200) return fail(r);
    if (r.data.webhook_status === 'failed') return json({ state: 'failed' });
    if (!r.data.webhook_result) return json({ state: 'pending' });
    return json({ state: 'done', people: (r.data.webhook_result.people || []).map(p => ({
      id: p.id,
      phones: (p.phone_numbers || []).filter(x => x.sanitized_number).map(x => ({ n: String(x.sanitized_number), t: String(x.type_cd || ''), dnc: x.dnc_status_cd === 'found' })),
    })) });
  },

  async 'GET credits'() {
    const r = await apollo('GET', '/users/api_profile', { include_credit_usage: true });
    if(r.status!==200)return fail(r);
    const left=r.data.num_credits_remaining??null;
    if(left==null||!Number.isFinite(Number(left)))return json({left:null});
    try{return json(await usage(Number(left)))}catch{return json({left})}
  },

  async 'GET contacts'() {
    const store = contacts(), { blobs } = await store.list(), all = [];
    for (let i = 0; i < blobs.length; i += 25)
      all.push(...await Promise.all(blobs.slice(i, i + 25).map(x => store.get(x.key, { type: 'json' }))));
    return json({ contacts: all.filter(c=>c?.id && !c.deletedAt),
      trash: all.filter(c=>c?.id && c.deletedAt && Date.now()-c.deletedAt<retention)
        .map(({id,name,company,deletedAt})=>({id,name,company,expires:deletedAt+retention})) });
  },
  async 'DELETE contacts'(b) {
    return changeTrash(b,false);
  },
  async 'POST restore'(b) {
    return changeTrash(b,true);
  },
  async 'PUT contacts'(b) {
    if (!ID.test(b.id || '') || JSON.stringify(b).length > 20000) return json({ error: 'That contact is not valid.' }, 400);
    delete b.deletedAt;
    const store=contacts();
    const prev=await store.getWithMetadata(b.id,{type:'json'});
    if(prev?.data?.deletedAt && Date.now()-prev.data.deletedAt<retention)return json({error:'Restore this contact from Trash first.'},409);
    const result=await store.setJSON(b.id,b,prev?{onlyIfMatch:prev.etag}:{onlyIfNew:true});
    if(!result.modified)return json({error:'Contact changed. Refresh and try again.'},409);
    return json({ ok: true });
  },
};

export default async req => {
  const problem = setupProblem();
  if (problem) return json({ error: problem }, 500);
  if (!signedIn(req)) return json({ error: 'Sign in first.' }, 401);
  const run = routes[`${req.method} ${new URL(req.url).pathname.split('/').pop()}`];
  if (!run) return json({ error: 'Not found' }, 404);
  try {
    return await run(req.method === 'GET' ? {} : (await req.json().catch(() => null)) || {});
  } catch (e) {
    console.error(e);
    return json({ error: 'The server could not finish that request.' }, 502);
  }
};

export const config = { path: ['/api/restore', '/api/companies', '/api/search', '/api/reveal', '/api/phones', '/api/credits', '/api/contacts'] };
