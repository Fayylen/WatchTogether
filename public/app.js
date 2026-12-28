const $=id=>document.getElementById(id);
let token=(location.hash.slice(1).split('&')[0])||localStorage.getItem('wt-token'),user='',current={},lastSignal=0,player,video,applying=false,pc,screen,iceServers=[],queued=[],polling=false;
let editingName=false, profiles={}, quality=1080, transport='webrtc';
let mediaSocket, recorder, mediaSource, sourceBuffer, mediaQueue=[], mediaUrl, reconnectTimer, mediaGeneration=0;
const notice=t=>$('notice').textContent=t;
async function api(endpoint,body){ const res=await fetch('/api/'+endpoint,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}); if(!res.ok) throw Error(res.status===401?'Неверный ключ доступа':'Ошибка сервера');return res.json(); }
function position(){return current.type==='youtube' ? player?.getCurrentTime?.()||0 : video?.currentTime||0;}
function change(play,at=position()){if(applying||!['video','youtube'].includes(current.type))return;api('playback',{type:current.type,src:current.src,playing:play,position:at}).catch(e=>notice(e.message));}
function getYoutube(){if(window.YT?.Player)return Promise.resolve();return new Promise(resolve=>{window.onYouTubeIframeAPIReady=resolve;let s=document.createElement('script');s.src='https://www.youtube.com/iframe_api';document.head.append(s);});}
let ytReady;
async function mount(s){
 applying=true; if(player?.destroy)player.destroy();player=null;video=null;$('stage').replaceChildren();$('qualityInfo').textContent='';stopRelay();current=s;
 if(s.type==='youtube'){
   const div=document.createElement('div');div.id='youtube';$('stage').append(div); const id=s.src; await (ytReady ||= getYoutube());if(current.type!=='youtube'||current.src!==id)return;
   player=new YT.Player(div,{videoId:id,playerVars:{playsinline:1,origin:location.origin},events:{onReady:()=>sync(current),onStateChange:e=>{if(e.data===1||e.data===2) change(e.data===1);},onError:e=>notice('YouTube: видео недоступно для встроенного просмотра ('+e.data+')')}});
 }else if(s.type==='video'){
   video=document.createElement('video');video.controls=true;video.playsInline=true;video.src=s.src;$('stage').append(video);video.onloadedmetadata=()=>sync(current);video.onplay=()=>change(true);video.onpause=()=>change(false);video.onseeked=()=>change(!video.paused);video.onerror=()=>notice('Ссылка должна вести непосредственно на видеофайл, например MP4. Для сайтов используй трансляцию экрана.');
 }else if(s.type==='screen'){
   video=document.createElement('video');video.autoplay=true;video.playsInline=true;video.controls=true;$('stage').append(video);if(screen&&s.owner===user){video.srcObject=screen;video.muted=true;showQuality(screen.getVideoTracks()[0]);if(transport==='server')openRelay('publish',s.src);}else{closePeer();if(transport==='server')openRelay('view',s.src);else await api('signal',{kind:'request',streamId:s.src});notice('Ожидание трансляции…');}
 }else{$('stage').textContent='Выберите видео или начните трансляцию';closePeer();}
 applying=false;
}
function sync(s){if(!['youtube','video'].includes(s.type))return;const target=s.position+(s.playing?Math.max(0,Date.now()-s.updated)/1000:0);applying=true;
 try{if(s.type==='youtube'&&player?.getCurrentTime){if(Math.abs(player.getCurrentTime()-target)>2)player.seekTo(target,true); const p=player.getPlayerState();if(s.playing&&p!==1&&p!==3)player.playVideo();if(!s.playing&&p===1)player.pauseVideo();}else if(video?.readyState){if(Math.abs(video.currentTime-target)>2)video.currentTime=target;if(s.playing&&video.paused)video.play().catch(()=>notice('Нажмите Play для начала просмотра'));if(!s.playing&&!video.paused)video.pause();}}finally{setTimeout(()=>applying=false,400);}}
