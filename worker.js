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
// A prévia e as cenas de uma mesma conta compartilham a consulta.
// A seção serializada também impede duas renovações simultâneas do mesmo token.
export class Studio {
  constructor(ctx, env, guest=null) {
    this.ctx=ctx; this.env=env; this.guest=guest;
    this.db=guest?scopedStorage(ctx.storage,guest.slot):ctx.storage;
    this.base=guest?'/amigos/'+guest.slot:'';
    this.next=0; this.failures=0; this.track=null; this.status='Aguardando reprodução';
  }
  fetch(req) {
    return this.ctx.blockConcurrencyWhile(async () => {
      try { return await this.dispatch(req); }
      catch { return reply('Falha temporária. Tente novamente.',503); }
    });
  }
  async roster() {
    if(!this.friends) {
      const saved=await this.db.get('friends')||[];
      this.friends=saved.map(row=>new Studio(this.ctx,this.env,row));
    }
    return this.friends;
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
      list.push(new Studio(this.ctx,this.env,row));
    } else if(action?.operation==='remove') {
      const target=list.find(s=>s.guest.slot===action.slot);
      if(!target)return reply('Perfil não encontrado.',404);
      const remaining=list.filter(s=>s!==target);
      await target.db.delete(['vault','lock','flow','obs','sourceOwner','session','binding']);
      await this.db.put('friends',remaining.map(s=>s.guest));
      this.friends=remaining;
    } else return reply('Ação desconhecida.');
    return json({ok:true});
  }
  async dispatch(req) {
    const url=new URL(req.url),path=url.pathname;
    if(path==='/api/track'&&req.method==='GET'){
      const auth=req.headers.get('Authorization')||'';
      if(!/^Bearer [\w-]{43}$/.test(auth))return reply('Fonte sem acesso.',403);
      for(const s of [this,...await this.roster()]){
        if(s.overlayKey===undefined)s.overlayKey=(await s.db.get('obs'))||null;
        if(s.overlayKey&&auth.slice(7)===s.overlayKey)return json(await s.playback());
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
    const session=readCookie(req,cookieName+'-'+name);
    const digest=async value=>hash(this.env.ADMIN_KEY+'/guest/'+slot+'/'+value);
    if(callback) {
      const probe=readCookie(req,cookieName+'-'+pending);
      if(!probe)return reply('Entre novamente pelo convite.',401);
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
    const valid=record&&record.until>Date.now()&&record.digest===await digest(session);
    if(req.method==='GET'&&path==='/'){
      if(valid)return asset(this.env,req,'/admin');
      const reason=url.searchParams.get('aviso');
      const message=reason==='negado'?'Confira se entrou no perfil convidado e se o administrador cadastrou seu e-mail no Spotify.':reason?'Login não concluído. Tente de novo.':'';
      return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/studio.css"><title>Convite · Música na Live</title>
        <body class="console signin"><main class="login-box"><p class="kicker">MÚSICA NA LIVE</p><h1>Seu widget</h1>
        <p>Entre com a conta do Spotify que recebeu o convite. O widget mostra a faixa atual na sua live.</p>
        <p>O acesso fica salvo para atualizar a música mesmo com o painel fechado. Você pode desconectar sua conta quando quiser.</p>
        <p role="status">${message}</p><br><a class="primary choice" href="${this.base}/entrar">Entrar com Spotify</a></main></body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8'}});
    }
    if(!valid)return reply('Entre novamente pelo convite.',401);
    if(req.method==='GET'&&path==='/api/admin')return this.settings();
    if(req.method==='GET'&&path==='/api/preview')return json(await this.playback());
    if(req.method==='POST'){
      if(path==='/rotate'){await this.db.delete('obs');this.overlayKey=null;return json({ok:true});}
      if(path==='/disconnect'){await this.clearAccount();await this.db.delete('session');return json({ok:true});}
      if(path==='/logout'){await this.db.delete(['session','flow']);return redirect(this.base,guestCookie(name,'',0));}
    }
    return reply('Página inexistente.',404);
  }
  async settings() {
    const account=await this.credentials();
    const data={connected:!!account,user:account?.user||'',configured:!!this.env.CLIENT_ID&&!!this.env.ALLOWED_USERS?.trim(),key:await this.overlay(),pages:pagesURL(this.env)};
    if(!this.guest){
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
      if (p==='/api/admin') return this.settings();
      if (p==='/api/preview') return json(await this.playback());
    }
    if (method==='POST') {
      if (p==='/authorize') return this.authorize(url,sessionHash);
      if (p==='/api/friends') return this.editFriends(req);
      if (p==='/disconnect') {await this.clearAccount(); return json({ok:true});}
      if (p==='/rotate') {await this.db.delete('obs'); this.overlayKey=null; return json({ok:true});}
      if (p==='/logout') {await this.db.delete(['session','flow']); return redirect('/',cookie('',0));}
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
    const {id,account_id}=await me.json();
    if(this.guest) {
      const binding=await this.db.get('binding');
      if(!account_id||(binding?binding!==account_id:!this.allowed(id)))return redirect('/?aviso=negado');
      if(!binding)await this.db.put('binding',account_id);
    } else if(!this.allowed(id))return redirect('/?aviso=negado');
    const user=this.guest?this.guest.user:id;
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
