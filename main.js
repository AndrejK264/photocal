const {app,BrowserWindow,ipcMain,powerMonitor}=require('electron'),path=require('path');
let w;
const {shell,dialog,safeStorage}=require('electron'),fs=require('fs'),http=require('http'),crypto=require('crypto');
const file=()=>path.join(app.getPath('userData'),'google.bin');
const load=()=>{try{return JSON.parse(safeStorage.decryptString(fs.readFileSync(file())))}catch{return null}};
const store=g=>fs.writeFileSync(file(),safeStorage.encryptString(JSON.stringify(g)));
async function token(p){const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams(p)}),j=await r.json();
  if(!r.ok)throw Error(j.error_description||j.error);return j}
async function connect(){
  const pick=await dialog.showOpenDialog(w,{title:'Choose your Google client file',filters:[{name:'JSON',extensions:['json']}]});
  if(pick.canceled)return false;
  const c=JSON.parse(fs.readFileSync(pick.filePaths[0])).installed;
  if(!c)throw Error('Choose the file of a "Desktop app" client');
  const verifier=crypto.randomBytes(32).toString('base64url'),state=crypto.randomUUID(),srv=http.createServer();
  await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));
  const redirect_uri='http://127.0.0.1:'+srv.address().port;
  const code=new Promise((ok,no)=>{const t=setTimeout(()=>no(Error('Sign-in timed out')),180000);
    srv.on('request',(q,s)=>{const u=new URL(q.url,redirect_uri);if(u.searchParams.get('state')!==state)return s.end();
      clearTimeout(t);s.end('You can close this tab and return to Shoot Planner.');
      u.searchParams.get('code')?ok(u.searchParams.get('code')):no(Error('Sign-in was cancelled'))})});
  shell.openExternal('https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:c.client_id,redirect_uri,state,response_type:'code',access_type:'offline',prompt:'consent',
    scope:'https://www.googleapis.com/auth/calendar.app.created',code_challenge_method:'S256',code_challenge:crypto.createHash('sha256').update(verifier).digest('base64url')}));
  try{const t=await token({client_id:c.client_id,client_secret:c.client_secret,code:await code,code_verifier:verifier,redirect_uri,grant_type:'authorization_code'});
    store({id:c.client_id,secret:c.client_secret,refresh:t.refresh_token,cal:null,sent:{}});return true}
  finally{srv.close()}
}
async function sync({shoots,logs}){
  const g=load();if(!g)return false;
  const t=await token({client_id:g.id,client_secret:g.secret,refresh_token:g.refresh,grant_type:'refresh_token'});
  const api=(method,url,body)=>fetch('https://www.googleapis.com/calendar/v3/'+url,{method,headers:{Authorization:'Bearer '+t.access_token,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
  const must=r=>{if(!r.ok)throw Error('Google Calendar error '+r.status);return r};
  if(!g.cal){g.cal=(await must(await api('POST','calendars',{summary:'Shoot Planner'})).json()).id;store(g)}
  const base='calendars/'+encodeURIComponent(g.cal)+'/events',live=new Set(),timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const at=ms=>({dateTime:new Date(ms).toISOString(),timeZone});
  const events=shoots.map(s=>{
    const id=s.id.replace(/-/g,'');
    let start={date:s.date},end;const t0=s.from||s.time;
    if(t0){const a=+new Date(s.date+'T'+t0);start=at(a);end=at(a+(s.mins||60)*60000)}
    else{const d=new Date(s.date+'T00:00Z');d.setUTCDate(d.getUTCDate()+1);end={date:d.toISOString().slice(0,10)}}
    const ev={id,status:'confirmed',summary:(s.done?'✓ ':'')+s.name,description:s.desc+(s.edited?'\n\nEditing done':''),start,end};
    return ev});
  for(const l of logs){const s=shoots.find(x=>x.id===l.id);if(!s||l.b-l.a<60000)continue;
    events.push({id:'e'+l.id.replace(/-/g,'')+l.a.toString(32),status:'confirmed',summary:'Editing: '+s.name,colorId:'9',start:at(l.a),end:at(l.b)})}
  for(const ev of events){
    const id=ev.id,hash=JSON.stringify(ev);live.add(id);
    if(g.sent[id]===hash)continue;
    let r=await api('PUT',base+'/'+id,ev);if(r.status===404)r=await api('POST',base,ev);
    must(r);g.sent[id]=hash;store(g);
  }
  for(const id of Object.keys(g.sent))if(!live.has(id)){const r=await api('DELETE',base+'/'+id);if(![404,410].includes(r.status))must(r);delete g.sent[id];store(g)}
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
