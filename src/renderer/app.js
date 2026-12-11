const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];
const WINDOWS_DRIVES_PATH='shellpilot://windows-drives';
const state={view:'servers',category:'全部',page:1,pageSize:60,q:'',favoriteOnly:false,servers:[],commands:[],categories:[],total:0,pages:1,activeSession:null,activeServer:null,sessionReady:false,openSessions:new Map(),paletteCategory:'全部',paletteCommands:[],paletteQuery:'',selectedCommand:null,paletteValues:{},localPath:'',localDisplayPath:'',localParent:null,remotePath:'',remoteDisplayPath:'',remoteLoadGeneration:0,monitorInterface:'',monitorTimer:null,monitorGeneration:0,lastCpu:null,lastNetwork:null,networkRates:null,sidebarWidth:310};
const collapsedServerGroups=new Set();
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const terminalViews=new Map();
let terminal=null,fitAddon=null;
const commandValueKey=id=>`shellpilot.command-values.${id}`;
function rememberedCommandValues(command){const defaults=Object.fromEntries((command.params||[]).map(param=>[param.name,param.default??'']));try{return {...defaults,...JSON.parse(localStorage.getItem(commandValueKey(command.id))||'{}')}}catch{return defaults}}
function rememberCommandValues(command,values){try{localStorage.setItem(commandValueKey(command.id),JSON.stringify(values))}catch{}}

const appearanceDefaults={skin:'midnight',wallpaper:'none',wallpaperData:'',uiFontZh:'yahei',uiFontEn:'segoe',uiFontSize:14,terminalFontZh:'yahei',terminalFontEn:'consolas',terminalFontSize:13};
const uiFontsZh={yahei:'"Microsoft YaHei"',dengxian:'DengXian',simhei:'SimHei',simsun:'SimSun',noto:'"Noto Sans CJK SC"'};
const uiFontsEn={segoe:'"Segoe UI"',arial:'Arial',inter:'Inter',tahoma:'Tahoma',verdana:'Verdana',trebuchet:'"Trebuchet MS"'};
const terminalFontsZh={yahei:'"Microsoft YaHei"',dengxian:'DengXian',simsun:'NSimSun',noto:'"Noto Sans Mono CJK SC"'};
const terminalFontsEn={consolas:'Consolas',cascadia:'"Cascadia Mono"',lucida:'"Lucida Console"',courier:'"Courier New"',timesnewroman:'"Times New Roman"',jetbrains:'"JetBrains Mono"'};
const wallpaperPresets={aurora:'assets/backgrounds/aurora.svg',mountains:'assets/backgrounds/mountains.svg',geometry:'assets/backgrounds/geometry.svg'};
function readAppearanceSettings(){try{const stored=JSON.parse(localStorage.getItem('shellpilot.appearance')||'{}');const merged={...appearanceDefaults,...stored};return{...merged,skin:['midnight','mist','dawn','mint','paper'].includes(merged.skin)?merged.skin:'midnight',wallpaper:['none','aurora','mountains','geometry','custom'].includes(merged.wallpaper)?merged.wallpaper:'none',uiFontZh:uiFontsZh[merged.uiFontZh]?merged.uiFontZh:'yahei',uiFontEn:uiFontsEn[merged.uiFontEn]?merged.uiFontEn:'segoe',uiFontSize:Math.max(12,Math.min(20,Number(merged.uiFontSize)||14)),terminalFontZh:terminalFontsZh[merged.terminalFontZh]?merged.terminalFontZh:'yahei',terminalFontEn:terminalFontsEn[merged.terminalFontEn]?merged.terminalFontEn:'consolas',terminalFontSize:Math.max(10,Math.min(24,Number(merged.terminalFontSize)||13))}}catch{return{...appearanceDefaults}}}
let appearanceSettings=readAppearanceSettings();
function fontFamilyForTerminal(){return `${terminalFontsEn[appearanceSettings.terminalFontEn]||terminalFontsEn.consolas},${terminalFontsZh[appearanceSettings.terminalFontZh]||terminalFontsZh.yahei},monospace`;}
function hasTerminalWallpaper(settings=appearanceSettings){return settings.wallpaper==='custom'?!!settings.wallpaperData:!!wallpaperPresets[settings.wallpaper];}
function applyAppearance(settings=appearanceSettings){
  document.documentElement.dataset.skin=settings.skin;
  document.documentElement.style.setProperty('--ui-font-family',`${uiFontsEn[settings.uiFontEn]||uiFontsEn.segoe},${uiFontsZh[settings.uiFontZh]||uiFontsZh.yahei},sans-serif`);
  document.documentElement.style.setProperty('--ui-font-size',`${settings.uiFontSize}px`);
  const wallpaper=settings.wallpaper==='custom'?settings.wallpaperData:(wallpaperPresets[settings.wallpaper]||'');
  const output=$('#terminalOutput');
  if(output){output.style.backgroundImage=wallpaper?`url("${wallpaper}")`:'none';output.style.backgroundColor=settings.skin==='midnight'?'#060b13':'#fff';}
  document.body.classList.remove('has-wallpaper');
  for(const view of terminalViews.values()){
    view.terminal.options.fontFamily=fontFamilyForTerminal();
    view.terminal.options.fontSize=Number(settings.terminalFontSize);
    view.terminal.options.theme=terminalThemeForSkin(settings.skin,!!wallpaper);
    try{view.fitAddon.fit()}catch{}
  }
}
function openAppearanceSettings(){
  const root=$('#modalRoot');
  const uiSizeOptions=Array.from({length:9},(_,index)=>12+index).map(size=>`<option value="${size}">${size} px</option>`).join('');
  const terminalSizeOptions=Array.from({length:15},(_,index)=>10+index).map(size=>`<option value="${size}">${size} px</option>`).join('');
  root.innerHTML=`<div class="modal-backdrop"><div class="modal appearance-modal"><div class="modal-head"><h2>设置</h2><button type="button" class="icon-action" data-close>×</button></div><form id="appearanceForm"><div class="modal-body"><div class="form-grid"><div class="field"><label>界面字号</label><select name="uiFontSize">${uiSizeOptions}</select></div><div class="field"><label>界面配色</label><select name="skin"><option value="midnight">深色 · 午夜蓝</option><option value="mist">浅色 · 雾白</option><option value="dawn">浅色 · 晨光蓝</option><option value="mint">浅色 · 薄荷</option><option value="paper">浅色 · 米白纸感</option></select></div><div class="field"><label>终端中文字体</label><select name="terminalFontZh"><option value="yahei">微软雅黑</option><option value="dengxian">等线</option><option value="simsun">新宋体</option><option value="noto">Noto Sans Mono CJK SC</option></select></div><div class="field"><label>终端英文字体</label><select name="terminalFontEn"><option value="consolas">Consolas</option><option value="cascadia">Cascadia Mono</option><option value="lucida">Lucida Console</option><option value="courier">Courier New</option><option value="timesnewroman">Times New Roman</option><option value="jetbrains">JetBrains Mono</option></select></div><div class="field"><label>终端字号</label><select name="terminalFontSize">${terminalSizeOptions}</select></div><div class="field"><label>终端背景图片</label><select name="wallpaper"><option value="none">无背景图</option><option value="aurora">内置 · 极光</option><option value="mountains">内置 · 山峦</option><option value="geometry">内置 · 几何</option><option value="custom">本地图片（已选）</option><option value="pick">选择本地图片…</option></select></div><div class="field"><label>界面中文字体</label><select name="uiFontZh"><option value="yahei">微软雅黑</option><option value="dengxian">等线</option><option value="simhei">黑体</option><option value="simsun">宋体</option><option value="noto">Noto Sans CJK SC</option></select></div><div class="field"><label>界面英文字体</label><select name="uiFontEn"><option value="segoe">Segoe UI</option><option value="arial">Arial</option><option value="inter">Inter</option><option value="tahoma">Tahoma</option><option value="verdana">Verdana</option><option value="trebuchet">Trebuchet MS</option></select></div></div></div><div class="modal-foot"><button type="button" class="btn ghost" data-close>取消</button><button class="btn primary">保存设置</button></div></form></div></div>`;
  const form=$('#appearanceForm');
  let wallpaperData=appearanceSettings.wallpaperData||'';
  let previousWallpaper=appearanceSettings.wallpaper;
  for(const [key,value] of Object.entries(appearanceSettings)){const input=form.elements.namedItem(key);if(input)input.value=String(value);}
  form.elements.wallpaper.querySelector('[value="custom"]').disabled=!wallpaperData;
  form.elements.wallpaper.onchange=async()=>{const selected=form.elements.wallpaper.value;if(selected==='pick'){try{const data=await window.shellpilot.appearance.pickBackground();if(data){wallpaperData=data;form.elements.wallpaper.querySelector('[value="custom"]').disabled=false;form.elements.wallpaper.value='custom';previousWallpaper='custom'}else form.elements.wallpaper.value=previousWallpaper}catch(error){form.elements.wallpaper.value=previousWallpaper;toast(error.message,true)}}else previousWallpaper=selected};
  root.querySelectorAll('[data-close]').forEach(button=>button.onclick=()=>root.innerHTML='');
  form.onsubmit=event=>{event.preventDefault();if(form.elements.wallpaper.value==='custom'&&!wallpaperData){toast('请先选择终端背景图片',true);return}appearanceSettings={skin:form.elements.skin.value,wallpaper:form.elements.wallpaper.value,wallpaperData,uiFontZh:form.elements.uiFontZh.value,uiFontEn:form.elements.uiFontEn.value,uiFontSize:Number(form.elements.uiFontSize.value),terminalFontZh:form.elements.terminalFontZh.value,terminalFontEn:form.elements.terminalFontEn.value,terminalFontSize:Number(form.elements.terminalFontSize.value)};try{localStorage.setItem('shellpilot.appearance',JSON.stringify(appearanceSettings));applyAppearance();root.innerHTML=''}catch(error){toast('设置保存失败，背景图片可能过大',true)}};
}
function initPaletteResize(){
  const dock=$('#terminalCommandDock'),handle=$('#paletteResizeHandle'),button=$('#paletteCollapse');
  if(!dock||!handle||!button)return;
  const minHeight=210;
  let savedHeight=Number(localStorage.getItem('shellpilot.palette.height.v2'))||null;
  let collapsed=localStorage.getItem('shellpilot.palette.collapsed')==='true';
  const maxHeight=()=>Math.max(minHeight,Math.floor(window.innerHeight*0.72));
  const setHeight=value=>{savedHeight=Math.max(minHeight,Math.min(maxHeight(),Math.round(value)));dock.style.flexBasis=`${savedHeight}px`;dock.classList.add('user-resized');};
  const setCollapsed=value=>{collapsed=value;dock.classList.toggle('collapsed',collapsed);button.classList.toggle('is-collapsed',collapsed);button.title=collapsed?'展开快捷命令区域':'折叠快捷命令区域';button.setAttribute('aria-label',button.title);button.setAttribute('aria-expanded',String(!collapsed));localStorage.setItem('shellpilot.palette.collapsed',String(collapsed));if(!collapsed){if(savedHeight)setHeight(savedHeight);else dock.style.flexBasis='auto'}requestAnimationFrame(fitTerminal);};
  setCollapsed(collapsed);
  button.onclick=()=>setCollapsed(!collapsed);
  let drag=null;
  handle.addEventListener('pointerdown',event=>{if(collapsed)return;drag={pointerId:event.pointerId,startY:event.clientY,startHeight:dock.getBoundingClientRect().height};handle.setPointerCapture(event.pointerId);document.body.classList.add('resizing-palette');event.preventDefault();});
  handle.addEventListener('pointermove',event=>{if(!drag)return;setHeight(drag.startHeight+drag.startY-event.clientY);requestAnimationFrame(fitTerminal);});
  const finish=event=>{if(!drag)return;if(event.pointerId!==undefined&&event.pointerId!==drag.pointerId)return;drag=null;document.body.classList.remove('resizing-palette');localStorage.setItem('shellpilot.palette.height.v2',String(savedHeight));};
  handle.addEventListener('pointerup',finish);handle.addEventListener('pointercancel',finish);
}

