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
// Tipos, paletas e insígnias autorais. O SVG só usa valores desta tabela interna.
const tiers={
 IRON:['Ferro','#e7b99e','#955c46','#40282e',1],
 BRONZE:['Bronze','#ffbf86','#dc7433','#622225',2],
 SILVER:['Prata','#dcf5ff','#7fa5c9','#2b4266',3],
 GOLD:['Ouro','#ffe39b','#faac28','#9a410c',4],
 PLATINUM:['Platina','#95faff','#2fb3c9','#224c81',5],
 EMERALD:['Esmeralda','#8dffce','#20dc90','#00605c',6],
 DIAMOND:['Diamante','#a4dcff','#508cff','#4524a6',7],
 MASTER:['Mestre','#efbdff','#c263ff','#591ba2',8],
 GRANDMASTER:['Grão-Mestre','#ffa798','#ff434f','#8c123e',9],
 CHALLENGER:['Desafiante','#ffe8aa','#ffb748','#8d4523',10],
 UNRANKED:['Sem elo','#e0e2ef','#8e97ae','#3b4159',0]
};
let badgeSerial=0;
function insignia(palette){
 const [,ice,mid,deep,n]=palette,id='medal'+(++badgeSerial);
 const metal=n>=8?'#ffdc91':ice,shadow=n>=8?'#88512a':deep;
 const gem=n===10?['#c6ffff','#39dfff','#2246c7']:[ice,mid,deep];
 const fill=k=>'url(#'+id+k+')';
 const gradient=(key,colors,x2=0)=>'<linearGradient id="'+id+key+'" x2="'+x2+'" y2="1">'+colors.map((c,i)=>'<stop offset="'+i/(colors.length-1)+'" stop-color="'+c+'"/>').join('')+'</linearGradient>';
 const wing=n===0?'':`<g>
 <path d="M64 59 9 ${n>=7?22:38} 24 65 51 82 22 72 42 98 76 108Z" fill="#0b1123" stroke="${shadow}" stroke-width="2"/>
 <path d="M65 60 8 ${n>=7?21:36} 39 56 62 69 26 63 46 77 64 81Z" fill="${fill('metal')}"/>
 <path d="M12 ${n>=7?26:39} 62 62 54 62Z M25 63 61 71 53 73Z" fill="#fff"/>
 <path d="M25 75 61 87 70 104 43 94Z" fill="${fill('blade')}"/>
 <path d="M29 77 63 91 48 88Z" fill="${metal}"/>
 ${n>=3?`<path d="M65 63 39 ${n>=8?6:18} 67 35 79 61Z" fill="${fill('blade')}" stroke="${ice}"/><path d="M41 ${n>=8?10:20} 58 33 66 55Z" fill="${ice}"/>`:''}
 ${n>=5?`<path d="M65 99 39 104 55 113 80 114 70 109 49 106Z" fill="${fill('metal')}"/><path d="M18 90 28 94 30 102 20 98Z" fill="${ice}"/>`:''}
 ${n>=8?`<path d="M56 44 13 5 30 38 47 46 27 24Z" fill="${fill('metal')}"/><path d="M6 52 19 71 7 66Z" fill="${ice}"/>`:''}
 </g>`;
 const star=n===0?'M75 71h30v7H75Z':n===1||n===2?'M90 56 104 74 90 91 76 74Z':n===6?'M90 50 105 63 103 84 90 98 77 84 75 63Z M90 61 83 68 84 81 90 88 96 81 97 68Z':'M90 47 96 67 109 73 96 79 90 100 84 79 71 73 84 67Z';
 return `<svg viewBox="0 0 180 146" fill="none" aria-hidden="true"><defs>
 ${gradient('metal',['#fff',metal,shadow,metal,'#fff',shadow],.36)}
 ${gradient('blade',[ice,mid,deep,'#101629',mid])}
 ${gradient('core',['#fff',...gem,'#141529'],.22)}
 ${gradient('steel',['#e7eeff','#546387','#16172a','#8397bd','#101226'])}
 </defs>
 <circle cx="90" cy="73" r="59" stroke="${ice}" opacity=".32" stroke-dasharray="62 31" transform="rotate(15 90 73)"/>
 <circle cx="90" cy="73" r="54" stroke="${metal}" opacity=".6" stroke-dasharray="1 7.48" stroke-width="3"/>
 ${wing}<g transform="translate(180 0) scale(-1 1)">${wing}</g>
 <path d="M90 14 134 52 125 99 90 138 55 99 46 52Z" fill="#091129" stroke="${fill('metal')}" stroke-width="3"/>
 <path d="M90 15 134 52 119 57 90 32 61 57 46 52Z M90 138 55 99 68 102 90 116 112 102 125 99Z" fill="${fill('steel')}"/>
 <path d="M90 25 127 54 119 96 90 125 61 96 53 54Z" stroke="${fill('metal')}" stroke-width="5" fill="#0e1028"/>
 <path d="M90 35 118 58 110 91 90 114 70 91 62 58Z" fill="${fill('core')}" stroke="${gem[0]}" stroke-width="1.6"/>
 <path d="M90 35 82 63 62 58 90 79 70 91 90 114Z" fill="#fff" opacity=".34"/>
 <path d="M118 58 90 79 110 91 90 114 97 81Z" fill="#0b1249" opacity=".51"/>
 <path d="M90 35 118 58 101 55Z M62 58 70 91 71 68Z" fill="white" opacity=".74"/>
 <path d="${star}" fill="white" fill-rule="evenodd"/>
 ${n>=4?`<path d="M70 24 90 ${n>=8?2:7} 110 24 90 17Z M90 122 99 131 90 143 81 131Z" fill="${fill('metal')}"/>`:''}
 ${n===10?`<path d="M60 8 78 16 90 1 102 16 120 8 108 31 90 22 72 31Z" fill="${fill('metal')}"/><path d="M90 8 96 16 90 22 84 16Z" fill="#a0f8ff"/>`:''}
 </svg>`;
}
export function rankPlayer(root){
 const box=make('article','rank eclipse',root);
 box.hidden=true;
 const badge=make('div','rBadge',box),info=make('div','rContent',box);
 const head=make('div','rHead',info),user=make('div','rUser',head),tag=make('span','rTag',head),queue=make('span','rQueue',head);
 const main=make('div','rHeadline',info),tier=make('strong','rTier',main),div=make('span','rDivision',main);
 const points=make('span','rPoints',main),num=make('b','',points),unit=make('span','',points);
 unit.textContent='PDL';
 const stats=make('div','rStats',info),wins=make('span','rWins',stats),losses=make('span','rLosses',stats);
 const bar=make('div','rBar',stats),won=make('i','',bar),rate=make('b','rRate',stats);
 const unplaced=make('span','rEmpty',info);
 unplaced.textContent='Sem classificação nesta fila';
 let current;
 return {theme(skin){box.className='rank '+(['eclipse','clear','compact'].includes(skin)?skin:'eclipse')},draw(rank){
   box.hidden=!rank;if(!rank)return;
   const palette=tiers[rank.tier]||tiers.UNRANKED;
   if(palette!==current){
     current=palette;
     badge.innerHTML=insignia(palette);
     box.style.setProperty('--gem',palette[1]);box.style.setProperty('--flare',palette[2]);
     tier.textContent=palette[0];box.dataset.high=String(palette[4]>=8);
   }
   const [nick,code]=rank.name.split('#');
   user.textContent=nick;tag.textContent=code?'#'+code:'';
   queue.textContent=rank.queue==='RANKED_FLEX_SR'?'Flex':'Solo/Duo';
   div.textContent=palette[4]<8&&palette[4]?rank.division||'':'';
   div.hidden=!div.textContent;
   const played=rank.wins+rank.losses;
   stats.hidden=!played;unplaced.hidden=palette[4]!==0;
   if(played){
     const pct=Math.round(rank.wins*100/played);
     wins.textContent=rank.wins+'V';losses.textContent=rank.losses+'D';
     rate.textContent=pct+'%';won.style.width=pct+'%';
   }
   points.hidden=!palette[4];num.textContent=String(rank.points??0);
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
