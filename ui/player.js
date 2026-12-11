export const themes={glass:'Vidro', minimal:'Pílula', vinil:'Vinil', card:'Capa grande', limpo:'Flutuante'};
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
  function measure() {
    for (const el of [title,artists]) {
      const distance=Math.ceil(el.scrollWidth-el.parentElement.clientWidth);
      const previous=Number(el.dataset.distance);
      if (previous===distance) continue;
      el.dataset.distance=String(distance);
      el.style.setProperty('--travel',-distance+'px');
      el.style.setProperty('--time',Math.max(6,distance/25+3)+'s');
      el.classList.toggle('moving',distance>1);
    }
  }
  const observer=new ResizeObserver(measure);
  observer.observe(lines); observer.observe(title.parentElement); observer.observe(artists.parentElement);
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
    if (!item) {track=null;clearInterval(tick);tick=0;graphic?.cancel();return;}
    const changed=!track || track.title!==item.title || track.artists!==item.artists || track.duration!==item.duration || track.link!==item.link;
    const drift=track?Math.abs(elapsed()-item.position):Infinity;
    track=item; anchor=performance.now();
    if (changed) {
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
      wait=Math.max(250,Math.min(60000,data.wait || 3000));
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
if (document.body.classList.contains('obs')) {
  const view=player(document.querySelector('#player'));
  view.theme(new URLSearchParams(location.search).get('tema'));
  const key=new URLSearchParams(location.hash.slice(1)).get('k');
  if (/^[A-Za-z0-9_-]{43}$/.test(key || '')) poll(view,'/api/track',{Authorization:'Bearer '+key});
}