function initSidebarResize(){
  const sidebar=$('#sidebar'),layout=$('#appLayout'),handle=$('#sidebarResizeHandle'),toggle=$('#sidebarToggle');
  if(!sidebar||!layout||!handle||!toggle)return;
  state.sidebarWidth=Math.max(260,Math.min(470,Number(localStorage.getItem('shellpilot.sidebar.width'))||310));
  const apply=()=>{sidebar.style.width=layout.classList.contains('sidebar-collapsed')?'0px':`${state.sidebarWidth}px`;toggle.textContent=layout.classList.contains('sidebar-collapsed')?'›':'‹';toggle.title=layout.classList.contains('sidebar-collapsed')?'展开侧栏':'折叠侧栏';requestAnimationFrame(fitTerminal)};
  const collapse=value=>{layout.classList.toggle('sidebar-collapsed',value);localStorage.setItem('shellpilot.sidebar.collapsed',String(value));apply()};
  collapse(localStorage.getItem('shellpilot.sidebar.collapsed')==='true');
  toggle.onclick=()=>collapse(!layout.classList.contains('sidebar-collapsed'));
  toggle.addEventListener('pointerdown',event=>event.stopPropagation());
  let drag=null;
  handle.addEventListener('pointerdown',event=>{if(layout.classList.contains('sidebar-collapsed'))return;drag={id:event.pointerId,startX:event.clientX,startWidth:sidebar.getBoundingClientRect().width};handle.setPointerCapture(event.pointerId);document.body.classList.add('resizing-sidebar');event.preventDefault()});
  handle.addEventListener('pointermove',event=>{if(!drag)return;state.sidebarWidth=Math.max(260,Math.min(470,drag.startWidth+event.clientX-drag.startX));apply()});
  const finish=event=>{if(!drag||event.pointerId!==drag.id)return;drag=null;document.body.classList.remove('resizing-sidebar');localStorage.setItem('shellpilot.sidebar.width',String(state.sidebarWidth))};
  handle.addEventListener('pointerup',finish);handle.addEventListener('pointercancel',finish);
}

function formatBytes(value){if(!Number.isFinite(value)||value<0)return '—';const units=['B','KB','MB','GB'];let n=value,index=0;while(n>=1024&&index<units.length-1){n/=1024;index++}return `${n.toFixed(index?1:0)} ${units[index]}`}
function formatDuration(seconds){let n=Math.max(0,Math.floor(seconds));const days=Math.floor(n/86400);n%=86400;const h=String(Math.floor(n/3600)).padStart(2,'0'),m=String(Math.floor(n%3600/60)).padStart(2,'0'),s=String(n%60).padStart(2,'0');return days?`${days}天 ${h}:${m}:${s}`:`${h}:${m}:${s}`}
function parseMonitorOutput(text){
  const block=name=>{const match=text.match(new RegExp(`__SP_${name}__\\s*([\\s\\S]*?)(?=\\n__SP_[A-Z]+__|$)`));return match?match[1].trim():''};
  const boot=block('BOOT').split(/\r?\n/).find(Boolean)||'';
  const uptime=Number.parseFloat(block('UP'))||0;
  const cpuLine=block('CPU').split(/\r?\n/)[0]||'';
  const cpuValues=cpuLine.trim().split(/\s+/).slice(1).map(Number);
  const mem=block('MEM').split(/\s+/).map(Number);
  const network={};
  for(const line of block('NET').split(/\r?\n/).slice(2)){const match=line.trim().match(/^([^:]+):\s*(.*)$/);if(!match)continue;const n=match[2].trim().split(/\s+/).map(Number);if(n.length>=9)network[match[1].trim()]={rx:n[0],tx:n[8]}}
  return{boot,uptime,cpuValues,memTotal:mem[0]||0,memAvailable:mem[1]||0,network};
}
function renderMonitor(data,sessionId){
  const elapsed=state.lastMonitorAt?Math.max(.5,(Date.now()-state.lastMonitorAt)/1000):0;
  const cpu=data.cpuValues;
  if(state.lastCpu&&cpu.length){const old=state.lastCpu,total=cpu.reduce((a,b)=>a+b,0)-old.reduce((a,b)=>a+b,0),idle=(cpu[3]||0)+(cpu[4]||0)-(old[3]||0)-(old[4]||0);const percent=total>0?Math.max(0,Math.min(100,(total-idle)/total*100)):0;$('#cpuUsage').textContent=`${percent.toFixed(0)}%`;$('#cpuBar').style.width=`${percent}%`}
  state.lastCpu=cpu;
  if(data.memTotal){const used=Math.max(0,data.memTotal-data.memAvailable),percent=used/data.memTotal*100;$('#memoryUsage').textContent=`${percent.toFixed(0)}%`;$('#memoryBar').style.width=`${percent}%`;$('#memoryDetail').textContent=`${formatBytes(used*1024)} / ${formatBytes(data.memTotal*1024)}`}
  if(data.boot)$('#systemBootTime').textContent=data.boot;else if(data.uptime)$('#systemBootTime').textContent=new Date(Date.now()-data.uptime*1000).toLocaleString();
  $('#systemUptime').textContent=formatDuration(data.uptime);
  const select=$('#monitorInterface'),names=Object.keys(data.network);
  const previous=state.monitorInterface;
  if(names.length){if(!names.includes(state.monitorInterface))state.monitorInterface=names.find(name=>!/^lo$/.test(name))||names[0];select.disabled=false;select.innerHTML=names.map(name=>`<option value="${esc(name)}" ${name===state.monitorInterface?'selected':''}>${esc(name)}</option>`).join('')}
  else{state.monitorInterface='';select.disabled=true;select.innerHTML='<option value=""></option>'}
  const counters={};for(const [name,count] of Object.entries(data.network)){const old=state.lastNetwork?.[name];counters[name]={rx:count.rx,tx:count.tx,rxRate:old&&elapsed>0?Math.max(0,(count.rx-old.rx)/elapsed):0,txRate:old&&elapsed>0?Math.max(0,(count.tx-old.tx)/elapsed):0}}
  state.lastNetwork=Object.fromEntries(Object.entries(data.network).map(([name,item])=>[name,{rx:item.rx,tx:item.tx}]));state.networkRates=counters;
  const selected=counters[state.monitorInterface];$('#networkRx').textContent=selected?`${formatBytes(selected.rxRate)}/s`:'—';$('#networkTx').textContent=selected?`${formatBytes(selected.txRate)}/s`:'—';
  state.lastMonitorAt=Date.now();
  if(previous!==state.monitorInterface)localStorage.setItem('shellpilot.monitor.interface',state.monitorInterface);
}
async function pollMonitor(sessionId,generation){if(generation!==state.monitorGeneration||state.monitorBusy||state.activeSession!==sessionId||!state.sessionReady)return;state.monitorBusy=true;try{const data=parseMonitorOutput(result(await window.shellpilot.ssh.monitor(sessionId)));if(generation===state.monitorGeneration&&state.activeSession===sessionId)renderMonitor(data,sessionId)}catch{}finally{if(generation===state.monitorGeneration)state.monitorBusy=false}}
function startMonitor(sessionId){clearInterval(state.monitorTimer);const generation=++state.monitorGeneration;state.monitorInterface=localStorage.getItem('shellpilot.monitor.interface')||'';state.lastCpu=null;state.lastNetwork=null;state.lastMonitorAt=0;state.monitorBusy=false;pollMonitor(sessionId,generation);state.monitorTimer=setInterval(()=>pollMonitor(sessionId,generation),2000)}
function stopMonitor(){clearInterval(state.monitorTimer);state.monitorTimer=null;state.monitorGeneration++;state.monitorBusy=false;state.lastCpu=null;state.lastNetwork=null;state.networkRates=null;$('#monitorInterface').disabled=true;$('#monitorInterface').innerHTML='<option value=""></option>';$('#systemBootTime').textContent='—';$('#systemUptime').textContent='—';$('#cpuUsage').textContent='—';$('#cpuBar').style.width='0';$('#memoryUsage').textContent='—';$('#memoryBar').style.width='0';$('#memoryDetail').textContent='等待连接';$('#networkRx').textContent='—';$('#networkTx').textContent='—'}

