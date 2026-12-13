export const themes={glass:'Vidro', minimal:'Pílula', vinil:'Vinil', card:'Capa grande', limpo:'Flutuante',mono:'Minimalista',sakura:'Sakura',pulse:'Pulso',noir:'Noturno',wave:'Aurora'};
const make=(tag,cls,parent)=>{
  const node=document.createElement(tag); node.className=cls;
  if (parent) parent.append(node);
  return node;
};
const clock=ms=>{
  const sec=Math.floor(Math.max(0,ms)/1000);
  return String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');
};
// Quantização em 64 caixas de cor com apenas 256 amostras por capa.
function dominant(img) {
  const canvas=document.createElement('canvas'); canvas.width=canvas.height=16;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(img,0,0,16,16);
  const data=ctx.getImageData(0,0,16,16).data, bins=new Map();
  for (let i=0;i<data.length;i+=4) {
    if (data[i+3]<128) continue;
    const [r,g,b]=data.subarray(i,i+3);
    const code=(r>>6)*16+(g>>6)*4+(b>>6);
    const bin=bins.get(code) || [0,0,0,0];
    bin[0]++; bin[1]+=r; bin[2]+=g; bin[3]+=b; bins.set(code,bin);
  }
  const best=[...bins.values()].sort((a,b)=>b[0]-a[0])[0];
  return best ? best.slice(1).map(v=>Math.round(v/best[0])).join(' ') : '116 99 214';
}
export function player(root) {
  const box=make('article','player glass',root);
  box.setAttribute('aria-label','Música atual'); box.setAttribute('aria-hidden','true');
  const sleeve=make('div','sleeve',box);
  const image=make('img','art',sleeve); image.alt=''; image.crossOrigin='anonymous';
  const info=make('div','info',box);
  const credit=make('a','credit',info); credit.textContent='Spotify'; credit.target='_blank'; credit.rel='noopener noreferrer';
  const lines=make('div','lines',info);
  function line(cls) {return make('span','run',make('div','clip '+cls,lines));}
  const title=line('title'), artists=line('artists');
  const timeline=make('div','timeline',info);
  const rail=make('div','rail',timeline), fill=make('span','fill',rail);
  const times=make('div','times',timeline), now=make('span','',times), total=make('span','',times);
  let track=null, anchor=0, tick=0, graphic=null, lastImage=null;
  const animations=new Map();
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  function measure(){
    const width=box.getBoundingClientRect().width;
    if(!width)return;
    for(const el of [title,artists]){
      const overflow=Math.ceil(el.getBoundingClientRect().width-el.parentElement.getBoundingClientRect().width);
      const distance=overflow>1?overflow+2:0;
      const id=distance+'|'+el.textContent+'|'+Math.round(width)+'|'+reduced.matches;
      const old=animations.get(el);
      if(old?.id===id)continue;
      old?.animation?.cancel();
      el.classList.toggle('moving',distance>0);
      let animation;
      if(distance>0){
        const speed=Math.min(125,Math.max(16,width*(el===title?.067:.056)))*(reduced.matches?.6:1);
        const run=Math.max(1900,distance*1000/speed),pause=1450;
        const duration=run+2*pause;
        const end='translate3d('+-distance+'px,0,0)',start='translate3d(0px,0,0)';
        animation=el.animate([{transform:start,offset:0},{transform:start,offset:pause/duration,easing:'cubic-bezier(.1,0,.9,1)'},{transform:end,offset:1-pause/duration},{transform:end,offset:1}],{duration,iterations:Infinity,direction:'alternate'});
        if(!track)animation.pause();
      }
      animations.set(el,{id,animation});
    }
  }
  reduced.addEventListener?.('change',measure);
  document.fonts?.ready.then(measure);
  const observer=new ResizeObserver(measure);
  observer.observe(lines); observer.observe(title); observer.observe(artists); observer.observe(title.parentElement); observer.observe(artists.parentElement);
  function elapsed() {return Math.min(track.duration,track.position+performance.now()-anchor);}
  function showTime() {if (track) now.textContent=clock(elapsed());}
  function progress() {
    graphic?.cancel();
    const pos=elapsed(), pct=pos/track.duration, start='scaleX('+pct+')';
    fill.style.transform=start;
    graphic=fill.animate([{transform:start},{transform:'scaleX(1)'}],{duration:Math.max(1,track.duration-pos),easing:'linear',fill:'forwards'});
  }
  image.onload=()=>{image.hidden=false;try {box.style.setProperty('--cover',dominant(image));} catch {}};
  image.onerror=()=>{
    // Um CDN pode exibir a capa mas recusar leitura de pixels via CORS.
    if (image.crossOrigin==='anonymous' && lastImage) {
      image.removeAttribute('crossorigin'); image.src=lastImage;
    } else image.hidden=true;
  };
  function theme(value) {
    box.classList.remove(...Object.keys(themes));
    box.classList.add(Object.hasOwn(themes,value)?value:'glass');measure();
  }
  function draw(item) {
    box.classList.toggle('on',!!item);box.setAttribute('aria-hidden',String(!item));
    if (!item) {for(const o of animations.values())o.animation?.pause();track=null;clearInterval(tick);tick=0;graphic?.cancel();return;}
    const changed=!track || track.title!==item.title || track.artists!==item.artists || track.duration!==item.duration || track.link!==item.link;
    const drift=track?Math.abs(elapsed()-item.position):Infinity;
    track=item; anchor=performance.now();
    if (changed) {
      for(const o of animations.values())o.animation?.cancel();animations.clear();
      title.textContent=item.title; artists.textContent=item.artists;
      credit.textContent=item.demo?'Demonstração':'Spotify';
      if (/^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]{22}$/.test(item.link)) credit.href=item.link;
      else credit.removeAttribute('href');
      total.textContent=clock(item.duration);measure();
    }
    if (item.image!==lastImage) {
      lastImage=item.image;image.hidden=true;image.removeAttribute('src');
      box.style.removeProperty('--cover');image.crossOrigin='anonymous';
      if (item.image) image.src=item.image;
    }
    if (changed || drift>350 || !graphic) progress();
    showTime();
    if (!tick) tick=setInterval(showTime,1000);
  }
  return {theme,draw};
}
// Uma consulta por vez. A fonte retoma sozinha após uma falha de rede.
export function poll(view,url,headers,onStatus=()=>{}) {
  let stopped=false, timer=0, active=null, failures=0;
  async function update() {
    active=new AbortController();
    const abort=setTimeout(()=>active.abort(),16000);
    let wait=3000;
    try {
      const r=await fetch(url,{headers,cache:'no-store',signal:active.signal});
      if (!r.ok) throw new Error(r.status===403?'Chave da fonte inválida':r.status===401?'Sessão expirada. Entre novamente.':'Serviço indisponível');
      const data=await r.json();
      if (stopped) return;
      failures=0;
      if (data.track) data.track.position=Math.min(data.track.duration,data.track.position+(data.age || 0));
      view.draw(data.track);onStatus(data.status);
      wait=Math.max(data.track?2900:6500,Math.min(60000,data.wait || 3000));
    } catch (error) {
      if (stopped) return;
      view.draw(null);onStatus(error.name==='AbortError'?'Sem resposta do servidor':error.message);
      wait=Math.min(60000,3000*2**Math.min(++failures,5));
    } finally {
      clearTimeout(abort);
      if (!stopped) timer=setTimeout(update,wait);
    }
  }
  update();return ()=>{stopped=true;active?.abort();clearTimeout(timer);view.draw(null);};
}
const tiers={IRON:['Ferro','#e99778'],BRONZE:['Bronze','#ffad77'],SILVER:['Prata','#c7e2ed'],GOLD:['Ouro','#ffda72'],PLATINUM:['Platina','#77f4ed'],EMERALD:['Esmeralda','#6ef1aa'],DIAMOND:['Diamante','#93bcff'],MASTER:['Mestre','#de9afa'],GRANDMASTER:['Grão-Mestre','#ff767b'],CHALLENGER:['Desafiante','#89ebff'],UNRANKED:['Sem elo','#c8c9de']};
export function rankPlayer(root){
 const box=make('article','rank eclipse',root);
 box.hidden=true;
 box.innerHTML='<svg class="crest" viewBox="0 0 120 120" fill="none" aria-hidden="true"><defs><linearGradient id="gem" x2="0.4" y2="1"><stop stop-color="white"/><stop offset=".55" stop-color="currentColor"/><stop offset="1" stop-color="currentColor" stop-opacity=".4"/></linearGradient></defs><path d="M60 5 92 43 84 81 60 110 36 81 28 43Z" fill="#191628" stroke="currentColor" stroke-width="3"/><g fill="url(#gem)"><path d="M60 16 81 48 60 87 39 48Z"/><path d="m4 25 27 20 13 35-29-21 19 6-21-19Zm112 0L89 45 76 80l29-21-19 6 21-19Z"/><path d="m15 70 33 17 12 19 12-19 33-17-45 45Z"/></g><path d="M60 16v71L39 48Z" fill="#fff" opacity=".29"/><path d="m60 87 21-39-21 10-21-10Z" fill="#16132c" opacity=".5"/><path d="m60 33 9 14-9 14-9-14Z" fill="white"/></svg>';
 const info=make('div','rInfo',box),user=make('div','rUser',info),tier=make('strong','rTier',info),stats=make('div','rStats',info);
 const points=make('div','rPoints',box),num=make('b','',points),unit=make('span','',points);
 return {theme(skin){box.className='rank '+(['eclipse','clear','compact'].includes(skin)?skin:'eclipse')},draw(rank){
   box.hidden=!rank;if(!rank)return;
   const [label,color]=tiers[rank.tier]||tiers.UNRANKED;
   box.style.setProperty('--gem',color);
   const div=['MASTER','GRANDMASTER','CHALLENGER'].includes(rank.tier)?'':rank.division||'';
   user.textContent=rank.name;
   tier.textContent=(label+' '+div).trim();
   const played=rank.wins+rank.losses;
   stats.textContent=(rank.queue==='RANKED_FLEX_SR'?'Flex':'Solo/Duo')+(played?'   ·   '+rank.wins+'V  '+rank.losses+'D   ·   '+Math.round(rank.wins/played*100)+'%':'');
   num.textContent=rank.points??'—';unit.textContent='PDL';
 }};
}
export function rankPoll(view,key,status=()=>{}){
 let done=false,timer,active;
 async function go(){
  let wait=60000;
  active=new AbortController();
  const timeout=setTimeout(()=>active.abort(),17000);
  try{
   const r=await fetch('/api/rank',{headers:{Authorization:'Bearer '+key},cache:'no-store',signal:active.signal});
   if(!r.ok)throw Error(r.status===403?'Link do elo inválido. Copie a URL novamente.':'Falha ao consultar o elo.');
   const data=await r.json();
   if(done)return;
   view.draw(data.rank);
   status(data.status+(data.rank?' · '+new Date(data.rank.at).toLocaleTimeString('pt-BR'):''));
   wait=Math.max(60000,Math.min(3600000,data.wait||60000));
  }catch(e){if(!done){view.draw(null);status(e.name==='AbortError'?'A consulta demorou. Nova tentativa automática.':e.message)}}
  finally{clearTimeout(timeout);if(!done)timer=setTimeout(go,wait)}
 }
 go();return ()=>{done=true;active?.abort();clearTimeout(timer);view.draw(null)};
}
if (document.body.classList.contains('obs')) {
  const params=new URLSearchParams(location.search);
  const rank=params.get('tipo')==='elo';
  const root=document.querySelector('#player');
  if(rank)root.className='rankRoot';
  const view=rank?rankPlayer(root):player(root);
  view.theme(params.get('tema'));
  const key=new URLSearchParams(location.hash.slice(1)).get('k');
  if (/^[A-Za-z0-9_-]{43}$/.test(key || '')) {
    if(rank)rankPoll(view,key);else poll(view,'/api/track',{Authorization:'Bearer '+key});
  }
}
