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
  const meter=make('span','meter',info);
  meter.setAttribute('aria-hidden','true');
  for(let i=0;i<7;i++)make('i','',meter);
  const motion=make('div','motion',box);motion.setAttribute('aria-hidden','true');
  for(let i=0;i<5;i++)make('i','',motion);
  const lines=make('div','lines',info);
  function line(cls) {return make('span','run',make('div','clip '+cls,lines));}
  const title=line('title'), artists=line('artists');
  const timeline=make('div','timeline',info);
  const rail=make('div','rail',timeline), fill=make('span','fill',rail);
  const times=make('div','times',timeline), now=make('span','',times), total=make('span','',times);
  let track=null, anchor=0, tick=0, graphic=null, lastImage=null;
  const animations=new Map();
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  let disposed=false;
  function measure(){
    if(disposed)return;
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
      if(distance>0 && !reduced.matches){
        const speed=Math.min(102,Math.max(13,width*(el===title?.061:.05)));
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
      if(!reduced.matches) lines.animate([{opacity:0,transform:'translateY(4px)'},{opacity:1,transform:'none'}],{duration:320,easing:'ease-out'});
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
  window.addEventListener('pagehide',()=>{
    disposed=true;observer.disconnect();reduced.removeEventListener?.('change',measure);
    clearInterval(tick);graphic?.cancel();
    for(const slot of animations.values())slot.animation?.cancel();
    animations.clear();image.onload=image.onerror=null;
  },{once:true});
  return {theme,draw};
}
// Agenda só uma consulta por vez. No painel, economiza quando a aba está oculta.
// No OBS a captura é independente do foco da janela. Não use document.hidden ali.
function schedule(view,url,headers,notify,rank){
 const obs=document.body.classList.contains('obs');
 let stopped=false,timer=0,expiry=0,active=null,failures=0,blocked=0;
 const visible=()=>obs||!document.hidden;
 function cancel(){
   clearTimeout(timer);clearTimeout(expiry);
   const previous=active;active=null;previous?.abort();
 }
 function stop(){
   if(stopped)return;
   stopped=true;cancel();
   document.removeEventListener('visibilitychange',visibility);
   window.removeEventListener('pagehide',stop);
   view.draw(null);
 }
 function visibility(){
   if(stopped)return;
   if(!visible()){cancel();view.draw(null);}
   else if(!active){clearTimeout(timer);run();}
 }
 async function run(){
   if(stopped||active||!visible())return;
   if(blocked>Date.now()){timer=setTimeout(run,Math.min(2147483647,blocked-Date.now()));return;}
   const task=active=new AbortController();
   const timeout=setTimeout(()=>task.abort(),rank?17000:16000);
   let wait=rank?60000:6000;
   try{
     const r=await fetch(url,{headers,cache:'no-store',signal:task.signal});
     if(active!==task)return;
     if(!r.ok){
       const retry=Number(r.headers.get('Retry-After'));
       if(r.status===429||r.status===503)blocked=Date.now()+Math.max(0,retry||0)*1000;
       if(r.status===401||r.status===403)blocked=Date.now()+300000;
       throw Error(r.status===403?'Link inválido. Copie a URL novamente.':r.status===401?'Sessão expirada. Entre novamente.':'Serviço indisponível');
     }
     const data=await r.json();
     if(active!==task)return;
     failures=0;clearTimeout(expiry);
     if(rank){
       view.draw(data.rank);
       const stamp=data.rank?' · '+new Date(data.rank.at).toLocaleTimeString('pt-BR'):'';
       notify(data.status+(data.stale?' · último elo conhecido':'')+stamp);
       if(data.stale)expiry=setTimeout(()=>view.draw(null),Math.max(0,Math.min(180000,data.expiresIn||0)));
       wait=Math.max(60000,data.wait||60000);
     }else{
       if(data.track)data.track.position=Math.min(data.track.duration,data.track.position+(data.age||0));
       view.draw(data.track);notify(data.status);
       wait=Math.max(data.track?1500:10000,data.wait||6000);
     }
     if(wait>60000)blocked=Date.now()+wait;
   }catch(err){
     if(active!==task)return;
     clearTimeout(expiry);view.draw(null);
     notify(err.name==='AbortError'?'Tempo esgotado. Nova tentativa automática.':err.message);
     wait=Math.max(rank?60000:0,Math.min(120000,3000*2**Math.min(++failures,6)));
   }finally{
     clearTimeout(timeout);
     if(active===task){
       active=null;
       if(!stopped&&visible())timer=setTimeout(run,Math.min(2147483647,Math.max(wait,blocked-Date.now())));
     }
   }
 }
 if(!obs)document.addEventListener('visibilitychange',visibility);
 window.addEventListener('pagehide',stop);
 run();return stop;
}
export function poll(view,url,headers,onStatus=()=>{}){
 return schedule(view,url,headers,onStatus,false);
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
// Heráldica original. Todas as cores e todos os caminhos vêm de constantes locais.
let badgeSerial=0;
function insignia([,light,base,dark,n]){
 const id='crest'+(++badgeSerial),ref=k=>'url(#'+id+k+')';
 const sun=n>=8||n===4,top=sun?'#fff1b9':light,bronze=sun?'#c57b2f':base,shade=sun?'#623423':dark;
 const jewel=n===10?['#edffff','#45eaff','#2861ce','#071446']:['#fff',light,base,dark];
 const grad=(k,c,x=.22)=>'<linearGradient id="'+id+k+'" x2="'+x+'" y2="1">'+c.map((v,i)=>'<stop offset="'+i/(c.length-1)+'" stop-color="'+v+'"/>').join('')+'</linearGradient>';
 const path=(d,f,extra='')=>'<path d="'+d+'" fill="'+(f[0]==='#'?f:ref(f))+'" '+extra+'/>';
 const rim='stroke="'+shade+'" stroke-width="1.4" stroke-linejoin="round"';
 const feather=(x,y,b,h)=>`<g transform="translate(${x} ${y}) scale(${b} ${h})">
 ${path('M0 0Q21 19 64 22L78 48Q14 46 0 0Z','steel',rim)}
 ${path('M0 0Q33 23 65 22L69 31Q24 26 0 0Z','edge')}
 ${path('M7 10Q25 33 67 32L72 42Q29 39 7 10Z','azure')}
 ${path('M0 0Q14 16 49 24Q19 21 0 0Z','#fff')}
 </g>`;
 const wing=n===0?'':[
 n>=8?path('M83 75Q37 67 20 6Q54 37 85 37L73 43 57 39Q79 53 91 50Z','edge',rim):'',
 n>=5?path('M92 72 47 19Q79 37 89 31L80 48 100 63Z','steel',rim)+path('M47 19 83 41 80 48Z','edge'):'',
 n>=3?feather(n>=7?4:12,n>=7?29:40,1.12,n>=7?1.17:.88):'',
 feather(n>=3?14:26,n>=3?58:52,.84,.8),
 n>=2?feather(28,82,.72,.65):'',
 path('M92 109Q59 121 34 96Q50 130 96 125L110 144Z','steel',rim),
 path('M34 96Q53 117 84 112L91 118Q56 121 34 96Z','edge'),
 n>=6?path('M41 118Q61 134 84 128L94 139 65 136 71 132Z','edge'):'',
 n>=9?path('M7 63 14 77 11 83 4 74ZM30 11 35 23 31 27 27 18Z','stone'):''
 ].join('');
 const half=path('M110 30 154 56 142 95 110 141 78 95 66 56Z','steel',rim)+
 path('M110 30 154 56 134 63 110 43 86 63 66 56Z','edge')+
 path('M66 56 90 76 110 136 78 95Z','edge')+path('M154 56 130 76 110 136 142 95Z','edge')+
 path('M74 65 92 80 100 106Z M146 65 128 80 120 106Z','azure');
 const cuts=[
 'M110 54 137 77 110 109 83 77Z','M90 57H130L135 83 110 109 85 83Z',
 'M110 53 134 67 130 91 110 110 90 91 86 67Z','M110 48 136 75 110 111 84 75Z',
 'M110 48 138 73 110 113 82 73Z','M110 45 136 67 128 92 110 113 92 92 84 67Z',
 'M97 52H123L135 64V88L110 113 85 88V64Z','M92 54H128L141 71 110 114 79 71Z',
 'M110 43 137 73 125 98 110 114 95 98 83 73Z','M110 47 140 67 110 115 80 67Z','M110 40 137 72 110 115 83 72Z'];
 const crown=n<3?'':n>=8?path('M70 14 98 30 110 4 122 30 150 14 136 45 110 32 84 45Z','edge',rim)+path('M110 12 118 28 110 35 102 28Z','stone'):path('M79 43 110 14 141 43 110 29Z','edge',rim)+path('M110 20 118 29 110 35 102 29Z','stone');
 return `<svg viewBox="0 0 220 154" aria-hidden="true" fill="none">
 <defs>${grad('edge',['#fff',top,bronze,shade,top,'#fff',bronze,shade],.13)}
 ${grad('steel',[top,shade,'#101932','#06091a',shade,bronze,'#162033'],.48)}
 ${grad('azure',[light,base,dark,'#090d22',base])}${grad('stone',jewel,.4)}
 <clipPath id="${id}cut"><path d="${cuts[n]}"/></clipPath></defs>
 <g class="halo" stroke="${light}" opacity=".52"><circle cx="110" cy="77" r="64" stroke-dasharray="45 22.02"/><circle cx="110" cy="77" r="69" stroke-dasharray="1 11.75" stroke-width="2"/></g>
 ${wing}<g transform="translate(220 0) scale(-1 1)">${wing}</g>${half}${crown}
 ${path(cuts[n],'stone','stroke="'+jewel[1]+'" stroke-width="2"')}
 <g clip-path="${ref('cut')}">
 ${path('M78 71 96 72 110 115Z M110 43 96 72 78 71Z',jewel[2])}
 ${path('M110 43 124 72 142 71Z M110 115 124 72 142 71Z',jewel[3])}
 ${path('M110 43 96 72 124 72Z M110 115 96 72 105 86Z','#ffffff','opacity=".47"')}
 ${path('M110 115 124 72 105 86Z',jewel[3],'opacity=".57"')}
 ${path('M76 71 97 70 110 46 100 71 140 71 100 73 110 112 96 73Z','#fff','opacity=".68"')}
 <path class="shine" d="M32 35H51L11 120H-8Z" fill="#fff" opacity=".72"/></g>
 ${n===0?path('M97 76H123V82H97Z','#fff'):path('M110 119 118 130 110 145 102 130Z','edge')}
 <path class="spark" d="M133 46 135 59 149 61 135 63 133 76 131 63 117 61 131 59Z" fill="white"/>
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
 let current,last;
 return {theme(skin){box.className='rank '+(["eclipse","clear","compact","royal","blade","broadcast","orbit","ink"].includes(skin)?skin:'eclipse')},draw(rank){
   box.hidden=!rank;if(!rank){last=null;return;}
   const sig=JSON.stringify([rank.name,rank.tier,rank.division,rank.points,rank.wins,rank.losses,rank.queue]);
   if(sig===last)return;
   last=sig;
   const palette=tiers[rank.tier]||tiers.UNRANKED;
   if(palette!==current){
     current=palette;
     badge.innerHTML=insignia(palette);
     box.style.setProperty('--gem',palette[1]);box.style.setProperty('--flare',palette[2]);
     tier.textContent=palette[0];box.dataset.high=String(palette[4]>=8);
   }
   box.dataset.level=rank.tier;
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
 return schedule(view,'/api/rank',{Authorization:'Bearer '+key},status,true);
}
if (document.body.classList.contains('obs')) {
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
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


// Apenas nas prévias. A URL da fonte nunca recebe o fundo de teste.
for (const stage of document.querySelectorAll?.('.console .stage')||[]){
 const tools=make('div','tools');
 tools.setAttribute('role','group');tools.setAttribute('aria-label','Teste de fundo e tamanho');
 stage.before(tools);
 const buttons=[];
 for(const [bg,label] of [['dark','Escuro'],['light','Claro'],['tiles','Grade']]){
   const btn=make('button','',tools);btn.type='button';btn.textContent=label;buttons.push(btn);
   btn.setAttribute('aria-pressed',String(bg==='dark'));
   btn.onclick=()=>{stage.dataset.bg=bg;for(const b of buttons)b.setAttribute('aria-pressed',String(b===btn))};
 }
 const mini=make('button','',tools);mini.textContent='Pequeno';mini.type='button';mini.setAttribute('aria-pressed','false');
 mini.onclick=()=>{stage.dataset.mini=String(stage.dataset.mini!=='true');mini.setAttribute('aria-pressed',stage.dataset.mini)};
}