function formatFileDate(seconds){if(!seconds)return '—';try{return new Date(seconds*1000).toLocaleDateString()}catch{return '—'}}
function fileIcon(item){return item.type==='drive'?'💽':item.type==='directory'?'📁':'📄'}
async function loadLocalFiles(localPath=state.localDisplayPath||state.localPath){
  try{
    if(!localPath)localPath=localHomePath(await window.shellpilot.files.home());
    const data=result(await window.shellpilot.files.list(localPath));
    state.localPath=data.path;state.localDisplayPath=data.displayPath||data.path;state.localParent=data.parent;
    $('#localPath').value=state.localDisplayPath;$('#localPath').title=state.localDisplayPath;$('#localParent').disabled=!data.parent;
    $('#localFiles').innerHTML=data.rows.length?data.rows.map(item=>'<div class="file-entry '+esc(item.type)+'" data-file-path="'+esc(item.path)+'" data-file-type="'+item.type+'" draggable="'+(item.type==='file')+'"><button class="file-name" data-open-local="'+esc(item.path)+'" data-type="'+item.type+'" title="'+esc(item.name)+'"><span>'+fileIcon(item)+'</span><b>'+esc(item.name)+'</b></button><small>'+(item.type==='directory'?'文件夹':item.type==='drive'?'磁盘':formatBytes(item.size))+'</small>'+(item.type==='file'?'<span class="file-transfer-progress"><i></i></span>':'')+'</div>').join(''):'<div class="file-empty">空目录</div>';
    $('#localFiles').querySelectorAll('[data-open-local]').forEach(button=>{button.ondblclick=()=>{if(button.dataset.type==='directory'||button.dataset.type==='drive')loadLocalFiles(button.dataset.openLocal)}});
    bindFileDrags($('#localFiles'),'local');
  }catch(error){$('#localFiles').innerHTML='<div class="file-empty">'+esc(error.message)+'</div>'}
}
async function loadRemoteFiles(remotePath=state.remoteDisplayPath||state.remotePath){
  const generation=++state.remoteLoadGeneration,sessionId=state.activeSession,session=state.openSessions.get(sessionId);
  if(!session?.ready){state.remotePath='';state.remoteDisplayPath='';$('#remotePath').value='';$('#remotePath').placeholder='连接 SSH 后输入远程路径';$('#remoteFiles').innerHTML='<div class="file-empty">连接 SSH 后浏览远程文件</div>';return}
  try{
    const data=result(await window.shellpilot.ssh.sftpList({sessionId,remotePath:remotePath||'.'}));
    if(generation!==state.remoteLoadGeneration||String(sessionId)!==String(state.activeSession))return;
    state.remotePath=data.path;state.remoteDisplayPath=data.displayPath||data.path;session.remotePath=data.path;
    $('#remotePath').value=state.remoteDisplayPath;$('#remotePath').title=state.remoteDisplayPath;$('#remotePath').placeholder='输入远程目录路径并按 Enter 跳转';
    $('#remoteFiles').innerHTML=data.rows.length?data.rows.map(item=>`<div class="file-entry ${item.type}" data-file-path="${esc(item.path)}" data-file-type="${item.type}" draggable="${item.type==='file'}"><button class="file-name" data-open-remote="${esc(item.path)}" data-type="${item.type}" title="${esc(item.name)}"><span>${fileIcon(item)}</span><b>${esc(item.name)}</b></button><small>${item.type==='directory'?'文件夹':formatBytes(item.size)}</small>${item.type==='file'?`<button class="file-download" data-download="${esc(item.path)}" title="下载到本地目录">↓</button><span class="file-transfer-progress"><i></i></span>`:''}</div>`).join(''):'<div class="file-empty">空目录</div>';
    $('#remoteFiles').querySelectorAll('[data-open-remote]').forEach(button=>{button.ondblclick=()=>{if(button.dataset.type==='directory')loadRemoteFiles(button.dataset.openRemote)}});
    $('#remoteFiles').querySelectorAll('[data-download]').forEach(button=>button.onclick=()=>downloadRemoteFile(button.dataset.download));bindFileDrags($('#remoteFiles'),'remote');
  }catch(error){if(generation===state.remoteLoadGeneration&&String(sessionId)===String(state.activeSession))$('#remoteFiles').innerHTML=`<div class="file-empty">${esc(error.message)}</div>`}
}
function bindFileDrags(root,side){root.querySelectorAll('.file-entry[draggable="true"]').forEach(row=>row.addEventListener('dragstart',event=>{event.dataTransfer.effectAllowed=side==='local'?'copy':'copy';event.dataTransfer.setData(side==='local'?'application/x-shellpilot-local':'application/x-shellpilot-remote',row.dataset.filePath);event.dataTransfer.setData('text/plain',row.dataset.filePath)}))}
async function uploadLocalFile(localPath){if(!state.sessionReady)throw new Error('请先连接 SSH 服务器');result(await window.shellpilot.ssh.sftpUpload({sessionId:state.activeSession,localPath,remotePath:state.remotePath||'.'}));toast(`已上传 ${localPath.split(/[\\/]/).pop()}`);await loadRemoteFiles(state.remotePath)}
async function downloadRemoteFile(remotePath){if(!state.localPath||state.localPath===WINDOWS_DRIVES_PATH)await loadLocalFiles(localHomePath(await window.shellpilot.files.home()));const name=remotePath.split('/').pop(),localPath=state.localPath.replace(/[\\/]+$/,'')+'\\'+name;const resultData=result(await window.shellpilot.ssh.sftpDownload({sessionId:state.activeSession,remotePath,localPath}));toast(`已下载到 ${resultData.path}`);await loadLocalFiles(state.localDisplayPath||state.localPath)}
function updateSftpProgress(progress){
  const root=$(progress.direction==='upload'?'#localFiles':'#remoteFiles');
  const target=progress.direction==='upload'?progress.localPath:progress.remotePath;
  const row=[...root.querySelectorAll('.file-entry')].find(item=>item.dataset.filePath===target);
  if(!row)return;
  let bar=row.querySelector('.file-transfer-progress');
  if(!bar){bar=document.createElement('span');bar.className='file-transfer-progress';bar.innerHTML='<i></i>';row.append(bar)}
  const fill=bar.querySelector('i');
  const percent=progress.status==='complete'?100:Math.max(0,Math.min(100,Number(progress.percent)||0));
  bar.className='file-transfer-progress'+(progress.status==='progress'?' active':progress.status==='complete'?' complete':progress.status==='error'?' failed':'');
  fill.style.width=percent+'%';
  const state=progress.status==='progress'?(progress.direction==='upload'?'上传中':'下载中'):progress.status==='complete'?(progress.direction==='upload'?'上传完成':'下载完成'):progress.status==='error'?'上传下载失败或中断':'空闲';
  bar.title=state+(progress.status==='progress'?' '+percent+'%':'');bar.setAttribute('aria-label',bar.title);
}
window.shellpilot.ssh.onSftpProgress(updateSftpProgress);

function initFileTransfer(){
  const remote=$('#remoteFiles'),local=$('#localFiles');
  remote.addEventListener('dragover',event=>{const types=[...event.dataTransfer.types].map(type=>type.toLowerCase());if(types.includes('application/x-shellpilot-local')||types.includes('files')){event.preventDefault();event.dataTransfer.dropEffect='copy';remote.classList.add('drag-over')}});
  remote.addEventListener('dragleave',()=>remote.classList.remove('drag-over'));
  remote.addEventListener('drop',async event=>{event.preventDefault();remote.classList.remove('drag-over');try{const paths=[];const internal=event.dataTransfer.getData('application/x-shellpilot-local');if(internal)paths.push(internal);const incoming=Array.from(event.dataTransfer.files||[]);if(incoming.length&&window.shellpilot.files.uploadClientFiles){paths.push(...await window.shellpilot.files.uploadClientFiles(incoming,state.localPath));await loadLocalFiles(state.localPath)}else for(const file of incoming){const p=window.shellpilot.files.pathForFile(file);if(p&&!paths.includes(p))paths.push(p)}for(const p of paths)await uploadLocalFile(p)}catch(error){toast(error.message,true)}});
  local.addEventListener('dragover',event=>{if([...event.dataTransfer.types].includes('application/x-shellpilot-remote')){event.preventDefault();event.dataTransfer.dropEffect='copy';local.classList.add('drag-over')}});
  local.addEventListener('dragleave',()=>local.classList.remove('drag-over'));
  local.addEventListener('drop',async event=>{const remotePath=event.dataTransfer.getData('application/x-shellpilot-remote');if(!remotePath)return;event.preventDefault();local.classList.remove('drag-over');try{await downloadRemoteFile(remotePath)}catch(error){toast(error.message,true)}});
  $('#uploadFiles').onclick=async()=>{try{const paths=await window.shellpilot.files.pickFiles(state.localPath);await loadLocalFiles(state.localPath);for(const path of paths)await uploadLocalFile(path)}catch(error){toast(error.message,true)}};
  $('#localPath').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();const target=event.currentTarget.value.trim();if(target)loadLocalFiles(target==='此电脑'?WINDOWS_DRIVES_PATH:/^[a-z]:$/i.test(target)?`${target}\\`:target);else toast('请输入本地目录路径',true)}});
  $('#remotePath').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();const target=event.currentTarget.value.trim();if(target)loadRemoteFiles(target);else toast('请输入远程目录路径',true)}});
  $('#localParent').onclick=()=>{if(state.localParent)loadLocalFiles(state.localParent)};
  $('#remoteParent').onclick=()=>{if(!state.remotePath)return;const parts=state.remotePath.split('/').filter(Boolean);parts.pop();loadRemoteFiles('/'+parts.join('/'))};
  $('#refreshLocal').onclick=()=>loadLocalFiles();$('#refreshRemote').onclick=()=>loadRemoteFiles();
  $('#monitorInterface').onchange=()=>{state.monitorInterface=$('#monitorInterface').value;localStorage.setItem('shellpilot.monitor.interface',state.monitorInterface);const item=state.networkRates?.[state.monitorInterface];$('#networkRx').textContent=item?`${formatBytes(item.rxRate)}/s`:'—';$('#networkTx').textContent=item?`${formatBytes(item.txRate)}/s`:'—'};
}

function toast(msg,error=false){const n=document.createElement('div');n.className='toast'+(error?' error':'');n.textContent=msg;$('#toastRoot').append(n);setTimeout(()=>n.remove(),3500)}
function result(r){if(!r?.ok)throw new Error(r?.error||'操作失败');return r.data}
function localHomePath(value){return typeof value==='string'?value:result(value)}
function confirmThemed(message,{title='确认删除',confirmText='删除'}={}){
  return new Promise(resolve=>{
    const root=$('#modalRoot'),overlay=document.createElement('div'),previousFocus=document.activeElement;
    overlay.className='confirm-layer';
    overlay.innerHTML=`<div class="modal confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="confirmTitle"><div class="modal-head"><h2 id="confirmTitle">${esc(title)}</h2></div><div class="modal-body"><p class="confirm-message">${esc(message)}</p></div><div class="modal-foot"><button type="button" class="btn ghost" data-confirm-cancel>取消</button><button type="button" class="btn primary danger" data-confirm-ok>${esc(confirmText)}</button></div></div>`;
    root.append(overlay);
    const finish=value=>{document.removeEventListener('keydown',onKeyDown,true);overlay.remove();if(previousFocus?.isConnected)previousFocus.focus();resolve(value)};
    const onKeyDown=event=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();finish(false)}};
    document.addEventListener('keydown',onKeyDown,true);
    overlay.querySelector('[data-confirm-cancel]').onclick=()=>finish(false);
    overlay.querySelector('[data-confirm-ok]').onclick=()=>finish(true);
    overlay.addEventListener('click',event=>{if(event.target===overlay)finish(false)});
    overlay.querySelector('[data-confirm-ok]').focus();
  });
}
function showView(v){state.view=v;['commands','servers','history','terminal'].forEach(k=>$('#'+k+'View').classList.toggle('hidden',k!==v));$$('.nav').forEach(n=>n.classList.toggle('active',n.dataset.view===v));if(v==='servers')loadServers();if(v==='history')loadHistory();if(v==='commands')loadCommands();if(v==='terminal'){loadPalette();requestAnimationFrame(fitTerminal)}}

