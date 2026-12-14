import {themes,player,poll,rankPlayer,rankPoll} from './player.js';
const $=id=>document.getElementById(id);
const view=player($('player'));
let config=null, theme='glass', stop=null, paused=false, demoStart=performance.now(), demoPosition=63000;
const simulated={title:'Órbita de Saturno',artists:'Atlas Lunar',image:'/demo.svg',duration:223000,link:'',demo:true};
function note(text) {$('notice').textContent=text;}
async function call(route,method='GET',payload) {
  const options={method,cache:'no-store'};
  if(payload){options.body=JSON.stringify(payload);options.headers={'Content-Type':'application/json'};}
  const r=await fetch(route,options);
  if (!r.ok) throw new Error(r.status===401?'Sessão expirada. Recarregue o painel.':await r.text());
  return r.json();
}
function demoElapsed(){return (demoPosition+performance.now()-demoStart)%simulated.duration;}
function start() {
  stop?.(); stop=null;
  if(activeTab!=='music')return;
  const live=$('mode').value==='live';
  $('pause').hidden=live;
  if (live) stop=poll(view,'/api/preview',{},s=>{$('signal').textContent=s;});
  else {
    function render() {view.draw(paused?null:{...simulated,position:demoElapsed()});}
    $('signal').textContent=paused?'Pausa simulada · widget oculto':'Faixa de demonstração';
    $('pause').textContent=paused?'Retomar simulação':'Simular pausa';
    render();let id=0;
    const loop=()=>{clearTimeout(id);if(!paused&&!document.hidden)id=setTimeout(()=>{render();loop()},simulated.duration-demoElapsed()+50)};
    const visible=()=>{if(document.hidden)view.draw(null);else render();loop()};
    document.addEventListener('visibilitychange',visible);loop();
    stop=()=>{clearTimeout(id);document.removeEventListener('visibilitychange',visible);view.draw(null)};
  }
}
for (const [name,label] of Object.entries(themes)) {
  const row=document.createElement('label');row.className='choice';
  const radio=document.createElement('input');radio.type='radio';radio.name='theme';radio.value=name;radio.checked=name===theme;
  const display=document.createElement('span');display.textContent=label;
  const sample=document.createElement('i');sample.className='swatch '+name;sample.setAttribute('aria-hidden','true');
  row.append(radio,sample,display);$('themes').append(row);
  radio.onchange=()=>{theme=name;view.theme(name);$('manual').hidden=true;note('');};
}
$('mode').onchange=start;
$('pause').onclick=()=>{if (!paused) demoPosition=demoElapsed();else demoStart=performance.now();paused=!paused;start();};
$('host').onchange=()=>{$('manual').hidden=true;};
// O convidado nunca recebe a lista de perfis nem as chaves dos demais.
function friendsPanel(rows) {
  if(!Array.isArray(rows))return;
  let section=$('friends');
  if(!section){
    section=document.createElement('section');
    section.id='friends';section.className='controls connection';
    section.setAttribute('aria-labelledby','friendsTitle');
    section.innerHTML=`<div class="section-head"><h2 id="friendsTitle">Perfis de amigos</h2><strong id="count"></strong></div>
      <div><p>1. No <a class="quiet" target="_blank" rel="noopener noreferrer" href="https://developer.spotify.com/dashboard">Spotify for Developers</a>, abra o aplicativo e entre em <b>User Management</b>. Cadastre o nome e o e-mail da conta do seu amigo em <b>Add user</b>.</p>
      <p>2. Peça ao amigo que abra o perfil no Spotify e selecione <b>Compartilhar → Copiar link do perfil</b>. Cole o link abaixo.</p>
      <p>3. Clique em <b>Copiar convite</b> e envie o link em particular. Seu amigo usa a própria conta Spotify. Não há senha de convidado. Nunca compartilhe a chave do painel.</p></div>
      <form id="friendForm" class="actions"><label for="friendProfile">Perfil do Spotify</label>
      <input id="friendProfile" required maxlength="650" size="32" autocomplete="off" placeholder="Link do perfil ou ID de usuário">
      <button class="primary" id="addFriend">Adicionar perfil</button></form>
      <div class="actions"><button class="quiet" id="refreshFriends">Atualizar lista</button><span id="friendsNote" role="status"></span></div>
      <input hidden readonly id="inviteText" size="36" aria-label="Convite para copiar manualmente">
      <div id="friendRows"></div>`;
    $('manage').prepend(section);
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
function securityPanel(info) {
  if(!info)return;
  const section=document.createElement('section');
  section.className='connection';section.id='security';
  section.setAttribute('aria-labelledby','securityTitle');
  section.innerHTML=`<div><h2 id="securityTitle">Segurança do painel</h2>
    <p id="securityStatus"></p><p>A verificação protege a entrada do administrador. O OBS continua funcionando.</p></div>
    <button type="button" id="configureMfa"></button>
    <div class="controls" hidden id="mfaBox">
      <p>Faça a configuração fora da transmissão. Não compartilhe sua tela nem envie seus códigos.</p>
      <form id="mfaKey" class="actions" method="post" autocomplete="off">
        <label for="proof">Chave atual do painel</label>
        <input type="password" id="proof" maxlength="128" required autocomplete="off">
        <label id="currentLabel" for="currentOtp">Código do aplicativo</label>
        <input id="currentOtp" type="password" inputmode="numeric" size="8" maxlength="6" autocomplete="one-time-code">
        <button class="primary" id="mfaNext">Continuar</button>
      </form>
      <form id="mfaConfirm" hidden method="post" autocomplete="off">
        <p>1. No aplicativo autenticador, adicione uma conta com chave manual. Escolha código baseado em tempo, de 6 dígitos. Use o nome <b>HYAKKIZIN1</b>.</p>
        <p><label for="seed">Chave de configuração</label> <input id="seed" size="25" readonly></p>
        <p>2. Salve o código de recuperação no seu gerenciador de senhas. Ele aparece uma vez e permite recuperar o acesso com a chave do painel.</p>
        <p><label for="rescue">Código de recuperação</label> <input id="rescue" size="25" readonly></p>
        <p><label><input type="checkbox" id="saved" required> Guardei meu código de recuperação</label></p>
        <p>3. Confirme o código do celular em até 10 minutos. Depois, entre novamente com o próximo código.</p>
        <div class="actions"><label for="otpCode">Código de 6 dígitos</label>
        <input id="otpCode" inputmode="numeric" pattern="[0-9]{6}" type="password" size="8" maxlength="6" autocomplete="one-time-code" required>
        <button class="primary">Confirmar e ativar</button></div>
      </form>
      <button id="cancelSetup" type="button" class="quiet">Cancelar</button>
    </div>
    <details><summary>Atividade recente</summary><ol id="securityEvents"></ol></details>
    <span role="status" id="securityNote"></span>`;
  if($('security'))$('security').replaceWith(section);
  else $('manage').append(section);
  const active=info.enabled;
  $('securityStatus').textContent='Verificação em duas etapas '+(active?'ativada':'desativada');
  $('configureMfa').textContent=active?'Desativar verificação':'Configurar autenticador';
  $('currentOtp').required=active;
  $('currentOtp').hidden=$('currentLabel').hidden=!active;
  if(active)$('mfaNext').textContent='Desativar e sair';
  for(const item of info.events){
    const row=document.createElement('li');
    row.textContent=new Date(item.time).toLocaleString('pt-BR')+' · '+item.event;
    $('securityEvents').append(row);
  }
  if(!info.events.length)$('securityEvents').textContent='Nenhum evento registrado ainda.';
  const message=text=>{$('securityNote').textContent=text;};
  const wipe=()=>{
    for(const name of ['proof','currentOtp','otpCode','seed','rescue'])$(name).value='';
    $('saved').checked=false;
    $('mfaBox').hidden=$('mfaConfirm').hidden=true;
    $('configureMfa').hidden=$('mfaKey').hidden=false;
  };
  let timer, pending=false;
  const action=async data=>{
    if(pending)return;
    pending=true;message('');
    for(const b of section.querySelectorAll('button'))b.disabled=true;
    try{
      const result=await call('/api/security','POST',data);
      if(result.login){wipe();location.replace('/');return;}
      if(data.op==='begin'){
        $('mfaKey').hidden=true;$('mfaConfirm').hidden=false;
        $('seed').value=result.seed;$('rescue').value=result.recovery;
        timer=setTimeout(()=>{if(section.isConnected){wipe();message('Configuração expirada. Comece de novo.');}},600000);
      }
    }catch(e){message(e.message);}
    finally{pending=false;for(const b of section.querySelectorAll('button'))b.disabled=false;}
  };
  $('configureMfa').onclick=()=>{message('');$('configureMfa').hidden=true;$('mfaBox').hidden=false;$('proof').focus();};
  $('cancelSetup').onclick=()=>{clearTimeout(timer);wipe();action({op:'cancel'});};
  $('mfaKey').onsubmit=e=>{
    e.preventDefault();
    const key=$('proof').value,code=$('currentOtp').value;
    $('proof').value=$('currentOtp').value='';
    action({op:active?'disable':'begin',key,code});
  };
  $('mfaConfirm').onsubmit=e=>{
    e.preventDefault();
    const code=$('otpCode').value;$('otpCode').value='';
    action({op:'enable',code,saved:$('saved').checked});
  };
  window.onpagehide=()=>{clearTimeout(timer);wipe();};
}
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
const rankView=rankPlayer($('rankStage'));
const rankDemoLabel=document.createElement('label');
rankDemoLabel.id='rankDemoLabel';
rankDemoLabel.textContent='Simular elo';
const rankDemo=document.createElement('select');rankDemo.id='rankDemo';
for(const [tier,label] of Object.entries({IRON:'Ferro',BRONZE:'Bronze',SILVER:'Prata',GOLD:'Ouro',PLATINUM:'Platina',EMERALD:'Esmeralda',DIAMOND:'Diamante',MASTER:'Mestre',GRANDMASTER:'Grão-Mestre',CHALLENGER:'Desafiante',UNRANKED:'Sem elo'}))rankDemo.add(new Option(label,tier));
rankDemo.value='DIAMOND';
rankDemo.onchange=()=>{if($('rankMode').value==='demo')rankStart()};
rankDemoLabel.append(rankDemo);$('rankSignal').after(rankDemoLabel);
let endRank=null,activeTab='music';
function rankStart(){
  endRank?.();endRank=null;
  if(activeTab!=='league')return;
  const info=config?.league;
  rankDemoLabel.hidden=$('rankMode').value!=='demo';
  if($('rankMode').value==='demo'){
    rankView.draw({name:$('riotName').value.trim()||'HyaK#BR1',tier:rankDemo.value,...(rankDemo.value==='UNRANKED'?{}:{division:'II',points:({MASTER:283,GRANDMASTER:716,CHALLENGER:1284})[rankDemo.value]??74,wins:64,losses:42}),queue:$('queue').value});
    $('rankSignal').textContent='Simulação · Dados fictícios';
  }else if(!info?.key||!info.enabled){
    rankView.draw(null);
    $('rankSignal').textContent=info?.enabled?'Salve a conta antes de consultar.':'Falta cadastrar RIOT_API_KEY na Cloudflare.';
  }else endRank=rankPoll(rankView,info.key,t=>$('rankSignal').textContent=t);
}
function rankSetup(info){
  if(!info)return;
  if(info.name){
    $('riotName').value=info.name;$('platform').value=info.platform;$('queue').value=info.queue;
  }
  $('rankCopy').disabled=!info.key||!info.enabled;
  $('rankRotate').disabled=!info.key;
  $('rankManual').hidden=true;$('rankManual').value='';
  $('riotStatus').textContent=info.enabled?'Chave cadastrada. Confira o resultado em Riot ao vivo.':'Somente simulação disponível. Falta a chave da Riot.';
  rankStart();
}
$('rankMode').onchange=rankStart;
$('queue').onchange=$('riotName').oninput=$('platform').onchange=()=>{
  $('rankCopy').disabled=true;$('rankManual').hidden=true;
  if($('rankMode').value==='demo')rankStart();
  else{endRank?.();endRank=null;rankView.draw(null);$('rankSignal').textContent='Salve as alterações para consultar.'}
};
$('rankSkin').onchange=()=>{rankView.theme($('rankSkin').value);$('rankManual').hidden=true;$('rankManual').value=''};
async function changeRank(op){
 if(!config)return;
 const btn=$('rankSave');btn.disabled=true;$('rankRotate').disabled=true;
 try{
  const data=await call('/api/league','POST',{op,name:$('riotName').value,platform:$('platform').value,queue:$('queue').value});
  config.league=data;
  if(data.enabled)$('rankMode').value='live';
  rankSetup(data);note(op==='rotate'?'Chave do elo alterada. Atualize a URL no OBS.':'Conta salva. '+(data.enabled?'Confira a prévia ao vivo.':'Ative a chave da Riot para consultar a conta.'));
 }catch(e){note(e.message)}finally{btn.disabled=false;$('rankRotate').disabled=!config.league?.key}
}
$('rankForm').onsubmit=e=>{e.preventDefault();changeRank('save')};
$('rankRotate').onclick=()=>{if(confirm('Substituir o link do elo? A fonte antiga vai parar de funcionar.'))changeRank('rotate')};
$('rankCopy').onclick=async()=>{
 const url=new URL('/',location.origin);url.search=new URLSearchParams({obs:'true',tipo:'elo',tema:$('rankSkin').value});url.hash='k='+config.league.key;
 try{await navigator.clipboard.writeText(url.href);note('URL do elo copiada. Cole na fonte Navegador do OBS.')}
 catch{const i=$('rankManual');i.hidden=false;i.value=url.href;i.select();note('Pressione Ctrl+C para copiar a URL selecionada.')}
};
for(const btn of document.querySelectorAll('[data-tab]'))btn.onclick=()=>{
 activeTab=btn.dataset.tab;hideLog();
 for(const b of document.querySelectorAll('[data-tab]')){
   const active=b===btn;b.setAttribute('aria-pressed',String(active));$(b.dataset.tab).hidden=!active;
 }
 if(activeTab!=='manage'&&$('mfaBox')&&!$('mfaBox').hidden)$('cancelSetup').click();
 for(const k of ['manual','inviteText','rankManual'])if($(k)){$(k).hidden=true;$(k).value=''}
 $('pageTitle').firstChild.nodeValue=({music:'Música na live',league:'Elo na live',manage:'Meu estúdio'})[activeTab];
 $('account').hidden=activeTab!=='music';
 note('');stop?.();stop=null;if(activeTab==='music')start();rankStart();
};


const historyBox=document.createElement('section');historyBox.className='connection history';
historyBox.innerHTML='<div><h2>Histórico de conexões</h2><p>Privado · últimos 7 dias. Sem IP nem localização. O navegador e o sistema são estimativas. Consultas repetidas são agrupadas por 15 min. Contagens aproximadas se o serviço reiniciar. Arquivos públicos em cache ficam fora do histórico.</p></div><button id="showLog">Ver acessos</button><div id="logPrivate" hidden><div class="actions"><button id="logBack">Anterior</button><button id="logNext">Próxima</button><button id="logRefresh">Atualizar</button><span id="logNote" role="status"></span></div><div id="accessRows"></div></div>';
$('manage').append(historyBox);
let logPage=0,logSerial=0;
function hideLog(){
 logSerial++;$('accessRows').replaceChildren();$('logPrivate').hidden=true;$('showLog').textContent='Ver acessos';
}
async function fetchLog(page){
 const serial=++logSerial;
 $('logPrivate').hidden=false;$('showLog').textContent='Ocultar acessos';$('logNote').textContent='Carregando…';
 $('logNext').disabled=$('logBack').disabled=true;
 $('accessRows').replaceChildren();
 try{
   const result=await call('/api/access?page='+page);
   if(logSerial!==serial)return;
   logPage=page;$('logNote').textContent=result.entries.length?'Página '+(page+1):'Nenhuma conexão registrada nesta página.';
   $('logNext').disabled=!result.more;$('logBack').disabled=!page;
   for(const item of result.entries){
     const line=document.createElement('div');line.className='logLine';
     const stamp=v=>new Date(v).toLocaleString('pt-BR');
     for(const text of [stamp(item.first)+(item.hits>1?' até '+stamp(item.last):''),item.browser+' · '+item.os,item.kind+' · '+(item.method==='-'?'':item.method+' ')+item.status+' · '+item.hits+'×']){
       const el=document.createElement('span');el.textContent=text;line.append(el);
     }
     $('accessRows').append(line);
   }
 }catch(e){if(logSerial===serial)$('logNote').textContent=e.message}
}
$('showLog').onclick=()=>$('logPrivate').hidden?fetchLog(0):hideLog();
$('logRefresh').onclick=()=>fetchLog(0);$('logNext').onclick=()=>fetchLog(logPage+1);$('logBack').onclick=()=>fetchLog(Math.max(0,logPage-1));
window.addEventListener('pagehide',()=>{stop?.();endRank?.();hideLog()});document.addEventListener('visibilitychange',()=>{if(document.hidden)hideLog()});


async function setup() {
  config=await call('/api/admin');$('copy').disabled=false;
  $('pages').disabled=!config.pages;
  $('account').classList.toggle('ok',config.connected);
  $('account').textContent=config.connected?'Spotify conectado':'Spotify desconectado';
  $('details').textContent=config.connected?'Perfil autorizado · '+config.user:config.configured?'Entre com o perfil autorizado para exibir a música real.':'Adicione CLIENT_ID e ALLOWED_USERS nos ajustes do Worker.';
  $('connect').disabled=!config.configured;$('disconnect').hidden=!config.connected;
  $('connect').textContent=config.connected?'Reconectar':'Conectar Spotify';
  rankSetup(config.league);
  friendsPanel(config.friends);
  securityPanel(config.security);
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
