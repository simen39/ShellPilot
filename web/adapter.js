'use strict';
(()=>{
 document.documentElement.classList.add('web-mode');
 const transferTitle=document.querySelector('#transferPanel .transfer-head > b');
 if(transferTitle){
  transferTitle.textContent='文件传输';
  const localRow=document.createElement('div');
  localRow.className='web-local-upload-row';
  const localLabel=document.createElement('b');
  localLabel.className='web-local-upload-label';
  localLabel.textContent='本地';
  const actions=transferTitle.parentNode.querySelector('.transfer-head-actions');
  transferTitle.parentNode.after(localRow);
  localRow.append(localLabel);
  if(actions)localRow.append(actions);
 }
 const dataListeners=new Set(),eventListeners=new Set(),progressListeners=new Set();let socket=null,socketReady=null,serverList=[];
 const api=async(url,options={})=>{const response=await fetch(url,{credentials:'same-origin',...options});if(response.status===401){if(location.pathname!=='/')location.assign('/');return{ok:false,error:'登录已过期，请重新登录'}}const type=response.headers.get('content-type')||'';return type.includes('application/json')?response.json():{ok:response.ok,data:null,error:response.ok?'':await response.text()}};
 const post=(url,value)=>api(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value??{})});
 const pick=({accept='*/*',multiple=false}={})=>new Promise(resolve=>{const input=document.createElement('input');input.type='file';input.accept=accept;input.multiple=multiple;input.onchange=()=>resolve([...input.files]);input.click()});
 async function uploadFile(file,dir){const r=await fetch('/api/files/upload?path='+encodeURIComponent(dir),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(file.name)},body:file});const value=await r.json();if(!value.ok)throw Error(value.error||'上传失败');return value.data.path}
 async function uploadClientFiles(files,dir){const out=[];for(const file of files)out.push(await uploadFile(file,dir));return out}
 function connectSocket(){
  if(socket&&socket.readyState<2)return socketReady;
  socketReady=new Promise(resolve=>{
   const protocol=location.protocol==='https:'?'wss:':'ws:';
   socket=new WebSocket(protocol+'//'+location.host+'/ws');
   socket.onopen=()=>resolve(true);
   socket.onerror=()=>resolve(false);
   socket.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch{return}const listeners=m.kind==='ssh:data'?dataListeners:m.kind==='ssh:event'?eventListeners:m.kind==='sftp:progress'?progressListeners:null;if(listeners)for(const fn of listeners)try{fn(m.data)}catch{}};
   socket.onclose=()=>{socket=null;setTimeout(connectSocket,1800)};
  });
  return socketReady;
 } function download(url,name){const a=document.createElement('a');a.href=url;a.download=name||'';document.body.appendChild(a);a.click();a.remove()}
 async function exportJson(url,file,key){const r=await fetch(url,{credentials:'same-origin'});if(!r.ok)throw Error('导出失败');const value=await r.json(),blob=new Blob([JSON.stringify(value,null,2)],{type:'application/json'});download(URL.createObjectURL(blob),file);setTimeout(()=>URL.revokeObjectURL(blob),30000);return{ok:true,data:{count:key==='groups'?value.groups?.reduce((n,g)=>n+(g.servers?.length||0),0)||0:value[key]?.length||0,groups:value.groups?.length||0}}}
 async function importFile(kind){const files=await pick({accept:kind==='servers'?'.json':'.json,.csv'});if(!files.length)return{ok:true,data:null};const f=files[0],text=await f.text(),url=kind==='servers'?'/api/servers/import':'/api/commands/import',headers={'Content-Type':f.name.toLowerCase().endsWith('.csv')?'text/csv':'application/json'};return fetch(url,{method:'POST',credentials:'same-origin',headers,body:text}).then(r=>r.json())}
 const shellpilot={
  servers:{list:()=>api('/api/servers'),save:d=>post('/api/servers/save',d),delete:id=>post('/api/servers/delete',{id}),deleteGroup:name=>post('/api/servers/delete-group',{name}),get:id=>api('/api/servers/get?id='+encodeURIComponent(id)),pickKey:async()=>{const f=(await pick({multiple:false}))[0];if(!f)return null;const r=await fetch('/api/keys/upload',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(f.name)},body:f}).then(x=>x.json());if(!r.ok)throw Error(r.error);return r.data},export:()=>exportJson('/api/servers/export','shellpilot-ssh.json','groups'),import:()=>importFile('servers')},
  commands:{list:o=>api('/api/commands/list?'+new URLSearchParams(o||{})),palette:()=>api('/api/commands/palette'),createCategory:name=>post('/api/commands/category-create',{name}),renameCategory:d=>post('/api/commands/category-rename',d),deleteCategory:name=>post('/api/commands/category-delete',{name}),clearAll:()=>post('/api/commands/clear'),reorderCategories:names=>post('/api/commands/reorder-categories',{names}),reorder:d=>post('/api/commands/reorder',d),save:d=>post('/api/commands/save',d),delete:id=>post('/api/commands/delete',{id}),toggleFavorite:d=>post('/api/commands/favorite',d),export:()=>exportJson('/api/commands/export','shellpilot-commands.json','commands'),import:()=>importFile('commands')},
  ssh:{connect:id=>post('/api/ssh/connect',{id}),shell:async o=>{await connectSocket();return post('/api/ssh/shell',typeof o==='string'?{sessionId:o}:o)},write:d=>post('/api/ssh/write',d),run:d=>post('/api/ssh/run',d),resize:d=>post('/api/ssh/resize',d),disconnect:id=>post('/api/ssh/disconnect',{sessionId:id}),exec:d=>post('/api/ssh/exec',d),monitor:id=>api('/api/ssh/monitor?sessionId='+encodeURIComponent(id)),sftpList:d=>api('/api/sftp/list?'+new URLSearchParams({sessionId:d.sessionId,path:d.remotePath||'.'})),sftpUpload:d=>post('/api/sftp/upload',d),sftpDownload:async d=>{const r=await post('/api/sftp/download',{sessionId:d.sessionId,remotePath:d.remotePath,localDir:window.shellpilotLocalPath||undefined});if(r.ok&&r.data?.downloadUrl)download(r.data.downloadUrl,d.remotePath.split('/').pop());return r},onSftpProgress:fn=>{progressListeners.add(fn);connectSocket();return()=>progressListeners.delete(fn)},onData:fn=>{dataListeners.add(fn);connectSocket();return()=>dataListeners.delete(fn)},onEvent:fn=>{eventListeners.add(fn);connectSocket();return()=>eventListeners.delete(fn)}},
  history:{list:()=>api('/api/history')},
  files:{home:async()=>{const r=await api('/api/files/home');window.shellpilotLocalPath=r.data;return r},list:async p=>{const r=await api('/api/files/list?path='+encodeURIComponent(p||''));if(r.ok)window.shellpilotLocalPath=r.data.path;return r},pickFiles:async dir=>{const files=await pick({multiple:true});return uploadClientFiles(files,dir||await api('/api/files/home').then(x=>x.data))},pathForFile:file=>file?.name||'',uploadClientFiles},
  appearance:{pickBackground:async()=>{const f=(await pick({accept:'image/*'}))[0];if(!f)return null;return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('读取图片失败'));r.readAsDataURL(f)})}},
  clipboard:{read:()=>navigator.clipboard.readText(),write:value=>navigator.clipboard.writeText(String(value??''))},
  openExternal:url=>{if(/^https:\/\//i.test(url))window.open(url,'_blank','noopener,noreferrer')}
 };
 window.shellpilot=shellpilot;
})();