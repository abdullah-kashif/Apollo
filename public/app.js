'use strict';
const $=i=>document.getElementById(i), PER=25, BATCH=10, PHONE=8; // Apollo API: 1 credit per match, 8 more per mobile found

// Appearance is a local preference. Password visibility always starts off.
function setAppearance(mode) {
  document.documentElement.dataset.theme = mode;
  document.querySelectorAll('[data-mode]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  });
}
let initialMode = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
try {
  const savedMode = localStorage.getItem('poc-appearance');
  if (savedMode === 'light' || savedMode === 'dark') initialMode = savedMode;
} catch {}
setAppearance(initialMode);
document.querySelectorAll('[data-mode]').forEach(button => {
  button.onclick = () => {
    setAppearance(button.dataset.mode);
    try { localStorage.setItem('poc-appearance', button.dataset.mode); } catch {}
  };
});
function showPassword(visible) {
  $('pw').type = visible ? 'text' : 'password';
  if (!$('eye')) return;
  $('eye').setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
  $('eye').title = $('eye').getAttribute('aria-label');
  $('eye').classList.toggle('revealed', visible);
}
if ($('eye')) $('eye').onclick = () => showPassword($('pw').type === 'password');
window.addEventListener('pagehide', () => showPassword(false));
const manualButton = $('manual-open');
if (manualButton) manualButton.onclick = () => {
  const manual = $('manual');
  manual.showModal();
  manual.scrollTop = 0;
};
const ROLES=[
 ['All roles',null],
 ['Supply chain and logistics',['supply chain manager','supply chain officer','logistics manager','logistics officer','logistics coordinator','supply chain specialist']],
 ['Import, export and freight',['import manager','export manager','import export officer','import export manager','air freight manager','sea freight manager','trade lane manager','customs agent','freight forwarding manager']],
 ['Sales and commercial',['sales manager','sales executive','commercial director','general manager commercial','business development manager','business development executive','account manager']],
 ['Regional and zonal',['regional manager','zonal manager','country manager','area manager','branch manager','district sales manager']],
 ['Operations and warehouse',['operations manager','warehouse manager','transport manager','general manager operations']],
 ['Leadership',['chief executive officer','managing director','general manager','director','chief operating officer']]];
const COUNTRIES='Pakistan,United Arab Emirates,Saudi Arabia,India,Bangladesh,Egypt,Kenya,Morocco,Malaysia,Oman,Kuwait,Bahrain,Qatar,Algeria,Ivory Coast,South Africa,Sri Lanka,China,Turkey,Singapore,United Kingdom,Germany,Italy,France,United States'.split(',');
let on=false,role=0,page=1,total=0,rows=[],tab='find',busy=false,seq=0,last='';
let unsaved=false;
const sel=new Map(), kept=new Map();
$('clist').innerHTML=COUNTRIES.map(c=>`<option value="${c}">`).join('');
const el=(t,p={},...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k.filter(x=>x!=null));return e};
const say=(t)=>{$('msg').hidden=!t;$('msg').textContent=t||''};
async function api(path,body,method='POST'){
 let r;
 try{r=await fetch('/api/'+path,{method,headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined})}
 catch(_){throw Object.assign(new Error('No connection to the site. Check your internet and try again.'),{unsure:true})}
 const d=await r.json().catch(()=>({}));
 if(r.status===401&&path!=='login'){lock();throw new Error('Your session ended. Sign in again.')}
 if(!r.ok)throw Object.assign(new Error(d.error||'Something went wrong ('+r.status+').'),{unsure:r.status>=500&&!(d.apollo>=400&&d.apollo<500)});
 return d;
}
const pid=p=>p.person_id||p.id;
const cleanDoms=()=>$('dom').value.split(/[,\s]+/).map(d=>d.trim().toLowerCase().replace(/^https?:\/\//,'').replace(/^www\./,'').replace(/[\/?#].*$/,'')).filter(Boolean);

function norm(p,country){
 const id=pid(p),k=kept.get(id)||{};
 return {id,name:k.name||p.name||[p.first_name,p.last_name||p.last_name_obfuscated].filter(Boolean).join(' '),title:k.title||p.title||'',
  company:k.company||p.organization_name||(p.organization&&p.organization.name)||'',website:k.website||cleanDoms()[0]||'',
  city:k.city||p.city||'',country:k.country||p.country||country||'',email:k.email||p.email||'',status:k.status||p.email_status||'',
  phones:k.phones||(p.phone_numbers||[]).filter(x=>x.sanitized_number).map(x=>({n:x.sanitized_number,t:x.type||'',dnc:x.dnc_status==='found'})),
  linkedin:k.linkedin||p.linkedin_url||'',hasPhone:p.has_direct_phone==='Yes',req:k.req||'',noEmail:!!k.noEmail,noPhone:!!k.noPhone};
}
// Suggest saved accounts while typing. Directory calls need a separate confirmation.
const companyInput=el('input',{type:'search',autocomplete:'off',placeholder:'e.g. ABC Company',id:'company-name'});
const findBox=el('div'), nameBox=el('label',{className:'f',htmlFor:'company-name'},'Company name',companyInput);
const directoryButton=el('button',{type:'button',textContent:'Search Apollo · 1 credit'});
const companyStatus=el('small',{role:'status'}), optionsBox=el('div');
findBox.style.cssText='display:flex;gap:8px 12px;align-items:end;flex-wrap:wrap;margin-bottom:12px';
nameBox.style.cssText='flex:1 1 280px;max-width:520px';
companyStatus.style.cssText='flex:1 1 220px;align-self:center';
optionsBox.style.cssText='flex:1 0 100%;max-height:240px;overflow:auto;display:grid;gap:4px';
findBox.id='company-lookup';
const domainLabel=$('dom').closest('label');
$('dom').setAttribute('form','filters');
findBox.append(nameBox,domainLabel,directoryButton,companyStatus,optionsBox);$('filters').before(findBox);
const normalizeCompany=value=>value.toLowerCase().replace(/[.,()]/g,' ').replace(/\s+/g,' ').trim().replace(/(?:^| )(?:pvt|private|ltd|limited|inc|llc|plc|corp|corporation)(?: (?:ltd|limited))?$/,'').trim();
const companyCache=new Map();let companySeq=0,companyTimer;
function clearCompany(){
 clearTimeout(companyTimer);companySeq++;optionsBox.replaceChildren();directoryButton.disabled=true;
 companyStatus.textContent='Saved matches are free.';
}
clearCompany();
$('dom').addEventListener('input',()=>{companyInput.value='';clearCompany()});
function showCompanies(items,key){
 optionsBox.replaceChildren();
 const score=c=>normalizeCompany(c.name)===key?0:normalizeCompany(c.name).startsWith(key)?1:2;
 for(const c of [...items].sort((a,b)=>score(a)-score(b))){
  const button=el('button',{type:'button',textContent:c.name+' · '+c.domain});
  button.style.cssText='text-align:left;overflow-wrap:anywhere';
  button.onclick=()=>{
   clearCompany();companyInput.value=c.name;$('dom').value=c.domain;
   companyStatus.textContent='Selected '+c.domain;resetJobs();search();
  };
  optionsBox.append(button);
 }
}
async function findCompanies(paid=false){
 const key=normalizeCompany(companyInput.value), id=++companySeq;
 if(key.length<2||!on)return;
 const cacheKey=(paid?'directory:':'saved:')+key;
 if(paid&&!companyCache.has(cacheKey)){
  if(!await ask('Search Apollo?', 'Search one page for “'+key+'”? This uses 1 Apollo credit.', 'Use 1 credit')||id!==companySeq){if(id===companySeq)findCompanies();return;}
 }
 directoryButton.disabled=paid;companyStatus.textContent='Finding companies…';
 try{
  if(!companyCache.has(cacheKey)){
   const result=await api('companies',{name:key,confirmOneCredit:paid});
   companyCache.set(cacheKey,result.companies||[]);if(paid)credits();
  }
  if(id!==companySeq)return;
  const items=companyCache.get(cacheKey);
  showCompanies(items,key);
  companyStatus.textContent=items.length?'Select a company to search its contacts.':paid?'No matches with a website. Try a shorter name.':'No saved matches. Enter a website or search Apollo.';
 }catch(e){if(id===companySeq)companyStatus.textContent=e.message}
 finally{if(id===companySeq)directoryButton.disabled=false}
}
companyInput.oninput=()=>{
 clearCompany();if(normalizeCompany(companyInput.value).length<2)return;
 directoryButton.disabled=false;companyStatus.textContent='Checking saved companies…';
 companyTimer=setTimeout(()=>findCompanies(),450);
};
companyInput.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();clearTimeout(companyTimer);findCompanies()}if(e.key==='Escape')optionsBox.replaceChildren()};
directoryButton.onclick=()=>{clearTimeout(companyTimer);findCompanies(true)};