async function loadCommands(){try{const d=result(await window.shellpilot.commands.list({page:state.page,pageSize:state.pageSize,q:state.q,category:state.category,favoriteOnly:state.favoriteOnly}));state.commands=d.rows;state.categories=d.categories;state.total=d.total;state.pages=d.pages;$('#commandCount').textContent=d.total;$('#listMeta').textContent=`共 ${d.total} 条`;$('#pageInfo').textContent=`第 ${d.page} / ${d.pages} 页 · 每页 ${d.pageSize} 条`;$('#prevPage').disabled=d.page<=1;$('#nextPage').disabled=d.page>=d.pages;renderCommands(d.rows);renderCategories(d.categories);$('#categoryFilter').innerHTML='<option value="全部">全部分类</option>'+d.categories.map(c=>`<option value="${esc(c.category)}" ${state.category===c.category?'selected':''}>${esc(c.category)} (${c.count})</option>`).join('')}catch(e){toast(e.message,true)}}
function renderCategories(cats){$('#categoryNav').innerHTML=`<button class="category-btn ${state.category==='全部'?'active':''}" data-cat="全部"><span>全部命令</span><small>${state.total}</small></button>`+cats.map(c=>`<button class="category-btn ${state.category===c.category?'active':''}" data-cat="${esc(c.category)}"><span>${esc(c.category)}</span><small>${c.count}</small></button>`).join('');$$('[data-cat]').forEach(b=>b.onclick=()=>{state.category=b.dataset.cat;state.page=1;loadCommands()})}
function renderCommands(rows){if(!rows.length){$('#commandList').innerHTML='<div class="empty"><strong>没有找到快捷命令</strong>尝试更换搜索词，或新增一条常用命令。</div>';return}$('#commandList').innerHTML=rows.map(c=>`<article class="command-card" data-id="${c.id}"><div class="command-main"><div class="command-title-row"><span class="command-title">${esc(c.name)}</span><span class="tag">${esc(c.category)}</span></div>${c.description?`<p class="command-desc">${esc(c.description)}</p>`:''}<div class="command-code">${esc(c.command)}</div></div><div class="command-actions"><button class="icon-action ${c.favorite?'star':''}" data-action="favorite" title="收藏">${c.favorite?'★':'☆'}</button><button class="icon-action" data-action="run" title="执行">▶</button><button class="icon-action" data-action="copy" title="复制">▣</button><button class="icon-action" data-action="edit" title="编辑">✎</button><button class="icon-action" data-action="delete" title="删除">×</button></div></article>`).join('');$('#commandList').querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>commandAction(Number(b.closest('[data-id]').dataset.id),b.dataset.action));$('#commandList').querySelectorAll('.command-card').forEach(card=>card.ondblclick=event=>{if(event.target.closest('button'))return;clonePaletteCommand(Number(card.dataset.id))})}
async function commandAction(id,action){const c=state.commands.find(x=>x.id===id);if(!c)return;try{if(action==='favorite'){result(await window.shellpilot.commands.toggleFavorite({id,favorite:!c.favorite}));loadCommands();loadPalette()}else if(action==='edit')commandModal(c);else if(action==='delete'){if(await confirmThemed(`确定删除快捷命令“${c.name}”？`)){result(await window.shellpilot.commands.delete(id));toast('已删除');loadCommands();loadPalette()}}else if(action==='copy'){await navigator.clipboard.writeText(c.command);toast('命令模板已复制')}else if(action==='run')runCommand(c)}catch(e){toast(e.message,true)}}

function commandModal(existing){
  const c=existing||{name:'',category:state.paletteCategory!=='全部'?state.paletteCategory:(state.category==='全部'?'其他':state.category),command:'',description:'',params:[],favorite:false};
  let params=(c.params||[]).map(p=>({...p,required:p.required!==false}));
  const root=$('#modalRoot');
  root.innerHTML=`<div class="modal-backdrop"><div class="modal wide"><div class="modal-head"><h2>${existing?'编辑快捷命令':'新增快捷命令'}</h2><button class="icon-action" data-close>×</button></div><form id="commandForm"><div class="modal-body"><div class="form-grid"><div class="field"><label>命令名称 *</label><input name="name" required value="${esc(c.name)}" placeholder="例如：查看容器日志"></div><div class="field"><label>分组</label><input name="category" list="categoryOptions" value="${esc(c.category)}" placeholder="可输入任意分组名"><datalist id="categoryOptions">${state.categories.map(x=>`<option value="${esc(x.category)}">`).join('')}</datalist></div><div class="field full"><label>命令模板 *</label><textarea name="command" required placeholder="docker logs --tail {行数} {容器名}">${esc(c.command)}</textarea><span class="hint">使用 {参数名} 作为占位符；执行时会在终端下方显示对应输入框。</span></div><div class="field full"><label>说明</label><input name="description" value="${esc(c.description)}" placeholder="这条命令的用途"></div><div class="field"><label><input type="checkbox" name="favorite" ${c.favorite?'checked':''}> 收藏此命令</label></div></div><div class="param-head"><b>参数定义</b><button type="button" class="btn small ghost" id="addParam">＋ 添加参数</button></div><div class="param-labels"><span>参数名称</span><span>类型</span><span>必填/选填</span><span>默认值</span><span>选项（下拉）</span><span></span></div><div id="paramRows"></div><div class="hint">参数类型支持文本、数字、下拉选项；下拉选项以英文逗号分隔。</div></div><div class="modal-foot">${existing?'<button type="button" class="btn ghost danger" id="deleteCommandFromModal">删除命令</button>':''}<button type="button" class="btn ghost" data-close>取消</button><button class="btn primary">保存命令</button></div></form></div></div>`;

  const commandField=$('[name="command"]');
  let placeholderNames=params.map(p=>p.name||'');
  let selectionStart=commandField.value.length;
  let selectionEnd=commandField.value.length;
  const rememberSelection=()=>{
    selectionStart=commandField.selectionStart??commandField.value.length;
    selectionEnd=commandField.selectionEnd??selectionStart;
  };
  ['click','keyup','mouseup','select','input'].forEach(eventName=>commandField.addEventListener(eventName,rememberSelection));

  const draw=()=>{
    $('#paramRows').innerHTML=params.map((p,i)=>`<div class="param-row" data-i="${i}"><input data-k="name" value="${esc(p.name||'')}" placeholder="参数名"><select data-k="type"><option value="text" ${p.type==='text'?'selected':''}>文本</option><option value="number" ${p.type==='number'?'selected':''}>数字</option><option value="select" ${p.type==='select'?'selected':''}>下拉</option></select><select data-k="required"><option value="true" ${p.required!==false?'selected':''}>必填</option><option value="false" ${p.required===false?'selected':''}>选填</option></select><input data-k="default" value="${esc(p.default||'')}" placeholder="默认值"><input data-k="options" value="${esc((p.options||[]).join(','))}" placeholder="选项A,选项B"><button type="button" class="icon-action danger" data-remove="${i}">×</button></div>`).join('');
    $('#paramRows').querySelectorAll('[data-k]').forEach(el=>{
      const row=el.closest('[data-i]'),index=Number(row.dataset.i),p=params[index],key=el.dataset.k;
      el.addEventListener('input',()=>{
        const value=key==='options'?el.value.split(',').map(x=>x.trim()).filter(Boolean):key==='required'?el.value==='true':el.value;
        if(key==='name'&&String(value).trim()){
          const previous=placeholderNames[index];
          const next=String(value).trim();
          if(previous&&previous!==next){
            const oldToken='{'+previous+'}';
            if(commandField.value.includes(oldToken))commandField.value=commandField.value.replaceAll(oldToken,'{'+next+'}');
          }
          placeholderNames[index]=next;
        }
        p[key]=value;
      });
    });
    $('#paramRows').querySelectorAll('[data-remove]').forEach(button=>button.onclick=()=>{
      const index=Number(button.dataset.remove),name=placeholderNames[index];
      if(name)commandField.value=commandField.value.replaceAll('{'+name+'}','');
      params.splice(index,1);placeholderNames.splice(index,1);rememberSelection();draw();
    });
  };
  draw();

  $('#addParam').onclick=()=>{
    let index=params.length+1,name='参数'+index;
    while(params.some(p=>p.name===name))name='参数'+(++index);
    params.push({name,type:'text',default:'',required:true,options:[]});
    placeholderNames.push(name);
    const start=Math.max(0,Math.min(selectionStart,commandField.value.length));
    const end=Math.max(start,Math.min(selectionEnd,commandField.value.length));
    const token='{'+name+'}';
    commandField.value=commandField.value.slice(0,start)+token+commandField.value.slice(end);
    selectionStart=start+token.length;selectionEnd=selectionStart;
    commandField.focus();commandField.setSelectionRange(selectionStart,selectionEnd);
    draw();
  };
  root.querySelectorAll('[data-close]').forEach(button=>button.onclick=()=>root.innerHTML='');
  if(existing)$('#deleteCommandFromModal').onclick=async()=>{if(!await confirmThemed(`确定删除快捷命令“${c.name}”？`))return;try{result(await window.shellpilot.commands.delete(c.id));if(state.selectedCommand?.id===c.id)state.selectedCommand=null;root.innerHTML='';toast('快捷命令已删除');await loadCommands();await loadPalette()}catch(error){toast(error.message,true)}};
  $('#commandForm').onsubmit=async event=>{
    event.preventDefault();
    const form=new FormData(event.target);
    const clean=params.filter(p=>p.name?.trim()).map(p=>({name:p.name.trim(),type:p.type||'text',default:p.default||'',required:p.required!==false,options:p.type==='select'?(p.options||[]):[]}));
    const data={id:c.id,name:form.get('name'),category:form.get('category')||'其他',command:form.get('command'),description:form.get('description'),favorite:form.has('favorite'),params:clean};
    try{result(await window.shellpilot.commands.save(data));root.innerHTML='';toast('快捷命令已保存');state.page=1;loadCommands();loadPalette()}catch(error){toast(error.message,true)}
  };
}
function compileCommand(c,values={}){let out=c.command;for(const p of c.params||[])out=out.replaceAll('{'+p.name+'}',String(values[p.name]??p.default??''));return out}
function runCommand(c){const params=c.params||[];if(!params.length){chooseServerAndRun(c,c.command);return}const root=$('#modalRoot'),savedValues=rememberedCommandValues(c);root.innerHTML=`<div class="modal-backdrop"><div class="modal"><div class="modal-head"><h2>执行：${esc(c.name)}</h2><button class="icon-action" data-close>×</button></div><form id="runForm"><div class="modal-body"><p class="hint">填写本次执行参数。参数值会按模板占位符替换，并会保留到下次使用。</p><div class="form-grid">${params.map((p,i)=>`<div class="field ${params.length===1?'full':''}"><label>${p.required!==false?'<span class="required-mark">*</span> ':''}${esc(p.name)}</label>${p.type==='select'?`<select name="p${i}" ${p.required?'required':''}><option value="">请选择</option>${(p.options||[]).map(o=>`<option ${String(o)===String(savedValues[p.name])?'selected':''} value="${esc(o)}">${esc(o)}</option>`).join('')}</select>`:`<input name="p${i}" ${p.type==='number'?'type="number"':'type="text"'} value="${esc(savedValues[p.name]??'')}" ${p.required?'required':''}>`}</div>`).join('')}</div><div class="preview-box" id="commandPreview"></div><div class="field" style="margin-top:13px"><label>执行目标服务器</label><select name="serverId" id="runServerSelect" required></select></div><span class="hint">命令会在当前已连接的 SSH 会话中执行。</span></div><div class="modal-foot"><button type="button" class="btn ghost" data-close>取消</button><button class="btn primary">执行命令</button></div></form></div></div>`;
 const values={...savedValues},readValues=()=>params.forEach((p,i)=>values[p.name]=root.querySelector(`[name="p${i}"]`)?.value??'');const update=()=>{readValues();rememberCommandValues(c,values);$('#commandPreview').textContent=compileCommand(c,values)};root.querySelectorAll('[name^="p"]').forEach(el=>{el.addEventListener('input',update);el.addEventListener('change',update)});update();const select=$('#runServerSelect');select.innerHTML=state.activeSession&&state.activeServer?`<option value="${esc(state.activeSession)}">${esc(state.activeServer.name)} (${esc(state.activeServer.host)})</option>`:'<option value="">当前没有已连接会话，请先连接服务器</option>';root.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>root.innerHTML='');$('#runForm').onsubmit=async e=>{e.preventDefault();if(!select.value){toast('请先建立 SSH 连接',true);return}readValues();rememberCommandValues(c,values);try{await executeRemoteCommand(c,compileCommand(c,values));root.innerHTML=''}catch(err){toast(err.message,true)}}}
