const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const https = require('node:https');
const root = __dirname;
const configPath = path.join(root, 'private.json');
const tokens = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath,'utf8')) : { host: crypto.randomBytes(24).toString('hex'), guest: crypto.randomBytes(24).toString('hex') };
if (!fs.existsSync(configPath)) fs.writeFileSync(configPath, JSON.stringify(tokens,null,2));
const direct = process.env.WATCH_DIRECT === '1';
const port = Number(process.env.PORT || (direct ? 8443 : 8787));
const profilesPath = path.join(root, 'profiles.json');
let profiles = {};
try { profiles = JSON.parse(fs.readFileSync(profilesPath, 'utf8')); } catch {}
let state = { type:'none', src:'', playing:false, position:0, updated:Date.now(), revision:0 };
let sequence = 0;
const messages = [], signals = [];
function json(res, code, body) { res.writeHead(code, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}); res.end(JSON.stringify(body)); }
async function read(req) { let data=''; for await (const chunk of req) { data+=chunk; if(data.length>100000) throw Error('Too large'); } return JSON.parse(data || '{}'); }
function roleForToken(token) { return Object.keys(tokens).find(key=>tokens[key]===token); }
function role(req) { return roleForToken((req.headers.authorization || '').replace(/^Bearer /,'')); }
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json'};
let mediaRelay;
async function handler(req,res) {
 try {
  const url = new URL(req.url,'http://localhost');
  if (!url.pathname.startsWith('/api/')) {
    const name = url.pathname==='/' ? 'index.html' : url.pathname.slice(1);
    if (!['index.html','app.js','style.css'].includes(name)) return json(res,404,{});
    const file=path.join(root,'public',name); res.writeHead(200,{'Content-Type':types[path.extname(file)]}); return fs.createReadStream(file).pipe(res);
  }
  const user=role(req); if(!user) return json(res,401,{error:'Неверный ключ доступа'});
  if (req.method==='GET' && url.pathname==='/api/state') return json(res,200,{user,state,messages,profiles,transport:direct?'server':'webrtc',iceServers:direct?[]:process.env.TURN_URL ? [{urls:process.env.TURN_URL,username:process.env.TURN_USER,credential:process.env.TURN_PASSWORD}] : [{urls:'stun:stun.l.google.com:19302'}],signals:signals.filter(s=>s.to===user && s.id>Number(url.searchParams.get('after')||0))});
  if (req.method!=='POST') return json(res,405,{});
  const body=await read(req);
  if(url.pathname==='/api/playback') {
    if(!['none','youtube','video','screen'].includes(body.type)) return json(res,400,{});
    const src=String(body.src||'').slice(0,2000);
    if(body.type==='youtube' && !/^[\w-]{11}$/.test(src)) return json(res,400,{});
    if(body.type==='video' && !/^https?:\/\//i.test(src)) return json(res,400,{});
    state={type:body.type,src,playing:!!body.playing,position:Math.max(0,Number(body.position)||0),updated:Date.now(),revision:state.revision+1,owner:user};
    mediaRelay?.refresh();
  } else if(url.pathname==='/api/profile') {
    const name=String(body.name||'').trim();
    if (!name || name.length>40) return json(res,400,{error:'Имя должно содержать от 1 до 40 символов'});
    profiles[user]=name;
    fs.writeFileSync(profilesPath, JSON.stringify(profiles,null,2));
  } else if(url.pathname==='/api/chat') {
    messages.push({user,name:profiles[user] || (user==='host'?'Хозяин':'Гость'),text:String(body.text||'').slice(0,500),at:Date.now()}); if(messages.length>100) messages.shift();
  } else if(url.pathname==='/api/signal') {
    if(direct) return json(res,403,{});
    signals.push({id:++sequence,from:user,to:user==='host'?'guest':'host',data:body}); if(signals.length>150) signals.shift();
  } else return json(res,404,{});
  return json(res,200,{ok:true});
 } catch(e) { if(!res.headersSent) json(res,400,{error:'Ошибка запроса'}); else res.end(); }
}
const server = direct ? https.createServer({key:fs.readFileSync(path.join(root,'direct-key.pem')),cert:fs.readFileSync(path.join(root,'direct-cert.pem'))},handler) : http.createServer(handler);
if(direct) mediaRelay = require('./media-relay')(server,()=>state,roleForToken);
server.listen(port,'0.0.0.0',()=>{console.log(`WatchTogether: ${direct?'https':'http'}://localhost:${port}`); console.log(`Ваш ключ: ${tokens.host}`); console.log(`Ключ девушки: ${tokens.guest}`);});