// Discover job titles from company searches without revealing contact data.
const jobPanel=el('div'), jobSelect=el('select',{id:'designation'}),
 jobMore=el('button',{type:'button',textContent:'Load titles'}),
 jobInfo=el('small',{role:'status'});
jobPanel.style.cssText='display:flex;align-items:end;flex-wrap:wrap;gap:8px 12px;margin-top:14px';
const jobLabel=el('label',{className:'f',htmlFor:'designation'},'Designation',jobSelect);
jobLabel.style.cssText='flex:1 1 250px;max-width:520px;width:100%';
jobSelect.style.cssText='width:100%;font-size:16px;color:var(--ink);text-overflow:ellipsis';
jobInfo.style.cssText='flex:1 1 220px;align-self:center';
jobPanel.id='job-tools';
jobPanel.append(jobLabel,jobMore,jobInfo);
$('filters').after(jobPanel);
let jobKey='',jobPage=1,jobSeq=0;
const jobNames=new Map();
function resetJobs(){
 const key=cleanDoms().join(',');
 if(key===jobKey && jobSelect.options.length)return;
 jobKey=key;jobSeq++;jobPage=1;jobNames.clear();
 jobSelect.replaceChildren(new Option('All designations',''));
 jobMore.hidden=false;jobMore.disabled=!key;jobMore.textContent='Load titles';
 jobInfo.textContent=key?'Load job titles for this company.':'Enter a company website.';
}
function addJobs(people){
 const selected=jobSelect.value;
 for(const person of people){
  const name=typeof person.title==='string'?person.title.trim():'';
  if(name && !jobNames.has(name.toLowerCase()))jobNames.set(name.toLowerCase(),name);
 }
 jobSelect.replaceChildren(new Option('All designations',''),...[...jobNames.values()].sort((a,b)=>a.localeCompare(b)).map(name=>new Option(name,name)));
 jobSelect.value=selected;
}
async function loadJobs(){
 resetJobs();if(!on||!jobKey||jobMore.disabled||jobMore.hidden)return;
 const id=++jobSeq,domains=cleanDoms();jobMore.disabled=true;
 try{
  for(let i=0;i<4;i++){
   jobInfo.textContent='Loading company titles…';
   const r=await api('search',{domains,page:jobPage});
   if(id!==jobSeq)return;
   const people=r.people||[];addJobs(people);
   const done=people.length<PER || (r.total>0 && jobPage*PER>=r.total);
   jobMore.hidden=done||jobPage>=500;
   jobInfo.textContent=jobNames.size+' distinct titles found'+(!done&&jobMore.hidden?' · Search limit reached':'');
   jobMore.textContent='Load more';jobPage++;
   if(jobMore.hidden||i===0&&jobPage===2)break;
  }
 }catch(e){if(id===jobSeq)jobInfo.textContent=e.message}
 finally{if(id===jobSeq)jobMore.disabled=false}
}
$('dom').addEventListener('input',resetJobs);
$('dom').addEventListener('change',()=>{resetJobs();if(jobPage===1)loadJobs()});
jobMore.onclick=loadJobs;
jobSelect.onchange=()=>{role=0;chips();search()};
resetJobs();
async function search(p=1){
 resetJobs();if(jobPage===1)loadJobs();
 if(!on)return;
 const doms=cleanDoms(); if(!doms.length){say('Select a company or enter a website, such as example.com.');return}
 const my=++seq,country=$('ctry').value.trim(); page=p;
 say('');$('count').textContent='Searching Apollo\u2026';$('search').disabled=true;
 try{
  const r=await api('search',{q:$('q').value,domains:doms,country,titles:jobSelect.value?[jobSelect.value]:ROLES[role][1]||[],verified:$('ver').checked,page:p});
  if(my!==seq)return;
  if(!busy)await syncContacts();
  if(my!==seq)return;
  updateRecent(doms.join(', '));
  if(jobKey===doms.join(','))addJobs(r.people||[]);
  total=r.total||0;rows=(r.people||[]).map(x=>norm(x,country));last='';
 }catch(e){if(my!==seq)return;rows=[];total=0;last='failed';say(e.message)}
 finally{if(my===seq)$('search').disabled=false}
 draw();
}
// Browser-local search history. Only store domains, never contact information.
const recentKey='poc-domains-v1';
let recent=[];
try { recent=JSON.parse(localStorage.getItem(recentKey)||'[]').filter(x=>typeof x==='string').slice(0,10); } catch {}
const historySelect=el('select',{ariaLabel:'Recent company searches'});
const forget=el('button',{type:'button',textContent:'Clear history'});
const historyLine=el('section',{className:'history-line'},historySelect,forget);
findBox.after(historyLine);
function updateRecent(domain){
 if(domain)recent=[domain,...recent.filter(x=>x!==domain)].slice(0,10);
 historyLine.hidden=!recent.length;
 historySelect.replaceChildren(new Option('Recent companies',''),...recent.map(x=>new Option(x,x)));
 try{localStorage.setItem(recentKey,JSON.stringify(recent))}catch{}
}
forget.onclick=()=>{recent=[];updateRecent()};
historySelect.onchange=()=>{
 if(!historySelect.value)return;
 $('dom').value=historySelect.value;companyInput.value='';clearCompany();
 $('q').value='';$('ctry').value='';role=0;chips();resetJobs();jobSelect.value='';historySelect.value='';search();
};
updateRecent();
const meter=el('dialog',{className:'credit-meter',ariaLabel:'Credit usage'});
const meterBody=el('section'),meterNote=el('p',{className:'soft'});
const meterClose=el('button',{type:'button',textContent:'Close',onclick:()=>meter.close()});
meter.append(el('h2',{textContent:'Credit usage'}),meterBody,meterNote,meterClose);
$('app').append(meter);
const meterButton=el('button',{type:'button',className:'meter-button',ariaLabel:'View credit usage'});
const oldCredit=$('credits').parentElement;oldCredit.replaceWith(meterButton);meterButton.append(oldCredit);
meterButton.onclick=()=>{meter.showModal();credits()};
async function credits(){
 try{
  const r=await api('credits',null,'GET');
  const fmt=x=>x==null?'—':Number(x).toLocaleString('en-US');
  meterButton.querySelector('#credits').textContent=fmt(r.left);
  meterBody.replaceChildren(...[['Remaining',r.left],['Used today',r.daily],['Used this month',r.monthly]].map(([label,n])=>el('article',{},el('small',{textContent:label}),el('strong',{textContent:fmt(n)}))));
  meterNote.textContent=r.since?'Estimated from drops in the shared Apollo balance since '+r.since+'. Pakistan time. Includes other account activity and counts changes when seen.':'Usage data unavailable. Try again later.';
 }catch{meterNote.textContent='Could not refresh the balance. Close and reopen to retry.'}
}
async function syncContacts(){
 const data=await api('contacts',null,'GET');
 if(!on)return;
 const latest=new Map(data.contacts.map(p=>[p.id,p]));
 const gone=new Set([...kept.keys()].filter(id=>!latest.has(id)&&!unsaved));
 for(const id of gone){kept.delete(id);sel.delete(id)}
 for(const [id,p] of latest){kept.set(id,p);if(sel.has(id))sel.set(id,p)}
 rows=rows.filter(p=>!gone.has(p.id)).map(p=>latest.get(p.id)||p);
}
let syncing=false;
async function refreshShared(){
 if(syncing||busy||!on||document.hidden||document.querySelector('dialog[open]'))return;
 syncing=true;
 try{const before=JSON.stringify([...kept.values()]);await syncContacts();if(!busy&&before!==JSON.stringify([...kept.values()]))draw()}catch{}finally{syncing=false}
}
window.addEventListener('focus',refreshShared);
setInterval(refreshShared,60000);
// Match the six visible columns. Keep empty cells so Excel never shifts values.
function excelRow(p){
 const numbers=(p.phones||[]).map(x=>x.n+(x.dnc?' (Do Not Call)':'')).join(' / ');
 return [p.company,[p.city,p.country].filter(Boolean).join(', '),p.name,p.title,p.email,numbers]
  .map(value=>String(value??'').replace(/[\t\r\n]+/g,' ').trim());
}
async function copyRows(people,button){
 if(!people.length)return;
 const data=people.map(excelRow);
 const safe=v=>/^[=+@-]/.test(v)&&!/^\+?[0-9 ()-]+$/.test(v)?"'"+v:v;
 const text=data.map(row=>row.map(safe).join('\t')).join('\r\n');
 try{
  if(window.ClipboardItem&&navigator.clipboard.write){
   const table=document.createElement('table');
   for(const row of data){
    const tr=table.insertRow();
    for(const v of row){const cell=tr.insertCell();cell.setAttribute('style','mso-number-format:"\\@";white-space:nowrap');cell.textContent=safe(v)}
   }
   await navigator.clipboard.write([new ClipboardItem({'text/plain':new Blob([text],{type:'text/plain'}),'text/html':new Blob([table.outerHTML],{type:'text/html'})})]);
  }else await navigator.clipboard.writeText(text);
  const previous=button.innerHTML;
  button.textContent='✓';button.disabled=true;
  setTimeout(()=>{button.innerHTML=previous;button.disabled=false},1300);
  say(people.length+' '+(people.length===1?'row':'rows')+' copied. Paste into Excel.');
 }catch{say('Allow clipboard access or use Download Excel.')}
}
function rowIcon(p){
 const icon=el('button',{type:'button',className:'row-copy',title:'Copy row for Excel',ariaLabel:'Copy row for Excel'});
 icon.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h1"/></svg>';
 icon.onclick=()=>copyRows([p],icon);return icon;
}
const copyMany=el('button',{type:'button',className:'go',textContent:'Copy selected rows',hidden:true,id:'copy-many'});
copyMany.onclick=()=>copyRows(list().filter(p=>sel.has(p.id)),copyMany);
function copier(label,value){
 if(tab==='saved')return null;
 const button=el('button',{type:'button',className:'copy-action',textContent:label,title:label});
 button.onclick=async()=>{
  try{await navigator.clipboard.writeText(value);button.textContent='Copied';setTimeout(()=>button.textContent=label,1400)}
  catch{say('Copy unavailable. Select the text and copy it manually.')}
 };
 return button;
}
function fullContact(p){
 return [p.name,p.title,p.company,[p.city,p.country].filter(Boolean).join(', '),p.email,...(p.phones||[]).map(x=>x.n+(x.dnc?' (Do Not Call)':'')),p.website,p.linkedin].filter(Boolean).join('\n');
}
function phoneAction(x){
 const digits=String(x.n).replace(/[^0-9+]/g,'');
 const text=x.n+(x.t?' ('+x.t.replace(/_/g,' ')+')':'');
 const link=!x.dnc&&/^\+?\d{5,16}$/.test(digits)?el('a',{href:'tel:'+digits,textContent:text}):el('span',{textContent:text});
 return el('section',{className:'contact-action'},link,copier('Copy phone',x.n));
}
const list=()=>{if(tab==='find')return rows;const q=$('sq').value.trim().toLowerCase();
 return [...kept.values()].filter(p=>!q||[p.name,p.title,p.company,p.city,p.country,p.email].join(' ').toLowerCase().includes(q)).sort((a,b)=>a.name.localeCompare(b.name))};
