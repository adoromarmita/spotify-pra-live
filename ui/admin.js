import {themes,player,poll} from './player.js';
const $=id=>document.getElementById(id);
const view=player($('player'));
let config=null, theme='glass', stop=null, paused=false, demoStart=performance.now(), demoPosition=63000;
const simulated={title:'Órbita de Saturno',artists:'Atlas Lunar',image:'/demo.svg',duration:223000,link:'',demo:true};
function note(text) {$('notice').textContent=text;}
async function call(route,method='GET') {
  const r=await fetch(route,{method,cache:'no-store'});
  if (!r.ok) throw new Error(r.status===401?'Sessão expirada. Recarregue o painel.':await r.text());
  return r.json();
}
function demoElapsed(){return (demoPosition+performance.now()-demoStart)%simulated.duration;}
function start() {
  stop?.(); stop=null;
  const live=$('mode').value==='live';
  $('pause').hidden=live;
  if (live) stop=poll(view,'/api/preview',{},s=>{$('signal').textContent=s;});
  else {
    function render() {view.draw(paused?null:{...simulated,position:demoElapsed()});}
    $('signal').textContent=paused?'Pausa simulada · widget oculto':'Faixa de demonstração';
    $('pause').textContent=paused?'Retomar simulação':'Simular pausa';
    render();const id=setInterval(render,3000);stop=()=>clearInterval(id);
  }
}
for (const [name,label] of Object.entries(themes)) {
  const row=document.createElement('label');row.className='choice';
  const radio=document.createElement('input');radio.type='radio';radio.name='theme';radio.value=name;radio.checked=name===theme;
  const display=document.createElement('span');display.textContent=label;
  const sample=document.createElement('i');sample.className='swatch '+name;sample.setAttribute('aria-hidden','true');
  row.append(radio,sample,display);$('themes').append(row);
  radio.onchange=()=>{theme=name;view.theme(name);$('manual').hidden=true;};
}
$('mode').onchange=start;
$('pause').onclick=()=>{if (!paused) demoPosition=demoElapsed();else demoStart=performance.now();paused=!paused;start();};
$('host').onchange=()=>{$('manual').hidden=true;};
async function setup() {
  config=await call('/api/admin');$('copy').disabled=false;
  $('pages').disabled=!config.pages;
  $('account').textContent=config.connected?'● Spotify conectado':'○ Spotify desconectado';
  $('details').textContent=config.connected?'Perfil autorizado · '+config.user:config.configured?'Entre com o perfil autorizado para exibir a música real.':'Adicione CLIENT_ID e ALLOWED_USERS nos ajustes do Worker.';
  $('connect').disabled=!config.configured;$('disconnect').hidden=!config.connected;
  $('connect').textContent=config.connected?'Reconectar':'Conectar Spotify';
  $('manual').hidden=true;
}
$('copy').onclick=async ()=>{
  const link=new URL($('host').value==='pages'?config.pages:location.origin);
  link.search=new URLSearchParams({obs:'true',tema:theme});link.hash='k='+config.key;
  try {await navigator.clipboard.writeText(link.href);note('URL copiada. Cole na fonte Navegador do OBS.');}
  catch {$('manual').hidden=false;$('manual').value=link.href;$('manual').select();note('Pressione Ctrl+C para copiar a URL selecionada.');}
};
$('connect').onclick=async ()=>{try {location.assign((await call('/authorize','POST')).url);} catch(e){note(e.message);}};
async function change(path,question,message) {
  if (!confirm(question)) return;
  try {await call(path,'POST');await setup();note(message);start();} catch(e){note(e.message);}
}
$('disconnect').onclick=()=>change('/disconnect','Desconectar o Spotify e invalidar as URLs atuais do OBS?','Spotify desconectado. As URLs anteriores foram invalidadas.');
$('rotate').onclick=()=>change('/rotate','Trocar a chave? Será preciso colar uma nova URL em cada fonte do OBS.','Chave trocada. Copie a nova URL para o OBS.');
const alerts={cancelado:'Login cancelado.',oauth:'Falha no login. Confira o Client ID e a Redirect URI.',negado:'Conta recusada. Confira ALLOWED_USERS e o User Management do Spotify.',conectado:'Spotify conectado.'};
const aviso=new URLSearchParams(location.search).get('aviso');
if (Object.hasOwn(alerts,aviso)) {note(alerts[aviso]);history.replaceState(null,'','/');}
setup().then(()=>{if(aviso==='conectado'){$('mode').value='live';start();}}).catch(e=>note(e.message));
start();
