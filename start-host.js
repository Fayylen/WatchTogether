const {spawn}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const folder=__dirname;
const children=[];
const stop=()=>{ for(const child of children) {if(!child.killed)child.kill();} process.exit(); };
process.on('SIGINT',stop);process.on('SIGTERM',stop);
async function main(){
  let existing=false;try{existing=(await fetch('http://127.0.0.1:8787')).ok;}catch{}
  if(!existing){const server=spawn(process.execPath,[path.join(folder,'server.js')],{cwd:folder,stdio:['ignore','pipe','inherit']});children.push(server);server.stdout.on('data',data=>process.stdout.write(data));await new Promise(resolve=>setTimeout(resolve,1500));}
  const tunnel=spawn(path.join(folder,'cloudflared.exe'),['tunnel','--url','http://127.0.0.1:8787','--no-autoupdate'],{cwd:folder,stdio:['ignore','pipe','pipe']});children.push(tunnel);
  let buffer='',written=false;
  const output=data=>{const str=data.toString();process.stdout.write(str);buffer=(buffer+str).slice(-20000);const url=buffer.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i)?.[0];if(!written&&url){written=true;const keys=JSON.parse(fs.readFileSync(path.join(folder,'private.json'),'utf8'));fs.writeFileSync(path.join(folder,'MY LINK.txt'),url+'/#'+keys.host+'\n');fs.writeFileSync(path.join(folder,'GUEST LINK.txt'),url+'/#'+keys.guest+'\n');console.log('\nYOUR LINK: MY LINK.txt\nGUEST LINK: GUEST LINK.txt\nKeep this window open.');}};
  tunnel.stdout.on('data',output);tunnel.stderr.on('data',output);tunnel.on('exit',()=>{console.log('Tunnel stopped.');stop();});
}
main().catch(e=>{console.error(e.message);stop();});