function mailCell(p){
 if(p.email)return el('td',{},el('section',{className:'contact-action'},el('a',{textContent:p.email,href:'mailto:'+encodeURIComponent(p.email).replace('%40','@')}),copier('Copy email',p.email)),p.status==='verified'?el('span',{className:'ok',textContent:'Verified'}):el('span',{className:'bad',textContent:'Not verified'}));
 if(p.noEmail)return el('td',{},el('span',{className:'soft',textContent:'None found'}));
 return el('td',{},el('button',{textContent:'Reveal, 1 credit',disabled:busy||!on,onclick:()=>reveal([p],false)}));
}
function phoneCell(p){
 if(p.phones&&p.phones.length)return el('td',{},...p.phones.flatMap(x=>[phoneAction(x),x.dnc?el('span',{className:'bad',textContent:'Do Not Call list: check the rules before dialing'}):null]));
 if(p.req)return el('td',{},el('button',{textContent:'Check for result',disabled:busy||!on,onclick:()=>poll(p.req,[p.id])}));
 if(p.noPhone)return el('td',{},el('span',{className:'soft',textContent:'None found'}));
 return el('td',{},el('button',{textContent:`Reveal, up to ${1+PHONE} credits`,disabled:busy||!on,onclick:()=>reveal([p],true)}),el('small',{style:'display:block',textContent:p.hasPhone?'Phone on file':'Phone may exist'}));
}
function draw(){
 const L=list();
 $('nsaved').textContent=kept.size;
 $('rows').replaceChildren(...L.map(p=>{
  const c=el('input',{type:'checkbox',checked:sel.has(p.id),ariaLabel:'Select '+p.name,onchange:()=>{c.checked?sel.set(p.id,p):sel.delete(p.id);bar()}});
  const nm=el('td',{},el('b',{textContent:p.name||'Unnamed'}));
  if(/^https?:\/\/([a-z]+\.)?linkedin\.com\//i.test(p.linkedin))nm.append(el('br'),el('a',{href:p.linkedin.replace(/^http:/,'https:'),textContent:'LinkedIn',target:'_blank',rel:'noopener'}));
  if(tab==='find')nm.append(copier('Copy contact',fullContact(p)));
  const tr=el('tr',{},el('td',{},c,tab==='saved'?rowIcon(p):null),nm,el('td',{textContent:p.title||'Not listed'}),el('td',{textContent:p.company}),
   el('td',{textContent:[p.city,p.country].filter(Boolean).join(', ')||'Shown after reveal'}),mailCell(p),phoneCell(p));
  const companyFirst = $('rows').closest('table').classList.contains('company-first');
  if(companyFirst) {
    const [,name,title,company,location]=tr.cells;
    tr.insertBefore(company,name);
    tr.insertBefore(location,name);
  }
  const labels=companyFirst ? ['Select','Company','Location','Name','Job title','Email','Phone'] : ['Select','Name','Job title','Company','Location','Email','Phone'];
  labels.forEach((h,i)=>tr.cells[i].dataset.l=h);
  return tr}));
 if(tab==='find'){
  const a=(page-1)*PER+1;
  $('count').textContent=!on?'':last?'':total?`${total.toLocaleString('en-US')} people found, showing ${a} to ${a+rows.length-1}`:'No one matches. Try another word, clear the country, or turn off Verified email only.';
  $('pager').hidden=total<=PER;$('pg').textContent=`Page ${page} of ${Math.max(1,Math.ceil(total/PER))}`;
  $('prev').disabled=page<2;$('next').disabled=page*PER>=total;
 }else{$('pager').hidden=true;$('count').textContent=kept.size?`${L.length} of ${kept.size} revealed contacts`:'Nothing revealed yet. Reveal an email or phone under Find people and it stays here.'}
 $('xls').disabled=!L.length;bar();
}
const trashButton=el('button',{type:'button',textContent:'Trash'});
$('xls').after(trashButton);
const trashDialog=el('dialog',{ariaLabel:'Trash'}),trashList=el('section'),trashNote=el('p',{role:'status'});
trashDialog.style.cssText='width:560px;max-width:calc(100vw - 24px);max-height:85vh';
const closeTrash=el('button',{textContent:'Close',type:'button',onclick:()=>trashDialog.close()});
trashDialog.append(el('h2',{textContent:'Trash'}),closeTrash,trashNote,trashList);
$('app').append(trashDialog);
async function updateTrash(){
 const data=await api('contacts',null,'GET');
 kept.clear();data.contacts.forEach(p=>kept.set(p.id,p));sel.clear();draw();
 const items=data.trash||[];trashList.replaceChildren();
 trashNote.textContent=items.length?'Restore a contact within 30 days to bring it back for everyone.':'Trash is empty. Deleted contacts stay here for 30 days.';
 for(const p of items){
  const restore=el('button',{type:'button',textContent:'Restore'});
  const entry=el('article',{},el('strong',{textContent:[p.name,p.company].filter(Boolean).join(' · ')||'Unnamed'}),el('small',{textContent:'Recover before '+new Date(p.expires).toLocaleString()}),restore);
  entry.style.cssText='display:grid;gap:6px;padding:14px 0;border-top:1px solid var(--line)';
  trashList.append(entry);
  restore.onclick=async()=>{
   restore.disabled=true;
   try{
    const r=await api('restore',{ids:[p.id]});
    $('sq').value='';await updateTrash();
    if(r.restored.includes(p.id)){trashDialog.close();say('Contact restored to Revealed contacts for everyone.')}
    else trashNote.textContent='This contact expired or changed. Check the shared list.';
   }catch(e){restore.disabled=false;trashNote.textContent=e.message}
  };
 }
}
trashButton.onclick=async()=>{
 if(busy)return;
 trashList.replaceChildren();trashNote.textContent='Loading…';trashDialog.showModal();
 try{await updateTrash()}catch(e){trashNote.textContent=e.message}
};
const removeSelected=el('button',{type:'button',textContent:'Delete selected',hidden:true});
removeSelected.style.cssText='background:#ac2525;color:white;border-color:#ac2525;grid-column:1/-1';
$('bar').firstElementChild.append(copyMany,removeSelected);
const selectMatches=el('button',{type:'button',hidden:true});
$('xls').before(selectMatches);
selectMatches.onclick=()=>{if(busy)return;sel.clear();for(const p of list())sel.set(p.id,p);draw()};
removeSelected.onclick=async()=>{
 if(!on||busy||tab!=='saved')return;
 const chosen=list().filter(p=>sel.has(p.id));
 if(!chosen.length)return;
 const label=chosen.length===1?'1 contact':chosen.length+' contacts';
 const detail=chosen.length===kept.size?'This is the entire saved list. ':'';
 const names=chosen.slice(0,3).map(p=>p.name||'Unnamed').join(', ')+(chosen.length>3?' and '+(chosen.length-3)+' more':'');
 const confirmed=await ask('Are you sure?',detail+'Delete '+label+' from Revealed contacts for ALL users? You can restore them from Trash for 30 days. After that, they cannot be recovered. Deleting will not refund credits. Selected: '+names+'. Choose Cancel to keep them.', 'Move to Trash');
 if(!confirmed||busy||!on||tab!=='saved')return;
 busy=true;draw();let removed=0;
 try{
  for(let i=0;i<chosen.length;i+=25){
   const ids=chosen.slice(i,i+25).map(p=>p.id);
   const result=await api('contacts',{ids},'DELETE');
   for(const id of result.deleted){kept.delete(id);sel.delete(id);removed++}
   rows=rows.filter(p=>!result.deleted.includes(p.id));
  }
  say(removed===chosen.length?'Moved '+label+' to Trash for 30 days.':'Deleted '+removed+' of '+chosen.length+'. Refresh to check the list.');
 }catch{say('Could not confirm all deletions. Refresh to check the shared list.')}
 finally{busy=false;draw()}
};
function bar(){
 const L=list();$('all').checked=L.length>0&&L.every(p=>sel.has(p.id));
 $('bar').hidden=!sel.size;$('nsel').textContent=sel.size+' selected';
 const v=[...sel.values()],e=v.filter(needMail),f=v.filter(needPhone);
 const saved=tab==='saved';
 selectMatches.hidden=!saved||!L.length;
 selectMatches.textContent=($('sq').value.trim()?'Select matches':'Select all')+' ('+L.length+')';
 selectMatches.disabled=busy;trashButton.disabled=busy;
 copyMany.hidden=!saved||!sel.size;
 removeSelected.hidden=!saved||!sel.size;removeSelected.disabled=busy||!on;
 $('be').hidden=saved&&!e.length;$('bp').hidden=saved&&!(e.length||f.length);
 $('be').textContent=`Reveal ${e.length} emails, up to ${e.length} credits`;$('bp').textContent=`Reveal emails and phones, up to ${cost(v)} credits`;
 $('be').disabled=busy||!on||!e.length;$('bp').disabled=busy||!on||!(e.length||f.length);
}
const cur=p=>({...p,...(kept.get(p.id)||{})});
const needMail=p=>{p=cur(p);return !p.email&&!p.noEmail};
const needPhone=p=>{p=cur(p);return !(p.phones&&p.phones.length)&&!p.req&&!p.noPhone};
const cost=v=>v.filter(needPhone).length*(1+PHONE)+v.filter(p=>!needPhone(p)&&needMail(p)).length;
const ask=(t,b,action='Spend credits')=>new Promise(r=>{$('yes').textContent=action;$('dt').textContent=t;$('db').textContent=b;const d=$('dlg');d.style.textAlign=action==='Sign out'?'center':'';d.querySelector('div').style.justifyContent=action==='Sign out'?'center':'';let a=false;
 $('yes').onclick=()=>{a=true;d.close()};$('no').onclick=()=>d.close();d.onclose=()=>r(a);d.showModal();$('no').focus()});
async function keep(p){kept.set(p.id,p);rows=rows.map(x=>x.id===p.id?{...x,...p}:x);if(sel.has(p.id))sel.set(p.id,p);
 try{await api('contacts',p,'PUT')}catch(_){unsaved=true}}
async function reveal(v,phone){
 if(busy)return;
 busy=true;
 try{await syncContacts()}catch{say('Could not verify saved contacts. Please retry.');return}finally{busy=false;draw()}
 v=v.map(cur).filter(p=>phone?(needPhone(p)||needMail(p)):needMail(p));
 if(!v.length){say('Already checked. No credits spent.');return}
 if(v.length>50){say('Select 50 people or fewer for one reveal.');return}
 const max=phone?cost(v):v.length, n=v.length===1?v[0].name:v.length+' people';
 const abroad=v.filter(p=>p.country&&p.country!=='Pakistan').length,unknown=v.filter(p=>!p.country).length;
 const ok=await ask(phone?`Reveal email and phone for ${n}?`:`Reveal email for ${n}?`,
  `This uses up to ${max} Apollo credits${phone?`: 1 per person matched, plus ${PHONE} for each mobile found`:', 1 per person matched'}. There is no charge where nothing is found. Spent credits can\u2019t be undone.`+(abroad?` ${abroad} of them ${abroad===1?'is':'are'} outside Pakistan.`:'')+(unknown?` The country shows after the reveal for ${unknown===1&&v.length===1?'this person':unknown}.`:''));
 if(!ok)return;
 busy=true;draw();say('Asking Apollo\u2026');let got=0,wait=[],stop='';
 const A=phone?v.filter(needPhone):[],B=v.filter(p=>!A.includes(p));
 for(const [grp,ph] of [[A,true],[B,false]])for(let i=0;i<grp.length&&!stop;i+=BATCH){
  const g=grp.slice(i,i+BATCH);
  try{
   const o=await api('reveal',{ids:g.map(p=>p.id),phone:ph}),m=o.matches||[],rq=o.phoneRequest||'';
   for(let j=0;j<g.length;j++){
    const p=cur(g[j]),x=m.find(y=>y&&y.id===p.id)||(m[j]&&!g.some(q=>q.id===m[j].id)?m[j]:null);
    if(!x){await keep({...p,noEmail:!p.email,noPhone:ph||p.noPhone});continue}
    got++;const og=x.organization||{};
    await keep({...p,name:x.name||p.name,title:x.title||p.title,city:x.city||p.city,country:x.country||p.country,company:og.name||p.company,website:og.primary_domain||p.website,
     email:x.email||p.email||'',status:x.email?(x.email_status||''):p.status,noEmail:!(x.email||p.email),linkedin:x.linkedin_url||p.linkedin||'',req:ph?rq:(p.req||''),noPhone:ph?!rq:!!p.noPhone});
   }
   if(rq)wait.push([rq,g.map(p=>p.id)]);
  }catch(e){stop=e.message+(e.unsure?' Apollo may still have charged credits, so check your balance before trying again.':'')}
 }
 busy=false;sel.clear();draw();credits();
 say(stop||`${got} of ${v.length} matched and saved under Revealed contacts.`+(wait.length?' Phone numbers can take a few minutes.':'')+(unsaved?' Some could not be stored on the site, so download the Excel file before you close this page.':''));
 if(!stop)for(const [q,ids] of wait)await poll(q,ids);
}
async function poll(rq,ids){
 if(busy)return;busy=true;draw();say('Waiting for phone numbers from Apollo\u2026');let note='';
 for(let t=0;t<12&&!note;t++){
  await new Promise(r=>setTimeout(r,t?10000:3000));
  try{
   const o=await api('phones',{request:rq});
   if(o.state==='pending')continue;
   let n=0;
   for(const id of ids){const p=kept.get(id);if(!p)continue;
    const f=((o.people||[]).find(x=>x.id===id)||{}).phones||[],u=[...new Map(f.map(a=>[a.n,a])).values()];if(u.length)n++;
    await keep({...p,phones:u,req:'',noPhone:!u.length&&o.state==='done'})}
   note=o.state==='failed'?'Apollo could not complete the phone lookup.':o.state==='gone'?'That phone lookup is no longer available.':`Phones found for ${n} of ${ids.length}.`;
  }catch(e){note=e.message}
 }
 busy=false;draw();credits();say(note||'Apollo is still looking. Use Check for result in a few minutes.');
}
function excel(){
 const L=list(),H=['Company','City','Country','Website','POC Name','POC Title','Email','Phone'];
 const D=L.flatMap(p=>(p.phones&&p.phones.length?p.phones:[{n:''}]).map(x=>[p.company,p.city,p.country,p.website,p.name,p.title,p.email,x.n+(x.dnc?' (Do Not Call)':'')]));
 if(!window.XLSX){say('The Excel library is still loading. Try again in a moment.');return}
 const ws=XLSX.utils.aoa_to_sheet([H,...D]);ws['!cols']=[24,16,18,24,26,34,36,22].map(w=>({wch:w}));
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'POCs');
 const a=el('a',{download:'POC list.xlsx',href:URL.createObjectURL(new Blob([XLSX.write(wb,{type:'array',bookType:'xlsx'})]))});
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
function show(t){tab=t;$('find').hidden=t!=='find';$('savedbar').hidden=t==='find';$('t-find').ariaSelected=t==='find';$('t-saved').ariaSelected=t!=='find';sel.clear();draw()}
const chips=()=>$('roles').replaceChildren(...ROLES.map((r,i)=>el('button',{type:'button',textContent:r[0],ariaPressed:String(i===role),onclick:()=>{jobSelect.value='';role=i;chips();search()}})));
$('filters').onsubmit=e=>{e.preventDefault();search()};
$('ctry').onchange=$('ver').onchange=()=>search();
$('prev').onclick=()=>search(page-1);$('next').onclick=()=>search(page+1);
$('all').onchange=e=>{list().forEach(p=>e.target.checked?sel.set(p.id,p):sel.delete(p.id));draw()};
$('clear').onclick=()=>{sel.clear();draw()};
$('be').onclick=()=>reveal([...sel.values()],false);$('bp').onclick=()=>reveal([...sel.values()],true);
$('t-find').onclick=()=>show('find');$('t-saved').onclick=()=>{show('saved');refreshShared()};$('sq').oninput=()=>{sel.clear();draw()};$('xls').onclick=excel;
function lock(){showPassword(false);on=false;$('app').hidden=true;$('login').hidden=false;$('pw').focus()}
async function enter(){
 const r=await api('contacts',null,'GET');
 kept.clear();r.contacts.forEach(c=>kept.set(c.id,c));
 on=true;$('login').hidden=true;$('app').hidden=false;$('lmsg').textContent='';chips();if(cleanDoms().length)await search();else{last='idle';draw()}credits();
}
$('login').onsubmit=async e=>{e.preventDefault();$('lmsg').textContent='';
 showPassword(false);try{await api('login',{password:$('pw').value});$('pw').value='';await enter()}catch(x){$('lmsg').textContent=x.message}};
$('out').onclick=async()=>{
 if(!await ask('Sign out?', 'Are you sure you want to sign out?', 'Sign out')) return;
 try { await api('login',null,'DELETE'); }
 catch { alert('Could not sign out. Please try again.'); return; }
 kept.clear();rows=[];location.reload();
};
enter().catch(e=>{lock();if(!/Sign in|session/.test(e.message))$('lmsg').textContent=e.message});
