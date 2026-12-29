const {app,BrowserWindow,ipcMain,powerMonitor}=require('electron'),path=require('path');
let w;
const {clipboard,safeStorage}=require('electron'),fs=require('fs'),crypto=require('crypto');
const file=()=>path.join(app.getPath('userData'),'script.bin');
const load=()=>{try{return JSON.parse(safeStorage.decryptString(fs.readFileSync(file())))}catch{return null}};
const store=g=>fs.writeFileSync(file(),safeStorage.encryptString(JSON.stringify(g)));
async function send(g,body){
  const r=await fetch(g.url,{method:'POST',body:JSON.stringify({key:g.key,...body})});
  const j=await r.json().catch(()=>{throw Error('The script did not answer. Check that access is set to Anyone.')});
  if(j.error)throw Error(j.error);
}
async function connect(){
  const url=clipboard.readText().trim();
  if(!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url))throw Error('Copy the web app link (it ends in /exec), then click Connect again.');
  const g={url,key:load()?.key||crypto.randomUUID(),sent:{}};
  await send(g,{events:[],remove:[]});store(g);return true;
}
async function sync({shoots,logs}){
  const g=load();if(!g)return false;
  const events=shoots.map(s=>{
    const t=s.from||s.time,ev={id:s.id,title:(s.done?'✓ ':'')+s.name,desc:s.desc+(s.edited?'\n\nEditing done':'')};
    if(!t)return {...ev,date:s.date};
    const a=+new Date(s.date+'T'+t);return {...ev,start:a,end:a+(s.mins||60)*60000}});
  for(const l of logs){const s=shoots.find(x=>x.id===l.id);
    if(s&&l.b-l.a>=60000)events.push({id:l.id+'-'+l.a,title:'Editing: '+s.name,desc:'',start:l.a,end:l.b,color:'9'})}
  const live=new Set(events.map(e=>e.id)),changed=events.filter(e=>g.sent[e.id]!==JSON.stringify(e)),remove=Object.keys(g.sent).filter(id=>!live.has(id));
  for(let i=0;i<changed.length||i<remove.length;i+=20){
    const ev=changed.slice(i,i+20),rm=remove.slice(i,i+20);
    await send(g,{events:ev,remove:rm});
    ev.forEach(e=>g.sent[e.id]=JSON.stringify(e));rm.forEach(id=>delete g.sent[id]);store(g);
  }
  return true;
}
let queue=Promise.resolve();
const run=fn=>queue=queue.then(fn).then(ok=>({ok}),e=>({error:e.message}));
ipcMain.handle('connect',()=>run(connect));
ipcMain.handle('sync',(_,s)=>run(()=>sync(s)));
if(!app.requestSingleInstanceLock())app.quit();
else{
app.on('second-instance',()=>{if(w){w.restore();w.focus()}});
app.whenReady().then(()=>{
  w=new BrowserWindow({width:1100,height:720,minWidth:760,minHeight:520,backgroundColor:'#1b1d21',autoHideMenuBar:true,
    webPreferences:{preload:path.join(__dirname,'preload.js'),backgroundThrottling:false}});
  w.removeMenu();w.loadFile('index.html');
  const stop=()=>w.webContents.executeJavaScript('pause()');
  powerMonitor.on('suspend',stop);powerMonitor.on('lock-screen',stop);
  ipcMain.handle('pin',()=>{w.setAlwaysOnTop(!w.isAlwaysOnTop());return w.isAlwaysOnTop()});
});
app.on('window-all-closed',()=>app.quit());
}