async function chooseServerAndRun(c,command){if(!state.activeSession||!state.sessionReady){toast('请先连接 SSH 服务器',true);return}try{await executeRemoteCommand(c,command)}catch(e){toast(e.message,true)}}
async function executeRemoteCommand(c,command){if(!state.activeSession||!state.sessionReady)throw new Error('请先连接 SSH 服务器');const sessionId=state.activeSession;showView('terminal');result(await window.shellpilot.ssh.run({sessionId,command}));}

async function loadPalette(){try{const d=result(await window.shellpilot.commands.palette());state.paletteCommands=d.rows;state.categories=d.categories;if(state.paletteCategory!=='全部'&&!d.categories.some(c=>c.category===state.paletteCategory))state.paletteCategory='全部';if(state.selectedCommand){const updated=d.rows.find(c=>c.id===state.selectedCommand.id);state.selectedCommand=updated||null}renderPalette()}catch(e){toast(e.message,true)}}
function renderPalette(){
  const q=state.paletteQuery.trim().toLocaleLowerCase();
  const categories=[...state.categories.map(c=>c.category)];
  for(const command of state.paletteCommands)if(!categories.includes(command.category))categories.push(command.category);
  if(state.paletteCategory!=='全部'&&!categories.includes(state.paletteCategory))state.paletteCategory='全部';
  const counts=new Map(state.categories.map(item=>[item.category,item.count]));
  const filters=[{category:'全部',count:state.paletteCommands.length},...categories.map(category=>({category,count:counts.get(category)||0}))];
  const groupFilter=$('#paletteGroupFilter');
  groupFilter.innerHTML='<option value="全部">全部分组</option>'+categories.map(category=>`<option value="${esc(category)}" ${state.paletteCategory===category?'selected':''}>${esc(category)}</option>`).join('');
  $('#paletteCategories').innerHTML=filters.map(item=>item.category==='全部'?`<button type="button" class="palette-category ${state.paletteCategory==='全部'?'active':''}" data-palette-category="全部" aria-pressed="${state.paletteCategory==='全部'}"><span>${esc(item.category)}</span><small>${item.count}</small></button>`:`<div class="palette-category-item ${state.paletteCategory===item.category?'active':''}" data-category-drag="${esc(item.category)}" draggable="true"><button type="button" class="palette-category" data-palette-category="${esc(item.category)}" aria-pressed="${state.paletteCategory===item.category}"><span>${esc(item.category)}</span><small>${item.count}</small></button><button type="button" class="palette-category-settings" data-edit-category="${esc(item.category)}" title="编辑或删除分组" aria-label="编辑分组 ${esc(item.category)}">⚙</button></div>`).join('');
  const rows=state.paletteCommands.filter(c=>(state.paletteCategory==='全部'||c.category===state.paletteCategory)&&(!q||(c._searchText??= `${c.name} ${c.command} ${c.description}`.toLocaleLowerCase()).includes(q)));
  $('#paletteCommands').innerHTML=rows.length?rows.map(c=>`<div class="palette-command ${state.selectedCommand?.id===c.id?'selected':''}" data-palette-id="${c.id}" data-command-drag="${c.id}" data-command-category="${esc(c.category)}" draggable="${q?'false':'true'}"><button type="button" class="palette-command-main" data-select="${c.id}" title="${esc(c.command)}"><span>${esc(c.name)}</span></button><button type="button" class="icon-action palette-edit" data-edit="${c.id}" title="编辑或删除命令">⚙</button></div>`).join(''):'<div class="palette-no-commands">'+(q?'没有匹配的命令。':'此分组暂无命令。')+'</div>';
  $('#paletteCategories').querySelectorAll('[data-palette-category]').forEach(b=>b.onclick=()=>{state.paletteCategory=b.dataset.paletteCategory;renderPalette()});
  groupFilter.onchange=()=>{state.paletteCategory=groupFilter.value;renderPalette()};
  $('#paletteCategories').querySelectorAll('[data-edit-category]').forEach(b=>b.onclick=()=>editPaletteCategory(b.dataset.editCategory));
  $('#paletteCommands').querySelectorAll('[data-select]').forEach(b=>b.onclick=()=>selectPaletteCommand(Number(b.dataset.select)));
  $('#paletteCommands').querySelectorAll('[data-palette-id]').forEach(item=>item.ondblclick=event=>{if(event.target.closest('[data-edit]'))return;event.preventDefault();clonePaletteCommand(Number(item.dataset.paletteId))});
  $('#paletteCommands').querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>{const c=state.paletteCommands.find(x=>x.id===Number(b.dataset.edit));if(c)commandModal(c)});
  bindPaletteOrdering();
  renderPaletteSelected();
}
async function clonePaletteCommand(id){
  const source=state.paletteCommands.find(item=>item.id===id);if(!source)return;
  const used=new Set(state.paletteCommands.filter(item=>item.category===source.category).map(item=>item.name.toLocaleLowerCase()));
  const base=source.name+' - 副本';let name=base,index=2;while(used.has(name.toLocaleLowerCase()))name=base+' '+index++;
  const copy={name,category:source.category,command:source.command,description:source.description||'',favorite:false,params:(source.params||[]).map(param=>({...param,options:[...(param.options||[])]}))};
  try{result(await window.shellpilot.commands.save(copy));await loadCommands();await loadPalette();toast('已在“'+source.category+'”分组复制命令：'+name)}catch(error){toast(error.message,true)}
}

function moveItemRelative(items,source,target,after){const next=[...items],from=next.indexOf(source);if(from<0||source===target)return null;next.splice(from,1);const targetIndex=next.indexOf(target);if(targetIndex<0)return null;next.splice(targetIndex+(after?1:0),0,source);return next}
function dropAfterTarget(event,target){const bounds=target.getBoundingClientRect();return event.clientX>bounds.left+bounds.width/2}
function bindPaletteOrdering(){
  const categoryRoot=$('#paletteCategories'),commandRoot=$('#paletteCommands');
  categoryRoot.querySelectorAll('[data-category-drag]').forEach(item=>{
    item.addEventListener('dragstart',event=>{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('application/x-shellpilot-category',item.dataset.categoryDrag);item.classList.add('dragging')});
    item.addEventListener('dragend',()=>{item.classList.remove('dragging');categoryRoot.querySelectorAll('.drop-target').forEach(node=>node.classList.remove('drop-target'))});
    item.addEventListener('dragover',event=>{if([...event.dataTransfer.types].includes('application/x-shellpilot-category')){event.preventDefault();item.classList.add('drop-target')}});
    item.addEventListener('dragleave',()=>item.classList.remove('drop-target'));
    item.addEventListener('drop',async event=>{event.preventDefault();event.stopPropagation();item.classList.remove('drop-target');const source=event.dataTransfer.getData('application/x-shellpilot-category'),target=item.dataset.categoryDrag;if(!source||source===target)return;const order=moveItemRelative(state.categories.map(c=>c.category),source,target,dropAfterTarget(event,item));if(!order)return;try{result(await window.shellpilot.commands.reorderCategories(order));await loadCommands();await loadPalette()}catch(error){toast(error.message,true)}});
  });
  commandRoot.querySelectorAll('[data-command-drag][draggable="true"]').forEach(item=>{
    item.addEventListener('dragstart',event=>{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('application/x-shellpilot-command',item.dataset.commandDrag);item.classList.add('dragging')});
    item.addEventListener('dragend',()=>{item.classList.remove('dragging');commandRoot.querySelectorAll('.drop-target').forEach(node=>node.classList.remove('drop-target'))});
    item.addEventListener('dragover',event=>{if([...event.dataTransfer.types].includes('application/x-shellpilot-command')){event.preventDefault();item.classList.add('drop-target')}});
    item.addEventListener('dragleave',()=>item.classList.remove('drop-target'));
    item.addEventListener('drop',async event=>{event.preventDefault();event.stopPropagation();item.classList.remove('drop-target');const sourceId=Number(event.dataTransfer.getData('application/x-shellpilot-command')),targetId=Number(item.dataset.commandDrag),source=state.paletteCommands.find(c=>c.id===sourceId),target=state.paletteCommands.find(c=>c.id===targetId);if(!source||!target||source.category!==target.category)return;const ids=state.paletteCommands.filter(c=>c.category===source.category).map(c=>c.id),order=moveItemRelative(ids,sourceId,targetId,dropAfterTarget(event,item));if(!order)return;try{result(await window.shellpilot.commands.reorder({category:source.category,ids:order}));await loadPalette()}catch(error){toast(error.message,true)}});
  });
}
function selectPaletteCommand(id){state.selectedCommand=state.paletteCommands.find(c=>c.id===id)||null;state.paletteValues=state.selectedCommand?rememberedCommandValues(state.selectedCommand):{};renderPalette()}
function renderPaletteSelected(){const root=$('#paletteSelected'),c=state.selectedCommand;if(!c){root.innerHTML='<span class="palette-empty">选择一条命令，参数输入区会显示在这里。</span>';return}const params=c.params||[];const preview=compileCommand(c,state.paletteValues);root.innerHTML=`<div class="selected-command-row"><b class="selected-command-name">${esc(c.name)}</b><code class="selected-command-preview" title="${esc(preview)}">${esc(preview)}</code></div><div class="selected-command-params">${params.length?params.map((p,i)=>`<label class="palette-param"><span>${p.required!==false?'<span class="required-mark">*</span> ':''}${esc(p.name)}</span>${p.type==='select'?`<select data-palette-param="${i}" ${p.required?'required':''}><option value="">请选择</option>${(p.options||[]).map(o=>`<option value="${esc(o)}" ${String(o)===String(state.paletteValues[p.name]??p.default)?'selected':''}>${esc(o)}</option>`).join('')}</select>`:`<input data-palette-param="${i}" type="${p.type==='number'?'number':'text'}" value="${esc(state.paletteValues[p.name]??p.default??'')}" placeholder="输入${esc(p.name)}" ${p.required?'required':''}>`}</label>`).join(''):'<span class="palette-no-params">此命令没有参数</span>'}<button id="paletteRun" class="btn primary palette-run" ${state.sessionReady?'':'disabled'}>执行</button></div>`;root.querySelectorAll('[data-palette-param]').forEach(el=>{const p=params[Number(el.dataset.paletteParam)];const update=()=>{state.paletteValues[p.name]=el.value;rememberCommandValues(c,state.paletteValues);const previewEl=$('.selected-command-preview');if(previewEl)previewEl.textContent=compileCommand(c,state.paletteValues)};el.addEventListener('input',update);el.addEventListener('change',update)});$('#paletteRun').onclick=async()=>{const missing=params.find(p=>p.required&&!String(state.paletteValues[p.name]??'').trim());if(missing){toast(`请填写参数：${missing.name}`,true);return}rememberCommandValues(c,state.paletteValues);try{await executeRemoteCommand(c,compileCommand(c,state.paletteValues))}catch(e){toast(e.message,true)}}}

