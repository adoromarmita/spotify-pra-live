import {themes,player,poll} from './player.js';
const $=id=>document.getElementById(id);
const base=location.pathname.match(/^\/amigos\/[\w-]{43}\/?$/)?.[0].replace(/\/$/,'')||'';
if(base)document.querySelector('header form').action=base+'/logout';
const view=player($('player'));
let config=null, theme='glass', stop=null, paused=false, demoStart=performance.now(), demoPosition=63000;
const simulated={title:'Órbita de Saturno',artists:'Atlas Lunar',image:'/demo.svg',duration:223000,link:'',demo:true};
function note(text) {$('notice').textContent=text;}
async function call(route,method='GET',payload) {
  const options={method,cache:'no-store'};
  if(payload){options.body=JSON.stringify(payload);options.headers={'Content-Type':'application/json'};}
  const r=await fetch(base+route,options);
  if (!r.ok) throw new Error(r.status===401?'Sessão expirada. Recarregue o painel.':await r.text());
  return r.json();
}
function demoElapsed(){return (demoPosition+performance.now()-demoStart)%simulated.duration;}
function start() {
  stop?.(); stop=null;
  const live=$('mode').value==='live';
  $('pause').hidden=live;
  if (live) stop=poll(view,base+'/api/preview',{},s=>{$('signal').textContent=s;});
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
// O convidado nunca recebe a lista de perfis nem as chaves dos demais.
function friendsPanel(rows) {
  if(base||!Array.isArray(rows))return;
  let section=$('friends');
  if(!section){
    section=document.createElement('section');
    section.id='friends';section.className='controls connection';
    section.setAttribute('aria-labelledby','friendsTitle');
    section.innerHTML=`<div class="section-head"><h2 id="friendsTitle">Perfis de amigos</h2><strong id="count"></strong></div>
      <div><p>1. No <a class="quiet" target="_blank" rel="noopener noreferrer" href="https://developer.spotify.com/dashboard">Spotify for Developers</a>, abra o aplicativo e entre em <b>User Management</b>. Cadastre o nome e o e-mail da conta do seu amigo em <b>Add user</b>.</p>
      <p>2. Peça ao amigo que abra o perfil no Spotify e selecione <b>Compartilhar → Copiar link do perfil</b>. Cole o link abaixo.</p>
      <p>3. Copie o convite e envie ao amigo. Ele entra com o Spotify dele, escolhe um tema e copia a própria URL do OBS. Guarde sua chave de administrador só para você.</p></div>
      <form id="friendForm" class="actions"><label for="friendProfile">Perfil do Spotify</label>
      <input id="friendProfile" required maxlength="650" size="32" autocomplete="off" placeholder="Link do perfil ou ID de usuário">
      <button class="primary" id="addFriend">Adicionar perfil</button></form>
      <div class="actions"><button class="quiet" id="refreshFriends">Atualizar lista</button><span id="friendsNote" role="status"></span></div>
      <input hidden readonly id="inviteText" size="36" aria-label="Convite para copiar manualmente">
      <div id="friendRows"></div>`;
    document.querySelector('.studio').append(section);
    const update=async (data,success)=>{
      $('friendsNote').textContent='Atualizando…';
      $('inviteText').hidden=true;
      try{
        if(data)await call('/api/friends','POST',data);
        friendsPanel((await call('/api/admin')).friends);
        $('friendsNote').textContent=success;
        if(data?.operation==='add')$('friendProfile').value='';
      }catch(e){$('friendsNote').textContent=e.message;}
    };
    $('friendForm').onsubmit=async event=>{
      event.preventDefault();
      $('addFriend').disabled=true;
      await update({operation:'add',profile:$('friendProfile').value.trim()},'Perfil adicionado. Copie o convite abaixo.');
      $('addFriend').disabled=$('friendRows').childElementCount>=5;
    };
    $('refreshFriends').onclick=()=>update(null,'Lista atualizada.');
    $('friendRows').onclick=async event=>{
      const button=event.target.closest('button');
      if(!button)return;
      const {slot,action,user}=button.dataset;
      if(action==='copy'){
        const link=location.origin+'/amigos/'+slot;
        $('inviteText').hidden=true;
        try{await navigator.clipboard.writeText(link);$('friendsNote').textContent='Convite copiado para '+user+'.';}
        catch{$('inviteText').value=link;$('inviteText').hidden=false;$('inviteText').select();$('friendsNote').textContent='Pressione Ctrl+C para copiar o convite.';}
      }else if(action==='remove'&&confirm('Remover '+user+'? O convite e as fontes desse amigo deixarão de funcionar. Para liberar a vaga no Spotify, remova também o cadastro em User Management.')){
        await update({operation:'remove',slot},'Acesso removido. Libere a vaga também no Spotify.');
      }
    };
  }
  $('count').textContent=rows.length+' de 5';
  $('addFriend').disabled=rows.length>=5;
  $('friendRows').replaceChildren();
  for(const friend of rows){
    const item=document.createElement('div');item.className='connection';
    const label=document.createElement('div');
    const name=document.createElement('bdi');name.textContent=friend.user;
    const status=document.createElement('p');status.textContent=friend.connected?'Spotify conectado':'Aguardando conexão';
    label.append(name,status);
    const actions=document.createElement('div');actions.className='actions';
    for(const [action,text] of [['copy','Copiar convite'],['remove','Remover']]){
      const button=document.createElement('button');button.type='button';button.textContent=text;
      button.className=action==='copy'?'primary':'quiet';
      Object.assign(button.dataset,{action,slot:friend.slot,user:friend.user});actions.append(button);
    }
    item.append(label,actions);$('friendRows').append(item);
  }
}
async function setup() {
  config=await call('/api/admin');$('copy').disabled=false;
  $('pages').disabled=!config.pages;
  $('account').textContent=config.connected?'● Spotify conectado':'○ Spotify desconectado';
  $('details').textContent=config.connected?'Perfil autorizado · '+config.user:config.configured?'Entre com o perfil autorizado para exibir a música real.':'Adicione CLIENT_ID e ALLOWED_USERS nos ajustes do Worker.';
  $('connect').disabled=!config.configured;$('disconnect').hidden=!config.connected;
  $('connect').textContent=config.connected?'Reconectar':'Conectar Spotify';
  friendsPanel(config.friends);
  $('manual').hidden=true;
}
$('copy').onclick=async ()=>{
  const link=new URL($('host').value==='pages'?config.pages:location.origin);
  link.search=new URLSearchParams({obs:'true',tema:theme});link.hash='k='+config.key;
  try {await navigator.clipboard.writeText(link.href);note('URL copiada. Cole na fonte Navegador do OBS.');}
  catch {$('manual').hidden=false;$('manual').value=link.href;$('manual').select();note('Pressione Ctrl+C para copiar a URL selecionada.');}
};
$('connect').onclick=async ()=>{try {location.assign(base?base+'/entrar':(await call('/authorize','POST')).url);} catch(e){note(e.message);}};
async function change(path,question,message) {
  if (!confirm(question)) return;
  try {await call(path,'POST');if(base&&path==='/disconnect'){location.replace(base);return;}await setup();note(message);start();} catch(e){note(e.message);}
}
$('disconnect').onclick=()=>change('/disconnect','Desconectar o Spotify e invalidar as URLs atuais do OBS?','Spotify desconectado. As URLs anteriores foram invalidadas.');
$('rotate').onclick=()=>change('/rotate','Trocar a chave? Será preciso colar uma nova URL em cada fonte do OBS.','Chave trocada. Copie a nova URL para o OBS.');
const alerts={cancelado:'Login cancelado.',oauth:'Falha no login. Confira o Client ID e a Redirect URI.',negado:'Conta recusada. Confira ALLOWED_USERS e o User Management do Spotify.',conectado:'Spotify conectado.'};
const aviso=new URLSearchParams(location.search).get('aviso');
if(base)alerts.negado='Confira se entrou com o perfil convidado e se o administrador adicionou seu e-mail no Spotify.';
if (Object.hasOwn(alerts,aviso)) {note(alerts[aviso]);history.replaceState(null,'',base||'/');}
setup().then(()=>{if(aviso==='conectado'){$('mode').value='live';start();}}).catch(e=>note(e.message));
start();
