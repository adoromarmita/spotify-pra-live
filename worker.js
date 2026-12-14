import {cover} from './art.js';
let coverBytes;
// Leva a autenticação e a consulta ao Spotify para fora do navegador.
const accounts = 'https://accounts.spotify.com';
const api = 'https://api.spotify.com/v1';
const enc = new TextEncoder();
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '');
const un64 = text => Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0));
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const hash = async text => b64(await crypto.subtle.digest('SHA-256', enc.encode(text)));
const equal = (a,b) => {
  if(typeof a!=='string'||typeof b!=='string')return false;
  const x=enc.encode(a), y=enc.encode(b);
  return x.length===y.length && crypto.subtle.timingSafeEqual(x,y);
};
const minute=60000;
const denied=()=>reply('Acesso recusado.',403);
const waitFor=until=>new Response('Muitas tentativas. Aguarde e tente novamente.',{
  status:429,headers:{'Retry-After':String(Math.max(1,Math.ceil((until-Date.now())/1000)))}
});
// Limite curto por instância. O bloqueio de login também persiste no Studio.
const bursts=new Map();
let burstSalt;
function throttle(table,id,limit,windowMs=minute) {
  const now=Date.now();
  let row=table.get(id);
  if(!row||row.until<=now){
    if(table.size>=2048)table.delete(table.keys().next().value);
    row={until:now+windowMs,count:0};
    table.set(id,row);
  }
  return ++row.count>limit?waitFor(row.until):null;
}
function source(req){return req.headers.get('CF-Connecting-IP')||'local';}
async function ingress(req,url,obs) {
  const {method,headers}=req,p=url.pathname;
  if(method!=='GET'&&method!=='POST')return new Response(null,{status:405,headers:{Allow:'GET, POST'}});
  if(req.url.length>8192)return reply('Endereço muito longo.',414);
  if(method==='GET'&&obs)return null;
  const route=p.replace(/^\/amigos\/[A-Za-z0-9_-]{43}(?=\/|$)/,'')||'/';
  const guest=route!==p;
  if(guest){
    const allowed=method==='GET'?['/','/entrar','/widget.js','/api/widget','/api/preview']:['/logout'];
    if(!allowed.includes(route))return reply('Página inexistente.',404);
  }
  const isApi=route.startsWith('/api/');
  const site=headers.get('Sec-Fetch-Site');
  if((method==='POST'||isApi)&&site&&site!=='same-origin'&&site!=='none')return denied();
  if(method==='POST'){
    if(headers.get('Origin')!==url.origin)return denied();
    if(!['/api/league','/login','/authorize','/api/friends','/api/security','/disconnect','/rotate','/logout'].includes(route))return reply('Página inexistente.',404);
    const limit=route==='/login'?512:route==='/api/league'||route==='/api/friends'||route==='/api/security'?2048:0;
    const type=headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
    if(limit&&type!==(route==='/login'?'application/x-www-form-urlencoded':'application/json'))return reply('Formato inválido.',415);
    if(headers.has('Content-Encoding')||Number(headers.get('Content-Length'))>limit)return reply('Corpo inválido.',413);
  }
  if((p==='/api/track'||p==='/api/rank')&&!/^Bearer [A-Za-z0-9_-]{43}$/.test(headers.get('Authorization')||''))return denied();
  if(!guest&&method==='GET'&&!['/','/callback','/admin.js','/api/admin','/api/preview','/api/track','/api/rank','/api/access'].includes(p))return reply('Página inexistente.',404);
  const lane=route==='/api/track'||route==='/api/preview'?'play':method==='POST'||route==='/entrar'||route==='/callback'?'auth':'read';
  burstSalt ??= random();
  return throttle(bursts,lane+':'+(await hash(burstSalt+source(req))).slice(0,22),{play:480,auth:40,read:150}[lane]);
}
// Lê o corpo antes da seção serializada, inclusive quando não há Content-Length.
async function bounded(req,url) {
  if(req.method!=='POST'||!req.body)return req;
  const max=url.pathname==='/login'?512:['/api/league','/api/friends','/api/security'].includes(url.pathname)?2048:0;
  const reader=req.body.getReader(), bytes=new Uint8Array(max);
  let n=0,expired=false;
  const timer=setTimeout(()=>{expired=true;reader.cancel().catch(()=>{});},5000);
  try {
    for(;;){
      const {value,done}=await reader.read();
      if(expired)return null;
      if(done)break;
      if(n+value.byteLength>max){reader.cancel().catch(()=>{});return null;}
      bytes.set(value,n);n+=value.byteLength;
    }
  }finally{clearTimeout(timer);}
  const headers=new Headers(req.headers);
  headers.delete('Content-Length');
  // Deixe o navegador receber o cookie de sessão antes de seguir o redirecionamento.
  return new Request(url.href,{method:'POST',headers,body:n?bytes.slice(0,n):null,redirect:'manual'});
}
const json = value => Response.json(value);
const reply = (message, status = 400) => new Response(message, {status});
const redirect = (to, cookie) => new Response(null, {status:303, headers: cookie ? {Location:to, 'Set-Cookie':cookie} : {Location:to}});
const cookieName = '__Host-studio';
const cookie = (value, age) => cookieName+'='+value+'; Max-Age='+age+'; Path=/; Secure; HttpOnly; SameSite=Lax';
function pagesURL(env) {
  try {
    const url = new URL(env.PAGES_URL);
    if (url.protocol === 'https:' && url.hostname.endsWith('.github.io') && !url.username && !url.password && !url.port && !url.search && !url.hash) {
      return url.href.replace(/\/?$/, '/');
    }
  } catch {}
  return '';
}
function secure(response, ancestors, policy='private, no-store') {
  const out = new Response(response.body, response);
  const headers = out.headers;
  headers.set('Cache-Control',policy);
  headers.set('X-Content-Type-Options','nosniff');
  headers.set('Strict-Transport-Security','max-age=31536000');
  headers.set('X-Permitted-Cross-Domain-Policies','none');
  headers.set('X-DNS-Prefetch-Control','off');
  if(ancestors==="'none'"){
    headers.set('X-Frame-Options','DENY');
    headers.set('Cross-Origin-Opener-Policy','same-origin');
    headers.set('Cross-Origin-Resource-Policy','same-origin');
  }
  headers.set('Referrer-Policy','no-referrer');
  headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  headers.set('Content-Security-Policy', "default-src 'none'; object-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://i.scdn.co; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors "+ancestors);
  return out;
}
// O Studio autoriza a tela. Só o Worker externo resolve os arquivos da versão ativa.
const view = path => new Response(null,{headers:{'X-Studio-View':path}});
async function asset(env, request, path) {
  if(path==='/hyak.webp'){
    coverBytes ??= typeof Uint8Array.fromBase64==='function' ? Uint8Array.fromBase64(cover) : Uint8Array.from(atob(cover), x=>x.charCodeAt(0));
    return new Response(coverBytes,{headers:{'Content-Type':'image/webp'}});
  }
  // Somente o roteador interno escolhe o arquivo a servir.
  return env.ASSETS.fetch(new Request(new URL(path, request.url), {headers:{Accept:'*/*'}}));
}
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const obs = url.pathname === '/' && url.searchParams.get('obs') === 'true';
    const pages = pagesURL(env);
    const ancestors = obs && pages ? "'self' "+new URL(pages).origin : obs ? "'self'" : "'none'";
    try {
      let response,forwarded=false;
      if (req.method === 'GET' && obs) response = await asset(env, req, '/overlay');
      else if (req.method === 'GET' && ['/player.js','/studio.css','/demo.svg','/hyak.webp'].includes(url.pathname)) response = await asset(env, req, url.pathname);
      else if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 32) response = reply('Serviço indisponível.',503);
      else {
        response=await ingress(req,url,obs);
        if(!response){
          const input=await bounded(req,url);
          forwarded=!!input;
          response=input?await env.STUDIO.get(env.STUDIO.idFromName('principal')).fetch(input):reply('Corpo inválido.',413);
        }
      }
      if(forwarded && response.status===200){
        const page=response.headers.get('X-Studio-View');
        if(page==='/login'||page==='/admin'||page==='/admin.js') response=await asset(env,req,page);
      }
      // Só recursos públicos sem dados pessoais podem ser reutilizados pelo navegador.
      const publicFile=req.method==='GET' && response.status===200 &&
        ['/player.js','/studio.css','/demo.svg','/hyak.webp'].includes(url.pathname);
      if(publicFile)return secure(response,ancestors,'public, max-age=300, must-revalidate');
      if(!forwarded&&ctx?.waitUntil&&env.ADMIN_KEY){
        const event=response.status>=400?'Bloqueado':obs?'Fonte':'Arquivo';
        const extra=new Request(new URL('/internal/visit',url),{headers:{'X-Studio-Event':event+':'+response.status,'User-Agent':(req.headers.get('User-Agent')||'').slice(0,380)},redirect:'manual'});
        ctx.waitUntil(env.STUDIO.get(env.STUDIO.idFromName('principal')).fetch(extra).then(()=>{}).catch(()=>{}));
      }
      return secure(response, ancestors, obs && response.status===200 ?
        'private, max-age=60, must-revalidate':'private, no-store');
    } catch { return secure(reply('Serviço indisponível. Tente novamente em instantes.',503), ancestors); }
  }
};
async function spotify(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const response = await fetch(url, {...options, redirect:'manual', signal:controller.signal});
    if (response.status >= 300 && response.status < 400) throw new Error('Redirecionamento recusado');
    return response;
  } finally { clearTimeout(timer); }
}
function tokenRequest(params) {
  return spotify(accounts+'/api/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params).toString()});
}
function bearer(token) { return {headers:{Authorization:'Bearer '+token}}; }
function artwork(images) {
  return (images || []).filter(image => /^https:\/\/i\.scdn\.co\/image\/[a-z\d]+$/i.test(image?.url))
    .sort((a,b) => (b.width || 0)-(a.width || 0))[0]?.url || '';
}
function normalize(data) {
  const item = data?.item;
  if (!data?.is_playing || data.currently_playing_type !== 'track' || !item || !(item.duration_ms > 0)) return null;
  return {
    title:String(item.name || 'Faixa sem título').slice(0,600),
    artists:(item.artists || []).map(a=>a.name).filter(Boolean).join(', ').slice(0,800),
    image:artwork(item.album?.images), duration:item.duration_ms,
    position:Math.max(0, Math.min(Number(data.progress_ms) || 0,item.duration_ms)),
    link:/^[A-Za-z0-9]{22}$/.test(item.id) ? 'https://open.spotify.com/track/'+item.id : '',
    sampled:Date.now()
  };
}
// O proprietário mantém as chaves da instalação original. Cada convidado usa
// um prefixo aleatório novo, inclusive se o mesmo perfil voltar a ser adicionado.
function scopedStorage(store, slot) {
  const name = k => 'guest/'+slot+'/'+k;
  return {
    get:k=>store.get(name(k)), put:(k,v)=>store.put(name(k),v),
    delete:keys=>store.delete([].concat(keys).map(name))
  };
}
function profileId(input) {
  if (typeof input!=='string') return '';
  let id=input.trim();
  if (id.startsWith('https://')) {
    try {
      const u=new URL(id);
      if(u.origin!=='https://open.spotify.com'||u.username||u.password)return '';
      const found=u.pathname.match(/^\/(?:intl-[a-z-]+\/)?user\/([^/]+)\/?$/i);
      if(!found)return '';
      id=decodeURIComponent(found[1]);
    } catch {return '';}
  }
  return /^[\p{L}\p{N}._+~-]{1,128}$/u.test(id)?id:'';
}
const guestCookie=(name,value,seconds)=>cookie(value,seconds).replace(cookieName+'=',cookieName+'-'+name+'=');
function readCookie(req,name) {
  return (req.headers.get('Cookie')||'').split(/;\s*/).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||'';
}
// RFC 6238. Chave de 160 bits, 6 dígitos, intervalo de 30 segundos.
function base32(bytes){
  let bits=0,value=0,text='';
  for(const byte of bytes){
    value=(value<<8)|byte;bits+=8;
    while(bits>=5){bits-=5;text+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[(value>>>bits)&31];}
  }
  return text;
}
async function totp(seed,step){
  const key=await crypto.subtle.importKey('raw',un64(seed),{name:'HMAC',hash:'SHA-1'},false,['sign']);
  const counter=new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0,BigInt(step));
  const mac=new DataView(await crypto.subtle.sign('HMAC',key,counter));
  const number=mac.getUint32(mac.getUint8(19)&15)&0x7fffffff;
  return String(number%1000000).padStart(6,'0');
}
async function validStep(seed,code,last=-1){
  if(!/^\d{6}$/.test(code))return -1;
  const step=Math.floor(Date.now()/30000);
  let matched=-1;
  for(const t of [step-1,step,step+1]){
    if(equal(await totp(seed,t),code)&&t>last)matched=t;
  }
  return matched;
}
function secondLogin(){
  return new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="referrer" content="same-origin"><link rel="stylesheet" href="/studio.css"><title>Verificação · Estúdio de áudio</title></head>
    <body class="console signin"><main class="login-box"><span class="by" aria-label="CRIADO POR HyaK"><svg class="mark" viewBox="0 0 36 36" fill="currentColor" aria-hidden="true"><path d="M2 6 8 9 12 23 19 16 14 26 18 34 7 25Z M34 6 28 9 24 22 18 28 20 33 29 25Z M10 3 18 9 26 3 22 15 18 12 14 17Z"/></svg><span>CRIADO POR <b>HyaK</b></span></span><div class="brand"><svg class="mark" viewBox="0 0 36 36" fill="currentColor" aria-hidden="true"><path d="M2 6 8 9 12 23 19 16 14 26 18 34 7 25Z M34 6 28 9 24 22 18 28 20 33 29 25Z M10 3 18 9 26 3 22 15 18 12 14 17Z"/></svg> HYAKKIZIN1</div>
    <h1>Entrar no painel</h1><form action="/login" method="post">
    <label for="key">Chave do painel</label><input type="password" id="key" name="key" autocomplete="current-password" maxlength="128" required>
    <label for="otp">Código do autenticador ou de recuperação</label>
    <input type="password" id="otp" name="otp" autocomplete="one-time-code" maxlength="64" required>
    <p>Se acabou de usar um código, espere o próximo. O código de recuperação é de uso único e desativa o segundo fator para você configurar outro celular.</p>
    <button class="primary">Entrar no painel</button></form><small class="privacy">Só o administrador vê horários, navegador, sistema e atividade dos últimos 7 dias. O histórico não guarda IP.</small></main></body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8'}});
}
// Página independente. O navegador convidado não recebe a interface administrativa.
function guestPage(base) {
  return new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="referrer" content="same-origin"><link rel="stylesheet" href="/studio.css">
    <title>Meu widget · Música na Live</title><script type="module" src="${base}/widget.js"></script></head>
    <body class="console"><header><div class="brand"><svg class="mark" viewBox="0 0 36 36" fill="currentColor" aria-hidden="true"><path d="M2 6 8 9 12 23 19 16 14 26 18 34 7 25Z M34 6 28 9 24 22 18 28 20 33 29 25Z M10 3 18 9 26 3 22 15 18 12 14 17Z"/></svg> MÚSICA NA LIVE</div>
    <form action="${base}/logout" method="post"><button class="quiet"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4H4v16h6M15 7l5 5-5 5M20 12H9"/></svg>Sair</button></form></header>
    <main class="studio"><div class="heading"><div><p class="kicker">SPOTIFY</p><h1>Meu widget<span>.</span></h1></div><span class="by" aria-label="CRIADO POR HyaK"><svg class="mark" viewBox="0 0 36 36" fill="currentColor" aria-hidden="true"><path d="M2 6 8 9 12 23 19 16 14 26 18 34 7 25Z M34 6 28 9 24 22 18 28 20 33 29 25Z M10 3 18 9 26 3 22 15 18 12 14 17Z"/></svg><span>CRIADO POR <b>HyaK</b></span></span></div>
    <div class="workspace"><section class="preview"><div class="section-head"><h2><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h20v13H2zM8 21h8M12 17v4"/></svg>Prévia</h2></div>
    <div class="stage"><div id="player"></div></div><div class="monitor-foot" role="status" id="signal">Carregando…</div></section>
    <section class="controls"><h2><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h10m4 0h2M4 17h2m4 0h10M14 4h4v6h-4zM6 14h4v6H6z"/></svg>Aparência</h2><fieldset id="themes"><legend>Tema do widget</legend></fieldset>
    <button class="primary" id="copy" disabled><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 9h11v12H9zM5 15H3V3h12v2"/></svg>Copiar URL para o OBS</button>
    <input readonly hidden id="manual" aria-label="URL para copiar manualmente"><small>Fonte de navegador</small>
    <p role="status" id="notice"></p></section></div>
    <details class="guide" open><summary>Como usar no OBS</summary><ol><li>Toque uma música no Spotify. Escolha o tema e clique em <b><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 9h11v12H9zM5 15H3V3h12v2"/></svg>Copiar URL para o OBS</b>.</li><li>Na sua cena do OBS, clique em <b>Fontes → + → Navegador</b>. Deixe Arquivo local desmarcado e cole a URL.</li><li>Use largura <b>640</b> e altura <b>288</b>. Clique em OK. Para trocar o tema, cole a nova URL na mesma fonte. Para uma fonte menor, use 320 × 144 nas propriedades. A fonte some em pausa.</li></ol></details><p class="monitor-foot">A URL mostra sua música e é privada. Sair fecha a sessão do site e mantém a fonte do OBS funcionando.</p><small class="privacy">Só o administrador vê horários, navegador, sistema e atividade dos últimos 7 dias. O histórico não guarda IP.</small></main></body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8'}});
}
const guestScript=`import {player,themes,poll} from '/player.js';
const base=location.pathname.replace(/\\/$/,''), get=id=>document.getElementById(id);
const view=player(get('player'));
let theme='glass';
for(const [name,label] of Object.entries(themes)){
  const row=document.createElement('label'),input=document.createElement('input'),sample=document.createElement('i');
  input.type='radio';input.name='theme';input.value=name;input.checked=theme===name;
  input.onchange=()=>{view.theme(name);theme=name;get('manual').hidden=true;get('manual').value='';get('notice').textContent='';};
  row.className='choice';sample.className='swatch '+name;
  row.append(input,sample,label);get('themes').append(row);
}
async function ownWidget(){
  const r=await fetch(base+'/api/widget',{cache:'no-store'});
  if(!r.ok)throw Error('Abra seu convite e entre novamente.');
  return r.json();
}
get('copy').onclick=async()=>{
  try{
    const {key}=await ownWidget();
    const url=new URL('/',location.origin);
    url.search=new URLSearchParams({obs:'true',tema:theme});url.hash='k='+key;
    try{await navigator.clipboard.writeText(url.href);get('notice').textContent='Cole a URL na fonte Navegador do OBS.';}
    catch{const input=get('manual');input.hidden=false;input.value=url.href;input.select();get('notice').textContent='Use Ctrl+C para copiar.';}
  }catch(e){get('notice').textContent=e.message;}
};
get('copy').disabled=false;
poll(view,base+'/api/preview',{},s=>{get('signal').textContent=s;});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});`;
// A prévia e as cenas de uma mesma conta compartilham a consulta.
// A seção serializada também impede duas renovações simultâneas do mesmo token.
const regions={br1:'americas',na1:'americas',la1:'americas',la2:'americas',euw1:'europe',eun1:'europe',tr1:'europe',ru:'europe',me1:'europe',kr:'asia',jp1:'asia',oc1:'sea',sg2:'sea',tw2:'sea',vn2:'sea'};
export class Studio {
  constructor(ctx, env, guest=null, quota={}) {
    this.ctx=ctx; this.env=env; this.quota=quota; this.guest=guest;
    this.db=guest?scopedStorage(ctx.storage,guest.slot):ctx.storage;
    this.base=guest?'/amigos/'+guest.slot:'';
    this.next=0; this.failures=0; this.track=null; this.status='Aguardando reprodução';
  }
  fetch(req) {
    if(req.method==='GET'&&new URL(req.url).pathname==='/api/rank')return this.rankResponse(req).then(async r=>{try{await this.logVisit(req,r.status)}catch{}return r}).catch(()=>reply('Elo temporariamente indisponível.',503));
    return this.ctx.blockConcurrencyWhile(async () => {
      try { return await this.handleRequest(req); }
      catch { return reply('Falha temporária. Tente novamente.',503); }
    });
  }
  initLog(){
    if(this.sql)return;
    const sql=this.ctx.storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS access_log (id TEXT PRIMARY KEY, first INTEGER, last INTEGER, hits INTEGER, sealed TEXT)');
    this.sql=sql;
  }
  // O primeiro acesso é persistido. Contadores de sucesso ficam em memória por até
  // um minuto de tráfego contínuo. Leituras do painel descarregam o lote pendente.
  flushVisits(time,force=false){
    if(!this.counters)return;
    for(const [key,entry] of this.counters){
      if(!force && time-entry.since<minute)continue;
      if(entry.n)this.sql.exec('UPDATE access_log SET last=max(last,?),hits=hits+? WHERE id=?',entry.last,entry.n,entry.id);
      entry.n=0;entry.since=time;
      if(time>=entry.end)this.counters.delete(key);
    }
  }
  async alarm(){
    if(this.guest)return;
    this.initLog();
    const now=Date.now();
    this.flushVisits(now,true);
    this.sql.exec('DELETE FROM access_log WHERE first<=?',now-7*86400000);
    const left=this.sql.exec('SELECT min(first) AS oldest FROM access_log').one().oldest;
    this.cleanupAt=null;
    if(left!=null)await this.scheduleCleanup(left);
  }
  async scheduleCleanup(first){
    if(this.cleanupAt)return;
    const when=await this.ctx.storage.getAlarm();
    if(when!=null){this.cleanupAt=when;return;}
    const due=Math.max(Date.now()+5000,first+7*86400000);
    await this.ctx.storage.setAlarm(due);
    this.cleanupAt=due;
  }
  async logVisit(req,status,category){
    if(this.guest||!this.ctx.storage.sql)return;
    this.initLog();
    const time=Date.now(),url=new URL(req.url),p=url.pathname;
    const kind=category|| (p.startsWith('/amigos/')?(p.endsWith('/api/preview')?'Prévia convidado':'Convite'):({
      '/':'Painel','/login':'Login','/logout':'Saída','/api/rank':'Elo OBS','/api/track':'Música OBS','/api/preview':'Prévia','/api/admin':'Estúdio','/api/friends':'Perfis','/api/security':'Segurança','/api/league':'Configurar elo','/api/access':'Histórico','/callback':'Retorno Spotify','/disconnect':'Desconectar','/authorize':'Conectar','/rotate':'Renovar fonte','/admin.js':'Arquivo'
    })[p]||'Outra rota');
    const ua=req.headers.get('User-Agent')||'';
    const browser=/OBS/i.test(ua)?'OBS':/Edg\//.test(ua)?'Edge':/Firefox/.test(ua)?'Firefox':/Chrome|CriOS/.test(ua)?'Chromium':/Safari/.test(ua)?'Safari':'Outro';
    const os=/Android/.test(ua)?'Android':/iPhone|iPad/.test(ua)?'iOS':/Windows/.test(ua)?'Windows':/Mac OS/.test(ua)?'macOS':/Linux/.test(ua)?'Linux':'Outro';
    const row={browser,os,kind,status,method:category?'-':req.method};
    const body=JSON.stringify(row);
    const group=['Prévia','Prévia convidado','Música OBS','Elo OBS','Arquivo'].includes(kind);
    const bucket=Math.floor(time/900000), key=bucket+'|'+body;
    const count=group && status===200;
    if(count){
      this.counters??=new Map();
      this.flushVisits(time);
      const same=this.counters.get(key);
      if(same){same.n++;same.last=time;return;}
    }
    const id=group?await hash(this.env.ADMIN_KEY+'/visita/'+bucket+'/'+body):random();
    const box=JSON.stringify(await this.seal('visita',body));
    this.sql.exec('INSERT INTO access_log(id,first,last,hits,sealed) VALUES (?,?,?,1,?) ON CONFLICT(id) DO UPDATE SET last=excluded.last,hits=hits+1',id,time,time,box);
    if(count && this.counters.size<256 && !this.counters.has(key))
      this.counters.set(key,{id,last:time,since:time,n:0,end:(bucket+1)*900000});
    await this.scheduleCleanup(time);
  }
  async listAccess(url){
    if(this.guest||!this.ctx.storage.sql)return denied();
    this.initLog();
    this.flushVisits(Date.now(),true);
    const page=Math.min(20000,Math.max(0,parseInt(url.searchParams.get('page'),10)||0));
    const rows=this.sql.exec('SELECT first,last,hits,sealed FROM access_log WHERE first>? ORDER BY last DESC,id LIMIT 41 OFFSET ?',Date.now()-7*86400000,page*40).toArray();
    const entries=[];
    for(const {first,last,hits,sealed} of rows.slice(0,40)){
      try{entries.push({first,last,hits,...JSON.parse(await this.open('visita',JSON.parse(sealed)))})}catch{}
    }
    return json({entries,more:rows.length>40});
  }
  async handleRequest(req){
    const p=new URL(req.url).pathname;
    if(p==='/internal/visit'){
      const parts=req.headers.get('X-Studio-Event')?.split(':')||[];
      if(!['Arquivo','Fonte','Bloqueado'].includes(parts[0]))return denied();
      try{await this.logVisit(req,Number(parts[1]),parts[0]);}catch{}
      return new Response(null,{status:204});
    }
    const result=await this.dispatch(req);
    try{await this.logVisit(req,result.status)}catch{}
    return result;
  }
  async roster() {
    if(!this.friends) {
      const saved=await this.db.get('friends')||[];
      this.friends=saved.map(row=>new Studio(this.ctx,this.env,row,this.quota));
    }
    return this.friends;
  }
  async audit(event){
    const events=await this.db.get('securityLog')||[];
    await this.db.put('securityLog',[{event,time:Date.now()},...events.slice(0,11)]);
  }
  async seal(kind,value) {
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(kind)},await this.key(),enc.encode(value));
    return {iv:b64(iv),data:b64(data)};
  }
  async open(kind,box) {
    const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(box.iv),additionalData:enc.encode(kind)},await this.key(),un64(box.data));
    return new TextDecoder().decode(data);
  }
  async check(req,key,verify){
    const now=Date.now(),id=(await hash(this.env.ADMIN_KEY+'/limit/'+source(req))).slice(0,22);
    const records=(await this.db.get('attempts2')||[]).filter(v=>v.until>now);
    const row=records.find(v=>v.id===id);
    if(row?.count>=6)return waitFor(row.until);
    const goodKey=equal(await hash(key),await hash(this.env.ADMIN_KEY));
    const factor=await this.db.get('factorLock');
    if(goodKey&&factor?.until>now&&factor.count>=6)return waitFor(factor.until);
    if(goodKey&&await verify()){
      if(row)await this.db.put('attempts2',records.filter(v=>v!==row));
      if(factor)await this.db.delete('factorLock');
      return null;
    }
    if(goodKey){
      const next=factor?.until>now?factor:{count:0,until:now+10*minute};
      await this.db.put('factorLock',{...next,count:next.count+1});
    }
    const failed=row||{id,count:0,until:now+10*minute};
    failed.count++;
    await this.db.put('attempts2',[failed,...records.filter(v=>v!==row).slice(0,95)]);
    if(failed.count===6)await this.audit('Tentativas limitadas por 10 minutos');
    return reply('Não foi possível confirmar os dados. Confira a chave e, se ativado, use um código novo.',403);
  }
  async signIn(req){
    const form=new URLSearchParams(await req.text());
    const code=(form.get('otp')||'').trim();
    let recovered=false;
    const failure=await this.check(req,form.get('key')||'',async()=>{
      const mfa=await this.db.get('mfa');
      if(!mfa)return true;
      if(equal(mfa.recovery,await hash('recovery/'+code))){
        await this.db.delete(['mfa','setup','session','flow']);
        recovered=true;
        return true;
      }
      if(!/^\d{6}$/.test(code))return false;
      const step=await validStep(await this.open('totp',mfa.box),code,mfa.last);
      if(step<0)return false;
      await this.db.put('mfa',{...mfa,last:step});
      return true;
    });
    if(failure)return failure;
    await this.db.delete(['setup','flow']);
    await this.audit(recovered?'Recuperação usada · verificação desativada':'Entrada no painel');
    const id=random();
    await this.db.put('session',{digest:await hash(this.env.ADMIN_KEY+'/session/'+id),until:Date.now()+12*3600000});
    return redirect('/',cookie(id,43200));
  }
  async security(req,sessionHash) {
    if(this.guest)return denied();
    const data=await req.json().catch(()=>null);
    if(!data||typeof data.op!=='string')return reply('Dados inválidos.');
    const current=await this.db.get('mfa');
    if(data.op==='cancel'){await this.db.delete('setup');return json({ok:true});}
    if(data.op==='begin'&&!current){
      const failure=await this.check(req,typeof data.key==='string'?data.key:'',async()=>true);
      if(failure)return failure;
      const bytes=crypto.getRandomValues(new Uint8Array(20));
      const recovery=random();
      await this.db.put('setup',{sessionHash,until:Date.now()+10*minute,box:await this.seal('totp',b64(bytes)),recovery:await hash('recovery/'+recovery)});
      return json({seed:base32(bytes),recovery});
    }
    if(data.op==='enable'&&!current){
      const pending=await this.db.get('setup');
      if(!pending||pending.until<Date.now()||!equal(sessionHash,pending.sessionHash))return reply('Configuração expirada. Comece de novo.',409);
      if(data.saved!==true||typeof data.code!=='string')return reply('Guarde o código de recuperação antes de confirmar.');
      const step=await validStep(await this.open('totp',pending.box),data.code);
      if(step<0)return reply('Código inválido. Confira o horário do celular e tente com o próximo código.',403);
      await this.db.put('mfa',{box:pending.box,recovery:pending.recovery,last:step});
      await this.audit('Verificação em duas etapas ativada');
    }else if(data.op==='disable'&&current){
      const failure=await this.check(req,typeof data.key==='string'?data.key:'',async()=>
        typeof data.code==='string'&&await validStep(await this.open('totp',current.box),data.code,current.last)>=0);
      if(failure)return failure;
      await this.db.delete('mfa');
      await this.audit('Verificação em duas etapas desativada');
    }else return reply('Recarregue o painel e tente novamente.',409);
    await this.db.delete(['setup','flow','session']);
    return json({ok:true,login:true});
  }
  async editFriends(req) {
    if(this.guest)return reply('Somente o administrador.',403);
    if(!req.headers.get('Content-Type')?.startsWith('application/json')||Number(req.headers.get('Content-Length'))>2048)return reply('Formulário inválido.');
    const raw=await req.text();
    if(raw.length>2048)return reply('Dados muito longos.',413);
    let action;
    try {action=JSON.parse(raw);} catch {return reply('Dados inválidos.');}
    const list=await this.roster();
    if(action?.operation==='add') {
      const user=profileId(action.profile);
      if(!user)return reply('Cole o link de um perfil do Spotify ou seu ID de usuário.');
      if(this.allowed(user)||list.some(s=>s.guest.user===user))return reply('Esse perfil já está cadastrado.',409);
      if(list.length>=5)return reply('Limite de cinco amigos atingido.',409);
      const row={user,slot:random()};
      await this.db.put('friends',[...list.map(s=>s.guest),row]);
      list.push(new Studio(this.ctx,this.env,row,this.quota));
      await this.audit('Perfil de amigo adicionado');
    } else if(action?.operation==='remove') {
      const target=list.find(s=>s.guest.slot===action.slot);
      if(!target)return reply('Perfil não encontrado.',404);
      const remaining=list.filter(s=>s!==target);
      await target.db.delete(['vault','lock','flow','obs','sourceOwner','session','binding']);
      await this.db.put('friends',remaining.map(s=>s.guest));
      this.friends=remaining;
      await this.audit('Perfil de amigo removido');
    } else return reply('Ação desconhecida.');
    return json({ok:true});
  }
  async dispatch(req) {
    const url=new URL(req.url),path=url.pathname;
    if(path==='/api/track'&&req.method==='GET'){
      const auth=req.headers.get('Authorization')||'';
      if(!/^Bearer [\w-]{43}$/.test(auth))return reply('Fonte sem acesso.',403);
      for(const s of [this,...await this.roster()]){
        if(equal(auth.slice(7),await s.readOverlay()))return json(await s.playback());
      }
      return reply('Fonte sem acesso.',403);
    }
    const guestCallback=path==='/callback'&&req.method==='GET'&&url.searchParams.get('state')?.startsWith('g.');
    if(path.startsWith('/amigos/')||guestCallback){
      const slot=guestCallback?url.searchParams.get('state').split('.')[1]:path.split('/')[2];
      const s=(await this.roster()).find(entry=>entry.guest.slot===slot);
      if(!s)return reply('Convite inválido ou removido. Peça um novo link ao administrador.',404);
      return s.guestRoute(req,url,guestCallback);
    }
    return this.route(req);
  }
  async guestRoute(req,url,callback) {
    const slot=this.guest.slot, path=url.pathname.slice(this.base.length)||'/';
    const name='perfil-'+slot, pending='login-'+slot;
    const value=readCookie(req,cookieName+'-'+name);
    const session=/^[\w-]{43}$/.test(value)?value:'';
    const digest=async value=>hash(this.env.ADMIN_KEY+'/guest/'+slot+'/'+value);
    if(callback) {
      const probe=readCookie(req,cookieName+'-'+pending);
      if(!/^[\w-]{43}$/.test(probe))return reply('Entre novamente pelo convite.',401);
      const result=await this.callback(url,await digest(probe));
      const destination=result.headers.get('Location');
      if(!destination)return result;
      if(destination!=='/?aviso=conectado')return redirect(this.base+destination.slice(1),guestCookie(pending,'',0));
      const id=random();
      await this.db.put('session',{digest:await digest(id),until:Date.now()+12*3600000});
      return redirect(this.base+'?aviso=conectado',guestCookie(name,id,43200));
    }
    if(req.method==='GET'&&path==='/entrar') {
      const probe=random();
      const auth=await this.authorize(url,await digest(probe));
      if(!auth.ok)return auth;
      return redirect((await auth.json()).url,guestCookie(pending,probe,600));
    }
    const record=session&&await this.db.get('session');
    const valid=record&&record.until>Date.now()&&equal(record.digest,await digest(session));
    if(req.method==='GET'&&path==='/'){
      if(valid&&await this.credentials())return guestPage(this.base);
      const reason=url.searchParams.get('aviso');
      const message=reason==='negado'?'Confira se entrou no perfil convidado e se o administrador cadastrou seu e-mail no Spotify.':reason?'Login não concluído. Tente de novo.':'';
      return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/studio.css"><title>Convite · Música na Live</title>
        <body class="console signin"><main class="login-box"><span class="by" aria-label="CRIADO POR HyaK"><svg class="mark" viewBox="0 0 36 36" fill="currentColor" aria-hidden="true"><path d="M2 6 8 9 12 23 19 16 14 26 18 34 7 25Z M34 6 28 9 24 22 18 28 20 33 29 25Z M10 3 18 9 26 3 22 15 18 12 14 17Z"/></svg><span>CRIADO POR <b>HyaK</b></span></span><p class="kicker">MÚSICA NA LIVE</p><h1>Seu widget</h1>
        <p>Use a conta Spotify convidada. Não precisa de senha do site.</p>
        <p>O acesso fica salvo para atualizar a música mesmo depois de sair. Você pode revogá-lo na seção de aplicativos da sua conta Spotify.</p>
        <p role="status">${message}</p><br><a class="primary choice" href="${this.base}/entrar">Entrar com Spotify</a><small class="privacy">Só o administrador vê horários, navegador, sistema e atividade dos últimos 7 dias. O histórico não guarda IP.</small></main></body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8'}});
    }
    if(!valid)return reply('Entre novamente pelo convite.',401);
    if(req.method==='GET'&&path==='/widget.js')return new Response(guestScript,{headers:{'Content-Type':'text/javascript; charset=utf-8'}});
    if(req.method==='GET'&&path==='/api/widget'){
      if(!await this.credentials())return reply('Abra o convite e entre novamente.',401);
      return json({key:await this.overlay()});
    }
    if(req.method==='GET'&&path==='/api/preview')return json(await this.playback());
    if(req.method==='POST'){
      if(path==='/logout'){await this.db.delete(['session','flow']);return redirect(this.base,guestCookie(name,'',0));}
    }
    return reply('Página inexistente.',404);
  }
  async rankConfig() {
    if(this.guest)return null;
    const c=await this.db.get('rankConfig');
    return {enabled:!!this.env.RIOT_API_KEY,...(c?{name:c.name,platform:c.platform,queue:c.queue,key:await this.open('rank',c.box)}:{})};
  }
  async configureRank(req){
    if(this.guest)return denied();
    const data=await req.json().catch(()=>null);
    const old=await this.db.get('rankConfig');
    if(data?.op==='rotate'&&old){
      await this.db.put('rankConfig',{...old,box:await this.seal('rank',random())});
      await this.audit('Chave do elo substituída');
    }else if(data?.op==='save'){
      const name=typeof data.name==='string'?data.name.trim().normalize('NFC'):'';
      const {platform,queue}=data;
      if(!/^[\p{L}\p{M}\p{N} ._·-]{3,16}#[\p{L}\p{N}]{3,5}$/u.test(name)||/\s#/.test(name))return reply('Use o Riot ID completo, por exemplo HyaK#BR1.');
      if(typeof platform!=='string'||!Object.hasOwn(regions,platform)||!['RANKED_SOLO_5x5','RANKED_FLEX_SR'].includes(queue))return reply('Confira o servidor e a fila.');
      const box=old?.box||await this.seal('rank',random());
      await this.db.put('rankConfig',{name,platform,queue,box,rev:random()});
      this.rankCache=null;
      await this.audit('Configuração de elo atualizada');
    }else return reply('Ação inválida.');
    return json(await this.rankConfig());
  }
  // Não bloqueia a reprodução de música enquanto a Riot responde.
  async rankResponse(req){
    const token=(req.headers.get('Authorization')||'').slice(7);
    const cfg=await this.db.get('rankConfig');
    if(!cfg||!equal(token,await this.open('rank',cfg.box)))return denied();
    if(!this.env.RIOT_API_KEY)return json({status:'Adicione RIOT_API_KEY na Cloudflare.',rank:null,wait:60000});
    const now=Date.now();
    let cache=this.rankCache;
    if(!cache||cache.rev!==cfg.rev)cache=this.rankCache={rev:cfg.rev,next:0};
    if(cache.next<=now&&!cache.pending){
      cache.pending=this.updateRank(cfg,cache).finally(()=>{cache.pending=null;});
    }
    if(cache.pending)await cache.pending;
    const current=await this.db.get('rankConfig');
    if(current?.rev!==cfg.rev||current.box.data!==cfg.box.data)return denied();
    const remaining=cache.stale ? cache.data.at+180000-Date.now() : 0;
    const valid=!cache.stale||remaining>0;
    return json({rank:valid?cache.data||null:null,stale:!!cache.stale&&valid,
      expiresIn:Math.max(0,remaining),status:cache.status,wait:Math.max(1000,cache.next-Date.now())});
  }
  async updateRank(cfg,cache){
    let delay=60000;
    const region=regions[cfg.platform];
    const apiCall=async(host,path)=>{
      const r=await fetch('https://'+host+'.api.riotgames.com'+path,{headers:{'X-Riot-Token':this.env.RIOT_API_KEY},redirect:'error',signal:AbortSignal.timeout(6000)});
      if(!r.ok){
        if(r.status===429){
          delay=Math.max(60000,(Number(r.headers.get('Retry-After'))||120)*1000);
          await this.db.put('rankWait',Date.now()+delay);
        }
        throw Object.assign(Error('riot'),{status:r.status});
      }
      return r.json();
    };
    try {
      const lock=await this.db.get('rankWait');
      if(lock>Date.now()){delay=lock-Date.now();throw Object.assign(Error('riot'),{status:429});}
      if(!cache.puuid||Date.now()>cache.recheck){
        const [name,tag]=cfg.name.split('#');
        const account=await apiCall(region,'/riot/account/v1/accounts/by-riot-id/'+encodeURIComponent(name)+'/'+encodeURIComponent(tag));
        if(!/^[\w-]{12,140}$/.test(account.puuid||''))throw Error('account');
        cache.puuid=account.puuid;cache.recheck=Date.now()+3600000;
      }
      const records=await apiCall(cfg.platform,'/lol/league/v4/entries/by-puuid/'+encodeURIComponent(cache.puuid));
      if(!Array.isArray(records))throw Error('league');
      const row=records.find(r=>r.queueType===cfg.queue);
      const rank={name:cfg.name,queue:cfg.queue,platform:cfg.platform,at:Date.now(),tier:'UNRANKED'};
      if(row){
        if(!/^(IRON|BRONZE|SILVER|GOLD|PLATINUM|EMERALD|DIAMOND|MASTER|GRANDMASTER|CHALLENGER)$/.test(row.tier)||![row.leaguePoints,row.wins,row.losses].every(v=>Number.isSafeInteger(v)&&v>=0))throw Error('invalid');
        Object.assign(rank,{tier:row.tier,division:/^(I|II|III|IV)$/.test(row.rank)?row.rank:'',points:row.leaguePoints,wins:row.wins,losses:row.losses});
      }
      cache.stale=false;cache.data=rank;cache.status=row?'Atualizado pela Riot':'Sem elo nesta fila. Confira servidor e fila.';
    }catch(e){
      // Nunca reutilize dados de outra configuração ou após recusa da API.
      cache.stale=!!cache.data && (!e.status||e.status===429||e.status>=500)
        && Date.now()-cache.data.at<180000;
      if(!cache.stale)cache.data=null;
      cache.status=({401:'Chave Riot inválida ou vencida.',403:'Confira a validade e as permissões da chave Riot.',404:'Conta não encontrada. Confira Nome#TAG e servidor.',429:'Limite da Riot. Aguarde a próxima consulta.'})[e.status]||'Riot indisponível. Nova tentativa automática.';
    }finally{cache.next=Date.now()+delay}
  }


  async settings() {
    if(this.guest)return denied();
    const account=await this.credentials();
    const data={connected:!!account,user:account?.user||'',configured:!!this.env.CLIENT_ID&&!!this.env.ALLOWED_USERS?.trim(),key:await this.overlay(),pages:pagesURL(this.env)};
    if(!this.guest){
      data.league=await this.rankConfig();
      data.security={enabled:!!await this.db.get('mfa'),events:await this.db.get('securityLog')||[]};
      data.friends=[];
      for(const s of await this.roster())data.friends.push({...s.guest,connected:!!await s.db.get('vault')});
    }
    return json(data);
  }
  allowed(id) {
    if(this.guest)return this.guest.user===id;
    return !!id && (this.env.ALLOWED_USERS || '').split(',').map(s=>s.trim()).includes(id);
  }
  async key() {
    if (!this.aes) {
      const digest = await crypto.subtle.digest('SHA-256',enc.encode('studio-vault/v1/'+this.env.ADMIN_KEY+this.base));
      this.aes=await crypto.subtle.importKey('raw',digest,'AES-GCM',false,['encrypt','decrypt']);
    }
    return this.aes;
  }
  async saveTokens(value) {
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},await this.key(),enc.encode(JSON.stringify(value)));
    await this.db.put('vault',{iv:b64(iv),data:b64(cipher)});
    this.tokens=value;
  }
  async credentials() {
    if (this.tokens === undefined) {
      const box=await this.db.get('vault');
      this.tokens=null;
      if (box) {
        try {
          const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(box.iv)},await this.key(),un64(box.data));
          this.tokens=JSON.parse(new TextDecoder().decode(bytes));
        } catch { await this.clearAccount(); }
      }
    }
    if (this.tokens && (!this.allowed(this.tokens.user) || this.tokens.client !== this.env.CLIENT_ID)) await this.clearAccount();
    return this.tokens;
  }
  async clearAccount(keepSource=false) {
    const keys=['vault','lock','flow'];
    if (!keepSource) {keys.push('obs','sourceOwner');this.overlayKey=null;}
    await this.db.delete(keys);
    this.tokens=null; this.next=0; this.track=null; this.failures=0; this.status='Conecte o Spotify';
  }
  async readOverlay() {
    if(this.overlayKey!==undefined)return this.overlayKey;
    const stored=await this.db.get('obs');
    if(!stored)return this.overlayKey=null;
    if(typeof stored==='string'){
      if(!/^[\w-]{43}$/.test(stored))return null;
      await this.db.put('obs',await this.seal('obs',stored));
      return this.overlayKey=stored;
    }
    try{return this.overlayKey=await this.open('obs',stored);}
    catch{return this.overlayKey=null;}
  }
  async overlay() {
    // A chave só dá acesso ao resumo da faixa. É independente da sessão do painel.
    if (!await this.readOverlay()) {
      const value=random();
      await this.db.put('obs',await this.seal('obs',value));
      this.overlayKey=value;
    }
    return this.overlayKey;
  }
  async route(req) {
    if(this.guest)return denied();
    const url=new URL(req.url), p=url.pathname, method=req.method;
    const value=readCookie(req,cookieName);
    const session=/^[\w-]{43}$/.test(value)?value:'';
    const sessionHash=await hash(this.env.ADMIN_KEY+'/session/'+session);
    if (p==='/login' && method==='POST')return this.signIn(req);
    const record=session && await this.db.get('session');
    if (!session || !equal(record?.digest,sessionHash) || !(record.until>Date.now())) {
      if(p==='/'&&method==='GET')return await this.db.get('mfa')?secondLogin():view('/login');
      return reply('Abra o painel e entre com sua chave.',401);
    }
    if (method==='GET') {
      if (p==='/') return view('/admin');
      if (p==='/admin.js') return view(p);
      if (p==='/callback') return this.callback(url,sessionHash);
      if (p==='/api/access') return this.listAccess(url);
      if (p==='/api/admin') return this.settings();
      if (p==='/api/preview') return json(await this.playback());
    }
    if (method==='POST') {
      if (p==='/authorize') return this.authorize(url,sessionHash);
      if (p==='/api/friends') return this.editFriends(req);
      if (p==='/api/league')return this.configureRank(req);
      if (p==='/api/security') return this.security(req,sessionHash);
      if (p==='/disconnect') {await this.clearAccount();await this.audit('Spotify desconectado');return json({ok:true});}
      if (p==='/rotate') {await this.db.delete('obs'); this.overlayKey=null;await this.audit('Chave do OBS substituída');return json({ok:true});}
      if (p==='/logout') {await this.db.delete(['session','flow','setup']); return redirect('/',cookie('',0));}
    }
    return reply('Página inexistente.',404);
  }
  async authorize(url,sessionHash) {
    if (!/^[a-z0-9]{32}$/i.test(this.env.CLIENT_ID || '') || !this.env.ALLOWED_USERS?.trim()) return reply('Confira a configuração do Spotify no painel.');
    const verifier=random(),state=(this.guest?'g.'+this.guest.slot+'.':'')+random(),callback=url.origin+'/callback';
    await this.db.put('flow',{verifier,state,sessionHash,callback,end:Date.now()+600000});
    const auth=new URL(accounts+'/authorize');
    auth.search=new URLSearchParams({client_id:this.env.CLIENT_ID,response_type:'code',redirect_uri:callback,scope:'user-read-currently-playing',state,code_challenge_method:'S256',code_challenge:await hash(verifier),show_dialog:'true'});
    return json({url:auth.href});
  }
  async callback(url,sessionHash) {

    try {
    const flow=await this.db.get('flow');
    if (!flow || flow.end<Date.now() || !equal(flow.sessionHash,sessionHash) || !equal(flow.state,url.searchParams.get('state')) || flow.callback!==url.origin+'/callback') return reply('Login expirado ou inválido. Volte ao painel.');
    await this.db.delete('flow'); // Uso único, inclusive quando o usuário cancela.
    const code=url.searchParams.get('code');
    if (!code) return redirect('/?aviso=cancelado');

    const response=await tokenRequest({grant_type:'authorization_code',code,redirect_uri:flow.callback,client_id:this.env.CLIENT_ID,code_verifier:flow.verifier});
    if (!response.ok) return redirect('/?aviso=oauth');

    const data=await response.json();
    if (!data.access_token || !data.refresh_token) return redirect('/?aviso=oauth');

    const me=await spotify(api+'/me',bearer(data.access_token));
    if (!me.ok) return redirect(me.status===403?'/?aviso=negado':'/?aviso=oauth');

    const {id,account_id}=await me.json();
    if(this.guest) {
      const binding=await this.db.get('binding');
      if(!account_id||(binding?binding!==account_id:!this.allowed(id)))return redirect('/?aviso=negado');
      if(!binding)await this.db.put('binding',account_id);
    } else if(!this.allowed(id))return redirect('/?aviso=negado');
    const user=this.guest?this.guest.user:id;
    await this.credentials();

    const prior=await this.db.get('sourceOwner');
    if (prior && prior!==user) await this.clearAccount();
    await this.db.put('sourceOwner',user);

    await this.saveTokens({user,client:this.env.CLIENT_ID,access:data.access_token,refresh:data.refresh_token,expires:Date.now()+Number(data.expires_in)*1000});
    this.track=null; this.next=0; this.failures=0;
    return redirect('/?aviso=conectado');
    } catch {
      return reply('Não foi possível conectar o Spotify. Volte ao painel e tente novamente.',503);
    }
  }
  async renew(tokens) {
    const r=await tokenRequest({grant_type:'refresh_token',refresh_token:tokens.refresh,client_id:this.env.CLIENT_ID});
    const data=await r.json().catch(()=>({}));
    if (!r.ok || !data.access_token) {
      if (data.error==='invalid_grant') await this.clearAccount(true);
      else await this.failure(r,data);
      return false;
    }
    await this.saveTokens({...tokens,access:data.access_token,refresh:data.refresh_token || tokens.refresh,expires:Date.now()+Number(data.expires_in)*1000});
    return true;
  }
  async failure(response,body) {
    this.track=null; this.failures++;
    const rate=response?.status===429;
    const wait=rate ? Number(response.headers.get('Retry-After')) : 0;
    const quota=body?.error?.reason==='QUOTA_EXCEEDED';
    const delay=Math.max((wait || 0)*1000, quota ? 60000 : Math.min(60000,3000*2**Math.min(this.failures,5)));
    this.next=Date.now()+delay;
    this.status=quota?'Cota do Spotify atingida':rate?'Limite temporário do Spotify':response?.status===403?'Acesso negado pelo Spotify. Confira Premium e User Management.':'Falha de conexão com o Spotify';
    if (rate) {
      await this.db.put('lock',{until:this.next,reason:this.status});
      // A cota de aplicativo é compartilhada. Uma pausa de um perfil não bloqueia os demais.
      if(quota){this.quota.until=this.next;await this.ctx.storage.put('spotifyQuota',this.next);}
    }
  }
  async playback() {
    const account=await this.credentials();
    if (!account) return {track:null,status:'Conecte o Spotify',wait:30000};
    if (!this.next) {
      const lock=await this.db.get('lock');
      if (lock?.until>Date.now()) {this.next=lock.until; this.status=lock.reason;}
    }
    if (Date.now()>=this.next) {
      const until=this.quota.until??=(await this.ctx.storage.get('spotifyQuota')||0);
      if(until>Date.now()){
        this.track=null;this.next=until;this.status='Cota do Spotify atingida';
        return {track:null,status:this.status,wait:until-Date.now()};
      }
      try {
        let ready=true;
        if (account.expires<=Date.now()+60000) ready=await this.renew(account);
        if (ready) {
          const read=()=>spotify(api+'/me/player/currently-playing',bearer(this.tokens.access));
          let r=await read();
          if (r.status===401) {ready=await this.renew(this.tokens); if (ready) r=await read();}
          if (ready) {
            if (r.status===401) await this.clearAccount(true);
            else if (!r.ok) await this.failure(r,await r.json().catch(()=>({})));
            else {
              this.track=r.status===204?null:normalize(await r.json());
              this.status=this.track?'Em reprodução':'Sem música em reprodução';
              // Compartilha a mesma leitura entre painel e fontes. Antecipe o fim natural.
              const left=this.track?this.track.duration-this.track.position:0;
              this.next=Date.now()+(this.track?Math.max(1500,Math.min(6000,left+300)):10000);
              this.failures=0;
            }
          }
        }
      } catch { await this.failure(null,null); }
    }
    return {track:this.track,status:this.status,age:this.track?Math.max(0,Date.now()-this.track.sampled):0,wait:Math.max(250,this.next-Date.now())};
  }
}