function createPaletteCategory(){const root=$('#modalRoot');root.innerHTML=`<div class="modal-backdrop"><div class="modal"><div class="modal-head"><h2>新建命令分组</h2><button class="icon-action" data-close>×</button></div><form id="categoryForm"><div class="modal-body"><div class="field"><label>分组名称 *</label><input name="name" required autofocus maxlength="80" placeholder="例如：网络、Docker、日常维护"></div></div><div class="modal-foot"><button type="button" class="btn ghost" data-close>取消</button><button class="btn primary">创建分组</button></div></form></div></div>`;root.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>root.innerHTML='');$('#categoryForm').onsubmit=async e=>{e.preventDefault();try{const category=result(await window.shellpilot.commands.createCategory(new FormData(e.target).get('name')));root.innerHTML='';state.paletteCategory=category;await loadCommands();await loadPalette();toast(`已创建分组“${category}”`)}catch(err){toast(err.message,true)}};root.querySelector('[name="name"]').focus()}
function editPaletteCategory(name){
  const category=state.categories.find(item=>item.category===name);if(!category)return;
  const root=$('#modalRoot');root.innerHTML=`<div class="modal-backdrop"><div class="modal"><div class="modal-head"><h2>管理命令分组</h2><button type="button" class="icon-action" data-close>×</button></div><form id="editCategoryForm"><div class="modal-body"><div class="field"><label>分组名称 *</label><input name="name" required maxlength="80" value="${esc(name)}"></div></div><div class="modal-foot"><button type="button" class="btn ghost danger" id="deleteCategory">删除分组</button><button type="button" class="btn ghost" data-close>取消</button><button class="btn primary">保存分组</button></div></form></div></div>`;
  root.querySelectorAll('[data-close]').forEach(button=>button.onclick=()=>root.innerHTML='');
  $('#editCategoryForm').onsubmit=async event=>{event.preventDefault();const nextName=new FormData(event.target).get('name').trim();try{result(await window.shellpilot.commands.renameCategory({name,newName:nextName}));if(state.paletteCategory===name)state.paletteCategory=nextName;if(state.category===name)state.category=nextName;root.innerHTML='';await loadCommands();await loadPalette();toast(`分组已改名为“${nextName}”`)}catch(error){toast(error.message,true)}};
  $('#deleteCategory').onclick=async()=>{const message=category.count?`确定删除分组“${name}”？该分组中的 ${category.count} 条快捷命令也会一并删除。`:`确定删除分组“${name}”？`;if(!await confirmThemed(message))return;try{const data=result(await window.shellpilot.commands.deleteCategory(name));if(state.paletteCategory===name)state.paletteCategory='全部';if(state.category===name)state.category='全部';root.innerHTML='';await loadCommands();await loadPalette();toast(data.deleted?`分组及 ${data.deleted} 条快捷命令已删除`:'分组已删除')}catch(error){toast(error.message,true)}};
}

async function loadServers(){try{state.servers=result(await window.shellpilot.servers.list());$('#serverCount').textContent=state.servers.length;renderServers()}catch(e){toast(e.message,true)}}
function renderServers(){
  const root=$('#serverList');
  if(!state.servers.length){root.innerHTML='<div class="empty"><strong>还没有 SSH 连接</strong>添加你的第一台 Linux 服务器，之后即可执行参数化快捷命令。<br><br><button class="btn primary" id="emptyAddServer">＋ 新建连接</button></div>';$('#emptyAddServer').onclick=()=>serverModal();return}
  const grouped=new Map();
  state.servers.forEach(server=>{const name=server.groupName?.trim()||'默认';if(!grouped.has(name))grouped.set(name,[]);grouped.get(name).push(server)});
  const groups=[...grouped.entries()].sort(([a],[b])=>a.localeCompare(b,'zh-CN',{numeric:true}));
  root.innerHTML=groups.map(([name,servers])=>{
    const collapsed=collapsedServerGroups.has(name);
    const rows=servers.map(server=>`<article class="server-tree-row"><div class="server-tree-info"><div class="server-tree-name"><span class="server-tree-icon">▣</span><div><strong title="${esc(server.name)}">${esc(server.name)}</strong>${server.remark?`<small title="${esc(server.remark)}">${esc(server.remark)}</small>`:''}</div></div><div class="server-tree-cell"><small>服务器地址</small><span title="${esc(server.host)}">${esc(server.host)}</span></div><div class="server-tree-cell"><small>SSH 端口</small><span>${server.port}</span></div><div class="server-tree-cell"><small>用户名</small><span title="${esc(server.username)}">${esc(server.username)}</span></div><div class="server-actions"><button class="btn primary" data-connect="${server.id}">连接</button><button class="btn ghost" data-edit="${server.id}">编辑</button><button class="btn ghost" data-delete="${server.id}">删除</button></div></div></article>`).join('');
    return `<section class="server-group"><div class="server-group-heading-row"><button type="button" class="server-group-heading" data-server-group="${esc(name)}" aria-expanded="${!collapsed}"><span class="server-group-chevron">${collapsed?'›':'⌄'}</span><span class="server-group-folder">▰</span><strong>${esc(name)}</strong></button><button type="button" class="server-group-delete" data-delete-server-group="${esc(name)}" title="删除该分组及其全部连接">删除</button><small class="server-group-count">${servers.length} 台</small></div><div class="server-group-items${collapsed?' hidden':''}">${rows}</div></section>`;
  }).join('');
  root.querySelectorAll('[data-server-group]').forEach(button=>button.onclick=()=>{const name=button.dataset.serverGroup;if(collapsedServerGroups.has(name))collapsedServerGroups.delete(name);else collapsedServerGroups.add(name);renderServers()});
  root.querySelectorAll('[data-delete-server-group]').forEach(button=>button.onclick=async()=>{const name=button.dataset.deleteServerGroup,members=state.servers.filter(server=>(server.groupName?.trim()||'默认')===name);if(!members.length)return;if(!await confirmThemed(`将删除整个分组“${name}”下的所有 ${members.length} 个连接。确定删除吗？`,{title:'删除连接分组',confirmText:'删除整个分组'}))return;try{const data=result(await window.shellpilot.servers.deleteGroup(name)),deletedIds=new Set(data.ids.map(Number));for(const [sessionId,session] of [...state.openSessions])if(deletedIds.has(Number(session.server.id)))await closeSession(sessionId,false);collapsedServerGroups.delete(name);await loadServers();toast(`已删除分组“${name}”及 ${data.deleted} 个连接`)}catch(error){toast(error.message,true)}});
  root.querySelectorAll('[data-connect]').forEach(button=>button.onclick=event=>{event.stopPropagation();connectServer(Number(button.dataset.connect))});
  root.querySelectorAll('[data-edit]').forEach(button=>button.onclick=event=>{event.stopPropagation();serverModal(state.servers.find(server=>server.id===Number(button.dataset.edit)))});
  root.querySelectorAll('[data-delete]').forEach(button=>button.onclick=async event=>{event.stopPropagation();const server=state.servers.find(item=>item.id===Number(button.dataset.delete));if(!server||!await confirmThemed(`确定删除 SSH 连接“${server.name}”？`,{title:'删除 SSH 连接',confirmText:'删除连接'}))return;try{result(await window.shellpilot.servers.delete(server.id));loadServers();toast('已删除服务器')}catch(error){toast(error.message,true)}});
  root.querySelectorAll('.server-tree-row').forEach(row=>{let clickTimer;const id=Number(row.querySelector('[data-connect]')?.dataset.connect);row.onclick=event=>{if(event.target.closest('button'))return;clearTimeout(clickTimer);clickTimer=setTimeout(async()=>{const open=[...state.openSessions.entries()].find(([,session])=>Number(session.server.id)===id);if(open)await closeSession(open[0]);else connectServer(id)},450)};row.ondblclick=event=>{if(event.target.closest('button'))return;clearTimeout(clickTimer);connectServer(id,{newTab:true})}});
}
function serverModal(s){
  s=s||{name:'',host:'',port:22,username:'root',authType:'password',privateKeyPath:'',groupName:'默认',remark:''};
  const root=$('#modalRoot');
  root.innerHTML=`<div class="modal-backdrop"><div class="modal"><div class="modal-head"><h2>${s.id?'编辑 SSH 连接':'新建 SSH 连接'}</h2><button class="icon-action" data-close>×</button></div><form id="serverForm"><div class="modal-body"><div class="form-grid"><div class="field"><label>连接名称 *</label><input name="name" required value="${esc(s.name)}"></div><div class="field"><label>分组</label><input name="groupName" value="${esc(s.groupName||'默认')}"></div><div class="field"><label>服务器地址 *</label><input name="host" required value="${esc(s.host)}"></div><div class="field"><label>SSH 端口</label><input name="port" type="number" min="1" max="65535" value="${s.port||22}" required></div><div class="field full"><label>认证方式</label><select name="authType" id="authType"><option value="password" ${s.authType==='password'?'selected':''}>密码</option><option value="key" ${s.authType==='key'?'selected':''}>SSH 私钥</option></select></div><div class="field full hidden" id="keyField"><label>私钥文件</label><div style="display:flex;gap:8px"><input name="privateKeyPath" id="keyPath" value="${esc(s.privateKeyPath||'')}"><button type="button" class="btn ghost" id="pickKey">浏览</button></div></div><div class="field full hidden" id="passphraseField"><label>私钥口令（可选）</label><input name="passphrase" type="password" autocomplete="new-password"></div><div class="field"><label>用户名 *</label><input name="username" required value="${esc(s.username)}"></div><div class="field" id="passwordField"><label id="passwordLabel">密码 ${s.id?'（留空保持原密码）':''}</label><input name="password" id="serverPassword" type="password" autocomplete="new-password"></div><div class="field full"><label>备注</label><input name="remark" value="${esc(s.remark||'')}"></div></div></div><div class="modal-foot"><button type="button" class="btn ghost" data-close>取消</button><button class="btn primary">保存连接</button></div></form></div></div>`;
  const groupInput=$('#serverForm [name="groupName"]');
  const groupCombo=document.createElement('div');groupCombo.className='server-group-combo';groupInput.before(groupCombo);groupCombo.append(groupInput);groupInput.placeholder='选择或输入新的分组';groupInput.autocomplete='off';
  const groupToggle=document.createElement('button');groupToggle.type='button';groupToggle.className='server-group-toggle';groupToggle.textContent='⌄';groupToggle.setAttribute('aria-label','选择已有分组');groupCombo.append(groupToggle);
  const groupOptions=document.createElement('div');groupOptions.className='server-group-options hidden';groupOptions.id='serverGroupOptions';groupCombo.append(groupOptions);groupToggle.setAttribute('aria-controls',groupOptions.id);
  const hideGroups=()=>{groupOptions.classList.add('hidden');groupToggle.setAttribute('aria-expanded','false')};
  const showGroups=()=>{const names=[...new Set(['默认',...state.servers.map(server=>server.groupName?.trim()).filter(Boolean)])];groupOptions.innerHTML=names.map(name=>`<button type="button" class="server-group-option" data-group-name="${esc(name)}">${esc(name)}</button>`).join('');groupOptions.querySelectorAll('[data-group-name]').forEach(button=>button.onclick=()=>{groupInput.value=button.dataset.groupName;hideGroups();groupInput.focus()});groupOptions.classList.remove('hidden');groupToggle.setAttribute('aria-expanded','true')};
  groupToggle.onclick=()=>groupOptions.classList.contains('hidden')?showGroups():hideGroups();groupInput.onkeydown=event=>{if(event.key==='Escape')hideGroups()};root.querySelector('.modal-backdrop').addEventListener('click',event=>{if(!groupCombo.contains(event.target))hideGroups()});
  window.shellpilot.servers.list().then(response=>{if(!root.contains(groupCombo)||!response?.ok)return;state.servers=response.data;if(!groupOptions.classList.contains('hidden'))showGroups()}).catch(()=>{});
  const auth=$('#authType'),password=$('#serverPassword'),passwordLabel=$('#passwordLabel'),sync=()=>{const keyAuth=auth.value==='key';$('#keyField').classList.toggle('hidden',!keyAuth);$('#passphraseField').classList.toggle('hidden',!keyAuth);password.disabled=keyAuth;passwordLabel.textContent=keyAuth?'密码（私钥认证下不可用）':`密码 ${s.id?'（留空保持原密码）':''}`};
  auth.onchange=sync;sync();
  $('#pickKey').onclick=async()=>{const path=await window.shellpilot.servers.pickKey();if(path)$('#keyPath').value=path};
  root.querySelectorAll('[data-close]').forEach(button=>button.onclick=()=>root.innerHTML='');
  $('#serverForm').onsubmit=async event=>{event.preventDefault();const form=new FormData(event.target),authType=form.get('authType'),data={id:s.id,name:form.get('name'),groupName:form.get('groupName'),remark:form.get('remark'),host:form.get('host'),port:Number(form.get('port')),username:form.get('username'),authType,password:authType==='key'?'':form.get('password'),privateKeyPath:form.get('privateKeyPath'),passphrase:form.get('passphrase')};try{result(await window.shellpilot.servers.save(data));root.innerHTML='';toast('SSH 连接已保存');loadServers()}catch(error){toast(error.message,true)}};
}