function closePeer(){if(pc)pc.close();pc=null;queued=[];}
function stopRecorder(){if(recorder&&recorder.state!=='inactive')recorder.stop();recorder=null;}
function clearMediaSource(){mediaGeneration++;mediaQueue=[];sourceBuffer=null;mediaSource=null;if(mediaUrl)URL.revokeObjectURL(mediaUrl);mediaUrl=null;}
function stopRelay(){clearTimeout(reconnectTimer);stopRecorder();const socket=mediaSocket;mediaSocket=null;if(socket)socket.close();clearMediaSource();}
function openRelay(mode,streamId){
  stopRelay();
  const url=new URL('/media',location.href);url.protocol='wss:';url.searchParams.set('mode',mode);url.searchParams.set('stream',streamId);url.searchParams.set('token',token);
  const socket=new WebSocket(url);mediaSocket=socket;socket.binaryType='arraybuffer';
  socket.onmessage=event=>{if(socket!==mediaSocket)return;if(mode==='publish'){const command=JSON.parse(event.data);if(command.type==='viewer')startRecorder(socket);else if(command.type==='stop')stopRecorder();return;}if(typeof event.data==='string'){const command=JSON.parse(event.data);if(command.type==='start')startViewer(command.mime);else if(command.type==='waiting')notice('Ожидание трансляции…');return;}if(mediaQueue.length>=128){socket.close();return;}mediaQueue.push(event.data);appendMedia();};
  socket.onclose=()=>{if(mediaSocket!==socket)return;stopRecorder();clearMediaSource();notice('Переподключение к серверу…');reconnectTimer=setTimeout(()=>{if(current.type==='screen'&&current.src===streamId)openRelay(mode,streamId);},1500);};
  socket.onerror=()=>notice('Ошибка соединения с медиасервером');
}
function startRecorder(socket){
  stopRecorder();if(!screen)return;
  const mime=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(type=>MediaRecorder.isTypeSupported(type));
  if(!mime){notice('Видеокодек недоступен');return;}
  const bits=quality===1440?20000000:quality===1080?12000000:5000000;
  const active=new MediaRecorder(screen,{mimeType:mime,videoBitsPerSecond:bits,audioBitsPerSecond:192000});recorder=active;
  socket.send(JSON.stringify({type:'start',mime:active.mimeType.replace(/\s/g,'')}));
  active.ondataavailable=event=>{if(active===recorder&&event.data.size&&socket.readyState===WebSocket.OPEN){if(socket.bufferedAmount>16*1024*1024){socket.close();return;}socket.send(event.data);}};
  active.onerror=()=>notice('Не удалось кодировать трансляцию');active.start(250);notice('Трансляция через твой сервер');
}
function startViewer(mime){
  if(!window.MediaSource||!MediaSource.isTypeSupported(mime)){notice('Видеокодек трансляции не поддерживается');return;}
  clearMediaSource();const generation=mediaGeneration;const source=new MediaSource();mediaSource=source;mediaUrl=URL.createObjectURL(source);video.src=mediaUrl;
  source.addEventListener('sourceopen',()=>{if(generation!==mediaGeneration)return;try{sourceBuffer=source.addSourceBuffer(mime);sourceBuffer.addEventListener('updateend',appendMedia);appendMedia();}catch(e){notice(e.message);}});
  video.onresize=()=>{if(video.videoWidth&&video.videoHeight)$('qualityInfo').textContent=`Получаем: ${video.videoWidth} × ${video.videoHeight}`;};video.onplaying=()=>notice('Трансляция через твой сервер');
}
function appendMedia(){
  if(!sourceBuffer||sourceBuffer.updating||!mediaQueue.length)return;
  try{const buffered=sourceBuffer.buffered;if(buffered.length){const end=buffered.end(buffered.length-1);if(video.paused)video.play().catch(()=>{});if(end-video.currentTime>4)video.currentTime=Math.max(buffered.start(0),end-1.5);if(video.currentTime-buffered.start(0)>20){sourceBuffer.remove(buffered.start(0),video.currentTime-10);return;}}sourceBuffer.appendBuffer(mediaQueue.shift());}catch(e){notice('Переподключение видеопотока');mediaSocket?.close();}
}
function showQuality(track){if(!track)return;const s=track.getSettings();$('qualityInfo').textContent=s.width&&s.height?`${s.width} × ${s.height} · ${Math.round(s.frameRate||0)} FPS`:'';}
async function tuneSender(sender){if(sender.track?.kind!=='video')return;try{const params=sender.getParameters();if(!params.encodings?.length)return;const encoding=params.encodings[0];encoding.maxBitrate=quality===1440?20000000:quality===1080?12000000:5000000;encoding.maxFramerate=quality===720?30:60;encoding.scaleResolutionDownBy=1;params.degradationPreference='maintain-resolution';await sender.setParameters(params);}catch(error){console.warn('Video encoding settings unavailable',error);}}
function peer(){if(pc)pc.close();pc=new RTCPeerConnection({iceServers});const streamId=current.src;pc.onicecandidate=e=>{if(e.candidate)api('signal',{kind:'ice',streamId,candidate:e.candidate}).catch(console.error);};pc.ontrack=e=>{if(video){video.srcObject=e.streams[0];video.play().catch(()=>{});video.onresize=()=>{if(video.videoWidth&&video.videoHeight)$('qualityInfo').textContent=`Получаем: ${video.videoWidth} × ${video.videoHeight}`;};notice('Трансляция подключена');}};pc.onconnectionstatechange=()=>{if(pc?.connectionState==='failed')notice('Не удалось соединиться. Для этой сети нужен TURN-сервер.');};return pc;}
async function flushIce(){for(const candidate of queued)await pc.addIceCandidate(candidate);queued=[];}
async function signal(data){if(current.type!=='screen'||data.streamId!==current.src)return;switch(data.kind){case 'request':if(screen&&current.owner===user){queued=[];const p=peer();for(const t of screen.getTracks()){const sender=p.addTrack(t,screen);await tuneSender(sender);}await p.setLocalDescription(await p.createOffer());await api('signal',{kind:'offer',streamId:current.src,description:p.localDescription});}break;case 'offer':if(current.owner===user)break;{const p=peer();await p.setRemoteDescription(data.description);await flushIce();await p.setLocalDescription(await p.createAnswer());await api('signal',{kind:'answer',streamId:current.src,description:p.localDescription});}break;case 'answer':if(pc){await pc.setRemoteDescription(data.description);await flushIce();}break;case 'ice':if(pc?.remoteDescription)await pc.addIceCandidate(data.candidate);else queued.push(data.candidate);break;}}
async function poll(){if(polling||!token)return;polling=true;try{const data=await api('state?after='+lastSignal);user=data.user;iceServers=data.iceServers;transport=data.transport||'webrtc';profiles=data.profiles||{};$('login').hidden=true;const name=profiles[user];$('status').textContent=name?'Подключено • '+name:'Выбери имя';$('rename').hidden=!name;$('participants').textContent=[profiles.host,profiles.guest].filter(Boolean).join(' · ');if(!name||editingName){$('profile').hidden=false;$('room').hidden=true;return;}$('profile').hidden=true;$('room').hidden=false;const s=data.state;if(s.src!==current.src||s.type!==current.type||s.owner!==current.owner)await mount(s);current=s;sync(s);const box=$('messages');if(box.dataset.count!==String(data.messages.at(-1)?.at)){box.replaceChildren(...data.messages.map(m=>{const p=document.createElement('p');p.textContent=(m.name||profiles[m.user]||(m.user==='host'?'Хозяин':'Гость'))+': '+m.text;return p}));box.dataset.count=String(data.messages.at(-1)?.at);box.scrollTop=box.scrollHeight;}for(const item of data.signals){lastSignal=item.id;try{await signal(item.data)}catch(e){notice(e.message);}}}catch(e){$('status').textContent=e.message;if(e.message==='Неверный ключ доступа'){$('login').hidden=false;$('room').hidden=true;token='';}}finally{polling=false;}}
$('profile').onsubmit=async e=>{e.preventDefault();const name=$('displayName').value.trim();if(!name)return;try{await api('profile',{name});editingName=false;await poll();}catch(err){$('status').textContent=err.message;}};
$('rename').onclick=()=>{editingName=true;$('displayName').value=profiles[user]||'';$('profile').hidden=false;$('room').hidden=true;$('displayName').focus();};
$('login').onsubmit=e=>{e.preventDefault();token=$('token').value.trim();localStorage.setItem('wt-token',token);poll();};
$('open').onclick=async()=>{try{const src=$('source').value.trim();const u=new URL(src);const yt=u.hostname==='youtu.be'?u.pathname.split('/')[1]:/(^|\.)youtube\.com$/.test(u.hostname)?u.searchParams.get('v')||u.pathname.match(/\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1]:null;await api('playback',{type:yt?'youtube':'video',src:yt||src,position:0,playing:false});notice('');await poll();}catch(e){notice(e.message);}};
$('share').onclick=async()=>{try{if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Трансляция экрана доступна на компьютере через HTTPS или локальный клиент.');quality=Number($('quality').value)||1080;const fps=quality===720?30:60;const width=Math.round(quality*16/9);const next=await navigator.mediaDevices.getDisplayMedia({video:{width:{ideal:width,max:width},height:{ideal:quality,max:quality},frameRate:{ideal:fps,max:fps}},audio:true});if(screen){screen.getTracks().forEach(track=>track.stop());}closePeer();screen=next;const track=screen.getVideoTracks()[0];track.contentHint='detail';track.onended=()=>{$('stop').click();};showQuality(track);await api('playback',{type:'screen',src:String(Date.now()),playing:true,position:0});await poll();}catch(e){notice(e.message);}};
$('stop').onclick=async()=>{if(screen){screen.getTracks().forEach(t=>t.stop());screen=null;}closePeer();stopRelay();await api('playback',{type:'none',src:'',playing:false,position:0});await poll();};
$('chat').onsubmit=async e=>{e.preventDefault();const text=$('message').value.trim();if(text){await api('chat',{text});$('message').value='';poll();}};
if(token){localStorage.setItem('wt-token',token);history.replaceState(null,'',location.pathname);poll();}setInterval(poll,900);
