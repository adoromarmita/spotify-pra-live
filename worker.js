// Leva a autenticação e a consulta ao Spotify para fora do navegador.
const accounts = 'https://accounts.spotify.com';
const api = 'https://api.spotify.com/v1';
const enc = new TextEncoder();
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '');
const un64 = text => Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0));
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const hash = async text => b64(await crypto.subtle.digest('SHA-256', enc.encode(text)));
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
function secure(response, ancestors) {
  const out = new Response(response.body, response);
  const headers = out.headers;
  headers.set('Cache-Control','private, no-store');
  headers.set('X-Content-Type-Options','nosniff');
  headers.set('Referrer-Policy','no-referrer');
  headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  headers.set('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://i.scdn.co; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors "+ancestors);
  return out;
}
async function asset(env, request, path) {
  // Somente o roteador interno escolhe o arquivo a servir.
  return env.ASSETS.fetch(new Request(new URL(path, request.url), {headers:{Accept:'*/*'}}));
}
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const obs = url.pathname === '/' && url.searchParams.get('obs') === 'true';
    const pages = pagesURL(env);
    const ancestors = obs && pages ? "'self' "+new URL(pages).origin : obs ? "'self'" : "'none'";
    try {
      let response;
      if (req.method === 'GET' && obs) response = await asset(env, req, '/overlay');
      else if (req.method === 'GET' && ['/player.js','/studio.css','/admin.js','/demo.svg'].includes(url.pathname)) response = await asset(env, req, url.pathname);
      else if (req.method === 'POST' && req.headers.get('Origin') !== url.origin) response = reply('Origem recusada.',403);
      else if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 32) response = reply('Configure ADMIN_KEY no Worker com a chave gerada no guia.',503);
      else response = await env.STUDIO.get(env.STUDIO.idFromName('principal')).fetch(req);
      return secure(response, ancestors);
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
// Um objeto por instalação reúne as cenas do OBS e a prévia em uma única consulta.
// A seção serializada também impede duas renovações simultâneas do mesmo token.
export class Studio {
  constructor(ctx, env) {
    this.ctx=ctx; this.env=env; this.db=ctx.storage;
    this.next=0; this.failures=0; this.track=null; this.status='Aguardando reprodução';
  }
  fetch(req) {
    return this.ctx.blockConcurrencyWhile(async () => {
      try { return await this.route(req); }
      catch { return reply('Falha temporária. Tente novamente.',503); }
    });
  }
  allowed(id) {
    return !!id && (this.env.ALLOWED_USERS || '').split(',').map(s=>s.trim()).includes(id);
  }
  async key() {
    if (!this.aes) {
      const digest = await crypto.subtle.digest('SHA-256',enc.encode('studio-vault/v1/'+this.env.ADMIN_KEY));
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
  async overlay() {
    // A chave só dá acesso ao resumo da faixa. É independente da sessão do painel.
    if (!this.overlayKey) this.overlayKey=await this.db.get('obs');
    if (!this.overlayKey) {
      this.overlayKey=random();
      await this.db.put('obs',this.overlayKey);
    }
    return this.overlayKey;
  }
  async route(req) {
    const url=new URL(req.url), p=url.pathname, method=req.method;
    const session=(req.headers.get('Cookie') || '').split(/;\s*/).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1) || '';
    const sessionHash=await hash(this.env.ADMIN_KEY+'/session/'+session);
    if (p==='/api/track' && method==='GET') {
      const received=req.headers.get('Authorization') || '';
      if (!received.startsWith('Bearer ') || received.length!==50 || received.slice(7)!==await this.overlay()) return reply('Fonte sem acesso.',403);
      return json(await this.playback());
    }
    if (p==='/login' && method==='POST') {
      const attempt=await this.db.get('attempt');
      if (attempt?.count>=6 && attempt.until>Date.now()) return reply('Aguarde dez minutos para tentar de novo.',429);
      if (Number(req.headers.get('Content-Length'))>512 || !req.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return reply('Formulário inválido.');
      const body=await req.text();
      if (body.length>512) return reply('Formulário muito grande.',413);
      if (await hash(new URLSearchParams(body).get('key') || '') !== await hash(this.env.ADMIN_KEY)) {
        const current=attempt?.until>Date.now()?attempt:{count:0,until:Date.now()+600000};
        await this.db.put('attempt',{...current,count:current.count+1});
        return reply('Chave incorreta. Volte à página anterior e tente novamente.',403);
      }
      const id=random();
      await this.db.delete('attempt');
      await this.db.put('session',{digest:await hash(this.env.ADMIN_KEY+'/session/'+id),until:Date.now()+12*3600000});
      return redirect('/',cookie(id,43200));
    }
    const record=session && await this.db.get('session');
    if (!session || record?.digest!==sessionHash || record.until<Date.now()) {
      return p==='/' && method==='GET' ? asset(this.env,req,'/login') : reply('Abra o painel e entre com sua chave.',401);
    }
    if (method==='GET') {
      if (p==='/') return asset(this.env,req,'/admin');
      if (p==='/callback') return this.callback(url,sessionHash);
      if (p==='/api/admin') {
        const account=await this.credentials();
        return json({connected:!!account, user:account?.user || '', configured:!!this.env.CLIENT_ID && !!this.env.ALLOWED_USERS?.trim(), key:await this.overlay(), pages:pagesURL(this.env)});
      }
      if (p==='/api/preview') return json(await this.playback());
    }
    if (method==='POST') {
      if (p==='/authorize') {
        if (!/^[a-z0-9]{32}$/i.test(this.env.CLIENT_ID || '') || !this.env.ALLOWED_USERS?.trim()) return reply('Confira CLIENT_ID e ALLOWED_USERS no Cloudflare.');
        const verifier=random(), state=random(), callback=url.origin+'/callback';
        await this.db.put('flow',{verifier,state,sessionHash,callback,end:Date.now()+600000});
        const auth=new URL(accounts+'/authorize');
        auth.search=new URLSearchParams({client_id:this.env.CLIENT_ID,response_type:'code',redirect_uri:callback,scope:'user-read-currently-playing',state,code_challenge_method:'S256',code_challenge:await hash(verifier),show_dialog:'true'});
        return json({url:auth.href});
      }
      if (p==='/disconnect') {await this.clearAccount(); return json({ok:true});}
      if (p==='/rotate') {await this.db.delete('obs'); this.overlayKey=null; return json({ok:true});}
      if (p==='/logout') {await this.db.delete(['session','flow']); return redirect('/',cookie('',0));}
    }
    return reply('Página inexistente.',404);
  }
  async callback(url,sessionHash) {
    let stage='validação da sessão';
    try {
    const flow=await this.db.get('flow');
    if (!flow || flow.end<Date.now() || flow.sessionHash!==sessionHash || flow.state!==url.searchParams.get('state') || flow.callback!==url.origin+'/callback') return reply('Login expirado ou inválido. Volte ao painel.');
    await this.db.delete('flow'); // Uso único, inclusive quando o usuário cancela.
    const code=url.searchParams.get('code');
    if (!code) return redirect('/?aviso=cancelado');
    stage='troca do código';
    const response=await tokenRequest({grant_type:'authorization_code',code,redirect_uri:flow.callback,client_id:this.env.CLIENT_ID,code_verifier:flow.verifier});
    if (!response.ok) return redirect('/?aviso=oauth');
    stage='resposta de autorização';
    const data=await response.json();
    if (!data.access_token || !data.refresh_token) return redirect('/?aviso=oauth');
    stage='consulta do perfil';
    const me=await spotify(api+'/me',bearer(data.access_token));
    if (!me.ok) return redirect(me.status===403?'/?aviso=negado':'/?aviso=oauth');
    stage='identificação do perfil';
    const user=(await me.json()).id;
    if (!this.allowed(user)) return redirect('/?aviso=negado');
    await this.credentials();
    stage='armazenamento do perfil';
    const prior=await this.db.get('sourceOwner');
    if (prior && prior!==user) await this.clearAccount();
    await this.db.put('sourceOwner',user);
    stage='proteção da sessão';
    await this.saveTokens({user,client:this.env.CLIENT_ID,access:data.access_token,refresh:data.refresh_token,expires:Date.now()+Number(data.expires_in)*1000});
    this.track=null; this.next=0; this.failures=0;
    return redirect('/?aviso=conectado');
    } catch (e) {
      const cause = ['TypeError','SyntaxError','AbortError','OperationError','DataError','InvalidAccessError','NotSupportedError'].includes(e?.name) ? e.name : 'indisponível';
      return reply('Não foi possível conectar na etapa de '+stage+' ('+cause+'). Volte ao painel para tentar novamente.',503);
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
    if (rate) await this.db.put('lock',{until:this.next,reason:this.status});
  }
  async playback() {
    const account=await this.credentials();
    if (!account) return {track:null,status:'Conecte o Spotify',wait:3000};
    if (!this.next) {
      const lock=await this.db.get('lock');
      if (lock?.until>Date.now()) {this.next=lock.until; this.status=lock.reason;}
    }
    if (Date.now()>=this.next) {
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
              this.next=Date.now()+3000; this.failures=0;
            }
          }
        }
      } catch { await this.failure(null,null); }
    }
    return {track:this.track,status:this.status,age:this.track?Math.max(0,Date.now()-this.track.sampled):0,wait:Math.max(250,this.next-Date.now())};
  }
}