function terminalThemeForSkin(skin=appearanceSettings.skin,transparentBackground=hasTerminalWallpaper()){
  return skin==='midnight'
    ?{background:transparentBackground?'#060b1380':'#060b13',foreground:'#d7e2f2',cursor:'#83a1ff',selectionBackground:'#3d5078'}
    :{background:transparentBackground?'#ffffff99':'#ffffff',foreground:'#233247',cursor:'#416fe7',selectionBackground:'#b7cdfa'};
}
function openSessionKey(value){return [...state.openSessions.keys()].find(id=>String(id)===String(value));}
function positionSession(sessionId,index){const entries=[...state.openSessions.entries()],from=entries.findIndex(([id])=>String(id)===String(sessionId));if(from<0||index<0)return;const [entry]=entries.splice(from,1);entries.splice(Math.min(index,entries.length),0,entry);state.openSessions=new Map(entries)}
let suppressSessionTabClickUntil=0;
function renderSessionTabs(){
  const bar=$('#sessionTabsBar'),root=$('#sessionTabs');
  if(!bar||!root)return;
  const entries=[...state.openSessions.entries()];
  bar.classList.toggle('hidden',entries.length===0);
  root.innerHTML=entries.map(([id,session],index)=>`<div class="ssh-tab ${String(id)===String(state.activeSession)?'active':''}" draggable="true" data-session-drag="${esc(id)}"><button type="button" class="ssh-tab-select" data-session-select="${esc(id)}" title="${esc(session.server.host)} · 单击连接或断开，双击打开同名新标签，拖动排序">${session.ready?'<i class="ssh-tab-dot online"></i>':'<i class="ssh-tab-dot"></i>'}<span>${index+1} ${esc(session.server.name)}</span></button><button type="button" class="ssh-tab-close" data-session-close="${esc(id)}" title="关闭连接标签">×</button></div>`).join('');
  root.querySelectorAll('[data-session-select]').forEach(button=>{let clickTimer;button.onclick=()=>{if(Date.now()<suppressSessionTabClickUntil)return;clearTimeout(clickTimer);const key=button.dataset.sessionSelect;clickTimer=setTimeout(async()=>{const id=openSessionKey(key),session=state.openSessions.get(id);if(!session)return;if(!session.ready){await connectServer(session.server.id,{replaceSessionId:id});return}if(String(id)!==String(state.activeSession)){activateSession(id);return}try{result(await window.shellpilot.ssh.disconnect(id));session.ready=false;state.sessionReady=false;stopMonitor();renderSessionTabs();renderPaletteSelected();loadRemoteFiles()}catch(error){toast(error.message,true)}},450)};button.ondblclick=()=>{clearTimeout(clickTimer);const id=openSessionKey(button.dataset.sessionSelect),session=state.openSessions.get(id);if(session)connectServer(session.server.id,{newTab:true,afterSessionId:id})}});
  root.querySelectorAll('[data-session-close]').forEach(button=>button.onclick=()=>{const id=openSessionKey(button.dataset.sessionClose);if(id!==undefined)closeSession(id)});
  root.querySelectorAll('[data-session-drag]').forEach(tab=>{tab.ondragstart=event=>{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('application/x-shellpilot-session',tab.dataset.sessionDrag);event.dataTransfer.setData('text/plain',tab.dataset.sessionDrag);tab.classList.add('dragging')};tab.ondragend=()=>{suppressSessionTabClickUntil=Date.now()+300;root.querySelectorAll('.ssh-tab').forEach(item=>item.classList.remove('dragging','drop-target'))};tab.ondragover=event=>{if(![...event.dataTransfer.types].includes('application/x-shellpilot-session'))return;event.preventDefault();event.dataTransfer.dropEffect='move';tab.classList.add('drop-target')};tab.ondragleave=()=>tab.classList.remove('drop-target');tab.ondrop=event=>{event.preventDefault();tab.classList.remove('drop-target');const source=openSessionKey(event.dataTransfer.getData('application/x-shellpilot-session')),target=openSessionKey(tab.dataset.sessionDrag);if(source===undefined||target===undefined)return;const after=event.clientX>tab.getBoundingClientRect().left+tab.getBoundingClientRect().width/2,order=moveItemRelative([...state.openSessions.keys()],source,target,after);if(!order)return;state.openSessions=new Map(order.map(id=>[id,state.openSessions.get(id)]));suppressSessionTabClickUntil=Date.now()+300;renderSessionTabs()}});
}
function activateSession(sessionId){
  const session=state.openSessions.get(sessionId);
  if(!session)return;
  state.activeSession=sessionId;state.activeServer=session.server;state.sessionReady=!!session.ready;
  state.remotePath=session.remotePath||'';
  for(const [id,view] of terminalViews)view.container.classList.toggle('active',String(id)===String(sessionId));
  const view=terminalViews.get(sessionId);terminal=view?.terminal||null;fitAddon=view?.fitAddon||null;
  renderSessionTabs();showView('terminal');renderPaletteSelected();fitTerminal(true);
  if(session.ready){startMonitor(sessionId);loadRemoteFiles(session.remotePath||'.')}else{stopMonitor();loadRemoteFiles()}
}
function trackTerminalInput(sessionId,data){
  const session=state.openSessions.get(sessionId);if(!session)return;
  let buffer=session.inputBuffer||'',cursor=Number.isInteger(session.inputCursor)?session.inputCursor:buffer.length,escape=session.inputEscape||'';
  session.inputHistory??=[];
  const replaceFromHistory=index=>{session.inputHistoryIndex=index;if(index===session.inputHistory.length){buffer=session.inputHistoryDraft||'';cursor=buffer.length}else{buffer=session.inputHistory[index]||'';cursor=buffer.length}};
  for(const char of data){
    if(escape){
      escape+=char;
      if(escape==='\u001bO'||/^\u001b\[[0-9;]*$/.test(escape))continue;
      if(escape==='\u001b[A'){if(session.inputHistoryIndex===undefined)session.inputHistoryIndex=session.inputHistory.length;if(session.inputHistoryIndex>0){if(session.inputHistoryIndex===session.inputHistory.length)session.inputHistoryDraft=buffer;replaceFromHistory(session.inputHistoryIndex-1)}}
      else if(escape==='\u001b[B'){if(session.inputHistoryIndex!==undefined&&session.inputHistoryIndex<session.inputHistory.length)replaceFromHistory(session.inputHistoryIndex+1)}
      else if(escape==='\u001b[D')cursor=Math.max(0,cursor-1);
      else if(escape==='\u001b[C')cursor=Math.min(buffer.length,cursor+1);
      else if(escape==='\u001b[H'||escape==='\u001b[1~'||escape==='\u001b[7~'||escape==='\u001bOH')cursor=0;
      else if(escape==='\u001b[F'||escape==='\u001b[4~'||escape==='\u001b[8~'||escape==='\u001bOF')cursor=buffer.length;
      else if(escape==='\u001b[3~')buffer=buffer.slice(0,cursor)+buffer.slice(cursor+1);
      escape='';continue;
    }
    if(char==='\u001b'){escape=char;continue}
    if(char==='\u0003'||char==='\u0015'){buffer='';cursor=0;session.inputHistoryIndex=undefined;continue}
    if(char==='\u0001'){cursor=0;continue}
    if(char==='\u0005'){cursor=buffer.length;continue}
    if(char==='\u000b'){buffer=buffer.slice(0,cursor);continue}
    if(char==='\u0017'){const before=buffer.slice(0,cursor).replace(/\s+\S*$/,'');buffer=before+buffer.slice(cursor);cursor=before.length;continue}
    if(char==='\u007f'||char==='\b'){if(cursor>0){buffer=buffer.slice(0,cursor-1)+buffer.slice(cursor);cursor--}continue}
    if(char==='\r'||char==='\n'){const line=buffer;if(line.trim()){session.inputHistory??=[];if(session.inputHistory.at(-1)!==line)session.inputHistory.push(line);followTerminalDirectory(sessionId,line)}buffer='';cursor=0;session.inputHistoryIndex=undefined;session.inputHistoryDraft='';continue}
    if(char==='\t')continue;
    if(char>=' '&&char!=='\u007f'){buffer=buffer.slice(0,cursor)+char+buffer.slice(cursor);cursor+=char.length;session.inputHistoryIndex=undefined}
  }
  session.inputBuffer=buffer;session.inputCursor=cursor;session.inputEscape=escape;
}
function followTerminalDirectory(sessionId,line){
  const match=String(line||'').trim().match(/^cd(?:\s+--)?(?:\s+(.+))?\s*$/);
  const session=state.openSessions.get(sessionId);if(!match||!session?.ready||String(sessionId)!==String(state.activeSession))return;
  let target=(match[1]||'.').trim();
  if((target.startsWith('"')&&target.endsWith('"'))||(target.startsWith("'")&&target.endsWith("'")))target=target.slice(1,-1);
  if(target&&target!=='.'&&!target.startsWith('/')&&!target.startsWith('~'))target=`${(session.remotePath||state.remotePath||'.').replace(/\/$/,'')}/${target}`;
  loadRemoteFiles(target||'.');
}
function ensureTerminal(sessionId){
  const existing=terminalViews.get(sessionId);
  if(existing){if(String(sessionId)===String(state.activeSession)){terminal=existing.terminal;fitAddon=existing.fitAddon;}return existing;}
  const container=document.createElement('div');
  container.className='terminal-session-pane'+(String(sessionId)===String(state.activeSession)?' active':'');
  $('#terminalOutput').append(container);
  const term=new Terminal({cursorBlink:true,convertEol:true,scrollback:5000,fontSize:appearanceSettings.terminalFontSize,fontFamily:fontFamilyForTerminal(),theme:terminalThemeForSkin(appearanceSettings.skin,hasTerminalWallpaper()),allowProposedApi:true});
  const fit=new FitAddon.FitAddon();term.loadAddon(fit);
  const entry={terminal:term,fitAddon:fit,container,observer:null};
  terminalViews.set(sessionId,entry);term.open(container);
  term.onData(data=>{const session=state.openSessions.get(sessionId);if(session?.ready){window.shellpilot.ssh.write({sessionId,data}).catch(error=>toast(error.message,true));trackTerminalInput(sessionId,data)}});
  let copyTimer=null;term.onSelectionChange(()=>{const selected=term.getSelection();if(!selected)return;clearTimeout(copyTimer);copyTimer=setTimeout(()=>window.shellpilot.clipboard.write(selected).catch(()=>{}),80)});
  container.addEventListener('contextmenu',async event=>{event.preventDefault();try{const text=await window.shellpilot.clipboard.read();if(text)term.paste(text)}catch(error){toast('读取剪贴板失败：'+error.message,true)}});
  term.onResize(({cols,rows})=>{const session=state.openSessions.get(sessionId);if(session?.ready)window.shellpilot.ssh.resize({sessionId,cols,rows});});
  entry.observer=new ResizeObserver(()=>{if(String(state.activeSession)===String(sessionId))fitTerminal();});
  entry.observer.observe(container);
  if(String(sessionId)===String(state.activeSession)){terminal=term;fitAddon=fit;}
  return entry;
}
function fitTerminal(forceFocus=false){
  const sessionId=state.activeSession,entry=terminalViews.get(sessionId);
  if(!entry||state.view!=='terminal')return;
  const previousFocus=document.activeElement;
  const restoreTerminalFocus=forceFocus===true||entry.container.contains(previousFocus);
  requestAnimationFrame(()=>{if(String(state.activeSession)!==String(sessionId))return;try{entry.fitAddon.fit()}catch{};if(restoreTerminalFocus&&(document.activeElement===previousFocus||entry.container.contains(document.activeElement)))entry.terminal.focus();});
}
async function closeSession(sessionId,returnToServerList=true){
  const session=state.openSessions.get(sessionId);if(!session)return;
  const wasActive=String(state.activeSession)===String(sessionId);
  try{await window.shellpilot.ssh.disconnect(sessionId)}catch{}
  state.openSessions.delete(sessionId);
  const view=terminalViews.get(sessionId);
  if(view){view.observer?.disconnect();view.terminal.dispose();view.container.remove();terminalViews.delete(sessionId);}
  renderSessionTabs();
  if(wasActive){
    const nextId=[...state.openSessions.keys()].at(-1);
    if(nextId!==undefined)activateSession(nextId);
    else{state.activeSession=null;state.activeServer=null;state.sessionReady=false;state.remotePath='';terminal=null;fitAddon=null;stopMonitor();loadRemoteFiles();renderPaletteSelected();if(returnToServerList)showView('servers');}
  }
}
async function connectServer(id,{newTab=false,afterSessionId=null,replaceSessionId=null}={}){
  let sessionId=null,insertionIndex=null;
  try{
    if(replaceSessionId!==null){insertionIndex=[...state.openSessions.keys()].indexOf(replaceSessionId);await closeSession(replaceSessionId,false)}
    else if(!newTab){const existing=[...state.openSessions.entries()].find(([,session])=>Number(session.server.id)===Number(id));if(existing&&existing[1].ready){activateSession(existing[0]);toast(`已切换到 ${existing[1].server.name}`);return}if(existing){insertionIndex=[...state.openSessions.keys()].indexOf(existing[0]);await closeSession(existing[0],false)}}
    const server=state.servers.find(item=>Number(item.id)===Number(id));if(!server)throw new Error('找不到该 SSH 连接');
    toast('正在建立 SSH 连接…');
    const connection=result(await window.shellpilot.ssh.connect(id));sessionId=connection.sessionId;
    const session={sessionId,server,ready:false,remotePath:'',inputBuffer:''};state.openSessions.set(sessionId,session);
    if(afterSessionId!==null){const afterIndex=[...state.openSessions.keys()].indexOf(afterSessionId);if(afterIndex>=0)positionSession(sessionId,afterIndex+1)}
    else if(insertionIndex!==null)positionSession(sessionId,insertionIndex);
    state.activeSession=sessionId;state.activeServer=server;state.sessionReady=false;
    const view=ensureTerminal(sessionId);activateSession(sessionId);
    view.terminal.clear();view.terminal.write(`正在打开 ${server.host}:${server.port} 的交互式 Shell…\r\n`);fitTerminal();
    const shell=await window.shellpilot.ssh.shell({sessionId,cols:view.terminal.cols,rows:view.terminal.rows});
    if(!shell.ok)throw new Error(shell.error);
    session.ready=true;state.sessionReady=true;
    await window.shellpilot.ssh.resize({sessionId,cols:view.terminal.cols,rows:view.terminal.rows});
    renderSessionTabs();renderPaletteSelected();view.terminal.focus();startMonitor(sessionId);loadRemoteFiles('.');toast(`已连接到 ${server.name}`);
  }catch(error){if(sessionId!==null)await closeSession(sessionId);toast('连接失败：'+error.message,true);}
}
window.shellpilot.ssh.onData(data=>{const view=terminalViews.get(data.sessionId);if(view)view.terminal.write(data.data)});
window.shellpilot.ssh.onEvent(event=>{
  const session=state.openSessions.get(event.sessionId);if(!session)return;
  const view=terminalViews.get(event.sessionId);const active=String(event.sessionId)===String(state.activeSession);
  if(event.type==='close'){
    session.ready=false;if(active){state.sessionReady=false;stopMonitor();if(view)view.terminal.write('\r\n[SSH 连接已关闭]\r\n');renderPaletteSelected();loadRemoteFiles();toast('SSH 连接已关闭',true);}renderSessionTabs();
  }else if(event.type==='shell-close'){
    session.ready=false;if(active){state.sessionReady=false;stopMonitor();if(view)view.terminal.write('\r\n[交互式 Shell 已关闭]\r\n');renderPaletteSelected();loadRemoteFiles();}renderSessionTabs();
  }else if(event.type==='error'&&view){view.terminal.write(`\r\n[SSH 错误] ${event.message}\r\n`);}
});async function loadHistory(){try{const rows=result(await window.shellpilot.history.list());$('#historyList').innerHTML=rows.length?rows.map(h=>`<div class="history-item"><div class="meta">${esc(h.createdAt)} · ${esc(h.serverName||'未知服务器')} · 退出码 ${h.exitCode??'—'}</div><code>${esc(h.command)}</code></div>`).join(''):'<div class="empty"><strong>暂无执行历史</strong>通过快捷命令执行的命令会显示在这里。</div>'}catch(e){toast(e.message,true)}}

$('#appearanceBtn').onclick=openAppearanceSettings;initPaletteResize();applyAppearance();renderSessionTabs();loadCommands();loadServers();loadPalette();
$('#addCommandBtn').onclick=()=>commandModal();$('#paletteAddCommand').onclick=()=>commandModal();$('#paletteAddGroup').onclick=createPaletteCategory;$('#paletteSearch').oninput=e=>{state.paletteQuery=e.target.value;renderPalette()};$('#addServerBtn').onclick=()=>showView('servers');$('#addServerBtn2').onclick=()=>serverModal();$('#exportServersBtn').onclick=async()=>{if(!await confirmThemed('导出的 JSON 包含 SSH 密码和密钥口令，请妥善保管。',{title:'导出 SSH 连接',confirmText:'继续导出'}))return;try{const d=result(await window.shellpilot.servers.export());if(d)toast('已导出 '+d.groups+' 个分组、'+d.count+' 条 SSH 连接')}catch(error){toast(error.message,true)}};$('#importServersBtn').onclick=async()=>{try{const d=result(await window.shellpilot.servers.import());if(d){await loadServers();toast(d.imported===0&&d.duplicates===d.skipped&&d.skipped>0?`未新增：${d.duplicates} 条连接已存在，已在列表中显示`:`导入完成：${d.imported} 条，跳过 ${d.skipped} 条`)}}catch(error){toast(error.message,true)}};$('#exportBtn').onclick=async()=>{try{const d=result(await window.shellpilot.commands.export());if(d)toast(`已导出 ${d.count} 条命令`)}catch(e){toast(e.message,true)}};$('#importBtn').onclick=async()=>{try{const d=result(await window.shellpilot.commands.import());if(d){toast(`导入完成：${d.imported} 条，跳过 ${d.skipped} 条`);loadCommands();loadPalette()}}catch(e){toast(e.message,true)}};$('#refreshBtn').onclick=loadCommands;$('#refreshHistory').onclick=loadHistory;$('#categoryFilter').onchange=e=>{state.category=e.target.value;state.page=1;loadCommands()};$('#favoriteOnly').onchange=e=>{state.favoriteOnly=e.target.checked;state.page=1;loadCommands()};$('#searchInput').oninput=e=>{state.q=e.target.value;state.page=1;clearTimeout(window.searchTimer);window.searchTimer=setTimeout(loadCommands,180)};$('#prevPage').onclick=()=>{if(state.page>1){state.page--;loadCommands()}};$('#nextPage').onclick=()=>{if(state.page<state.pages){state.page++;loadCommands()}};$$('.nav').forEach(n=>n.onclick=()=>showView(n.dataset.view));window.addEventListener('resize',fitTerminal);document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();showView('commands');$('#searchInput').focus()}if(e.key==='Escape')$('#modalRoot').innerHTML=''});
$('#addServerBtn').onclick=()=>showView('servers');initSidebarResize();initFileTransfer();loadLocalFiles();
$('#clearCommandsBtn').onclick=async()=>{
  if(!await confirmThemed('确定清空所有命令和分组？',{title:'清空快捷命令',confirmText:'确定清空'}))return;
  try{
    const deleted=result(await window.shellpilot.commands.clearAll());
    for(let index=localStorage.length-1;index>=0;index--){const key=localStorage.key(index);if(key?.startsWith('shellpilot.command-values.'))localStorage.removeItem(key)}
    state.selectedCommand=null;state.paletteValues={};state.paletteCategory='全部';state.paletteQuery='';state.category='全部';state.q='';state.favoriteOnly=false;state.page=1;
    $('#paletteSearch').value='';$('#searchInput').value='';$('#favoriteOnly').checked=false;
    await loadCommands();await loadPalette();
    toast(`已清空 ${deleted.commands} 条命令和 ${deleted.groups} 个分组`);
  }catch(error){toast(error.message,true)}
};
let paletteSearchTimer=null;
const paletteSearchInput=$('#paletteSearch');
const schedulePaletteSearch=(delay=120)=>{clearTimeout(paletteSearchTimer);paletteSearchTimer=setTimeout(()=>{paletteSearchTimer=null;renderPalette()},delay)};
paletteSearchInput.oninput=event=>{state.paletteQuery=event.currentTarget.value;if(!event.isComposing)schedulePaletteSearch()};
paletteSearchInput.oncompositionend=event=>{state.paletteQuery=event.currentTarget.value;schedulePaletteSearch(0)};
paletteSearchInput.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229){event.preventDefault();state.paletteQuery=event.currentTarget.value;clearTimeout(paletteSearchTimer);paletteSearchTimer=null;renderPalette()}};
