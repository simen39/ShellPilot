const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const Database = require('better-sqlite3');
const { Client } = require('ssh2');
const { StringDecoder } = require('string_decoder');

const portableRoot = app.isPackaged && fs.existsSync(path.join(path.dirname(process.execPath), 'portable.flag'))
  ? path.dirname(process.execPath)
  : null;
if (portableRoot) {
  const portableUserData = path.join(portableRoot, 'userdata');
  fs.mkdirSync(portableUserData, { recursive: true });
  app.setPath('userData', portableUserData);
}

let win;
let db;
const sessions = new Map();
const DB_DIR = path.join(app.getPath('userData'), 'data');
const DB_PATH = path.join(DB_DIR, 'shellpilot.db');
const WINDOWS_DRIVES_PATH = 'shellpilot://windows-drives';

function initDb() {
  fs.mkdirSync(DB_DIR, { recursive: true });
  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS servers (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, host TEXT NOT NULL,
      port INTEGER NOT NULL DEFAULT 22, username TEXT NOT NULL, authType TEXT NOT NULL DEFAULT 'password',
      password TEXT, privateKeyPath TEXT, passphrase TEXT, groupName TEXT DEFAULT '默认', remark TEXT NOT NULL DEFAULT '', createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS commands (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '其他',
      command TEXT NOT NULL, description TEXT DEFAULT '', params TEXT NOT NULL DEFAULT '[]', favorite INTEGER NOT NULL DEFAULT 0,
      sortOrder INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS command_categories (
      name TEXT PRIMARY KEY, sortOrder INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT OR IGNORE INTO command_categories(name) SELECT DISTINCT category FROM commands WHERE TRIM(category) <> '';
    CREATE INDEX IF NOT EXISTS idx_commands_category ON commands(category);
    CREATE INDEX IF NOT EXISTS idx_commands_name ON commands(name);
    CREATE TABLE IF NOT EXISTS history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, serverName TEXT, command TEXT NOT NULL,
      exitCode INTEGER, createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  for (const [table, column] of [['commands', 'sortOrder'], ['command_categories', 'sortOrder']]) {
    const columns = db.pragma(`table_info(${table})`).map(item => item.name);
    if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} INTEGER NOT NULL DEFAULT 0`);
  }
  const serverColumns = db.pragma('table_info(servers)').map(item => item.name);
  if (!serverColumns.includes('remark')) db.exec("ALTER TABLE servers ADD COLUMN remark TEXT NOT NULL DEFAULT ''");
  db.prepare("INSERT OR IGNORE INTO command_categories(name) SELECT DISTINCT category FROM commands WHERE TRIM(category) <> ''").run();
  const legacyCustomCommands=db.prepare("SELECT id FROM commands WHERE category='自定义' ORDER BY sortOrder,id").all();
  const legacyCustomCategory=db.prepare("SELECT 1 FROM command_categories WHERE name='自定义'").get();
  if(legacyCustomCommands.length||legacyCustomCategory){
    if(legacyCustomCommands.length&&!db.prepare("SELECT 1 FROM command_categories WHERE name='其他'").get())db.prepare("INSERT INTO command_categories(name,sortOrder) VALUES('其他',?)").run(nextCategoryOrder());
    db.transaction(()=>{
      if(legacyCustomCommands.length){let order=nextCommandOrder('其他');const move=db.prepare("UPDATE commands SET category='其他',sortOrder=? WHERE id=?");legacyCustomCommands.forEach(row=>move.run(order++,row.id));}
      db.prepare("DELETE FROM command_categories WHERE name='自定义'").run();
    })();
  }
  const categoryRows = db.prepare('SELECT name,sortOrder FROM command_categories ORDER BY name').all();
  if (categoryRows.length > 1 && categoryRows.every(row => row.sortOrder === 0)) {
    const setOrder = db.prepare('UPDATE command_categories SET sortOrder=? WHERE name=?');
    db.transaction(rows => rows.forEach((row, index) => setOrder.run(index, row.name)))(categoryRows);
  }
  const commandCategories = db.prepare('SELECT DISTINCT category FROM commands').all();
  for (const { category } of commandCategories) {
    const commandRows = db.prepare('SELECT id,sortOrder FROM commands WHERE category=? ORDER BY favorite DESC,name,id').all(category);
    if (commandRows.length > 1 && commandRows.every(row => row.sortOrder === 0)) {
      const setOrder = db.prepare('UPDATE commands SET sortOrder=? WHERE id=?');
      db.transaction(rows => rows.forEach((row, index) => setOrder.run(index, row.id)))(commandRows);
    }
  }
}

function nextCategoryOrder() {
  return db.prepare('SELECT COALESCE(MAX(sortOrder),-1)+1 AS next FROM command_categories').get().next;
}
function nextCommandOrder(category) {
  return db.prepare('SELECT COALESCE(MAX(sortOrder),-1)+1 AS next FROM commands WHERE category=?').get(category).next;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1050, minHeight: 680,
    backgroundColor: '#0D1425', title: 'ShellPilot', titleBarStyle: 'hidden', titleBarOverlay: { color: '#0D1425', symbolColor: '#E8EEF9', height: 36 }, icon: path.join(__dirname, '../renderer/assets/shellpilot-logo.png'),
    webPreferences: { preload: path.join(__dirname, '../preload/preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

function safeServer(row) {
  if (!row) return row;
  const { password, passphrase, ...rest } = row;
  return { ...rest, hasPassword: !!password, hasPassphrase: !!passphrase };
}
function jsonResult(fn) { try { return { ok: true, data: fn() }; } catch (e) { return { ok: false, error: e.message }; } }

function execRemote(client, command) {
  return new Promise((resolve, reject) => {
    client.exec(command, (err, stream) => {
      if (err) return reject(err);
      let stdout = '', stderr = '';
      stream.on('data', data => stdout += data.toString('utf8'));
      stream.stderr.on('data', data => stderr += data.toString('utf8'));
      stream.on('close', code => code === 0 ? resolve(stdout) : reject(new Error(stderr.trim() || `远程命令退出码 ${code}`)));
    });
  });
}

function getSftp(session) {
  if (session.sftp) return Promise.resolve(session.sftp);
  return new Promise((resolve, reject) => session.client.sftp((err, sftp) => {
    if (err) return reject(err);
    session.sftp = sftp;
    resolve(sftp);
  }));
}

function sftpRealpath(sftp, remotePath) {
  return new Promise((resolve, reject) => sftp.realpath(remotePath || '.', (err, resolved) => err ? reject(err) : resolve(resolved)));
}

function sftpReadDirectory(sftp, remotePath) {
  return new Promise((resolve, reject) => sftp.readdir(remotePath, (err, entries) => err ? reject(err) : resolve(entries)));
}

async function sftpDirectory(sftp, remotePath) {
  const input = String(remotePath || '.');
  let resolved, entries, filter = '';
  try {
    resolved = await sftpRealpath(sftp, input);
    entries = await sftpReadDirectory(sftp, resolved);
  } catch (exactError) {
    const normalized = input.replace(/\/+$/, '') || '/';
    const prefix = path.posix.basename(normalized);
    if (!prefix || normalized === '/') throw exactError;
    resolved = await sftpRealpath(sftp, path.posix.dirname(normalized) || '.');
    entries = await sftpReadDirectory(sftp, resolved);
    filter = prefix;
  }
  const rows = entries.filter(entry => entry.filename !== '.' && entry.filename !== '..' && (!filter || entry.filename.toLocaleLowerCase().startsWith(filter.toLocaleLowerCase()))).map(entry => {
    const mode = Number(entry.attrs?.mode) || 0;
    const type = (mode & 0o170000) === 0o040000 ? 'directory' : 'file';
    return { name: entry.filename, type, size: Number(entry.attrs?.size) || 0, modified: Number(entry.attrs?.mtime) || 0, path: path.posix.join(resolved, entry.filename) };
  }).sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'directory' ? -1 : 1));
  return { path: resolved, displayPath: filter ? input : resolved, filter, rows };
}
function sftpStat(sftp, remotePath) {
  return new Promise((resolve, reject) => sftp.stat(remotePath, (err, stats) => err ? reject(err) : resolve(stats)));
}

function sftpTransfer(sftp, method, from, to, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const options = { step: (transferred, _chunk, total) => onProgress(Number(transferred) || 0, Number(total) || 0) };
    try { sftp[method](from, to, options, err => err ? reject(err) : resolve(true)); }
    catch (error) { reject(error); }
  });
}

function reportSftpProgress(event, transfer, status, transferred = 0, total = transfer.total) {
  const safeTotal = Math.max(0, Number(total) || 0);
  const safeTransferred = Math.max(0, Number(transferred) || 0);
  try {
    event.sender.send('ssh:sftp:progress', {
      ...transfer, status, transferred: safeTransferred, total: safeTotal,
      percent: status === 'complete' ? 100 : safeTotal ? Math.min(100, Math.floor(safeTransferred * 100 / safeTotal)) : 0
    });
  } catch {}
}
function localDirectory(localPath) {
  if (process.platform === 'win32' && localPath === WINDOWS_DRIVES_PATH) {
    const rows = [];
    for (let code = 65; code <= 90; code++) {
      const root = String.fromCharCode(code) + ':\\';
      try { if (fs.statSync(root).isDirectory()) rows.push({ name: '本地磁盘 (' + root.slice(0, 2) + ')', type: 'drive', size: 0, modified: 0, path: root }); } catch {}
    }
    return { path: WINDOWS_DRIVES_PATH, displayPath: '此电脑', parent: null, rows };
  }
  const input = String(localPath || os.homedir());
  const resolvedInput = path.resolve(input);
  let resolved = resolvedInput, filter = '';
  try {
    if (!fs.statSync(resolvedInput).isDirectory()) throw Object.assign(new Error('not a directory'), { code: 'ENOTDIR' });
  } catch (exactError) {
    if (!['ENOENT', 'ENOTDIR'].includes(exactError.code)) throw exactError;
    const prefix = path.basename(resolvedInput);
    if (!prefix) throw exactError;
    resolved = path.dirname(resolvedInput);
    if (!fs.statSync(resolved).isDirectory()) throw exactError;
    filter = prefix;
  }
  const rows = fs.readdirSync(resolved, { withFileTypes: true }).filter(entry => !filter || entry.name.toLocaleLowerCase().startsWith(filter.toLocaleLowerCase())).map(entry => {
    const fullPath = path.join(resolved, entry.name);
    let stat;
    try { stat = fs.statSync(fullPath); } catch { stat = null; }
    return { name: entry.name, type: entry.isDirectory() ? 'directory' : 'file', size: stat?.size || 0, modified: stat?.mtimeMs ? Math.floor(stat.mtimeMs / 1000) : 0, path: fullPath };
  }).sort((a, b) => a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'directory' ? -1 : 1);
  const root = path.parse(resolved).root;
  const atWindowsDriveRoot = process.platform === 'win32' && resolved.toLowerCase() === root.toLowerCase();
  return { path: resolved, displayPath: filter ? input : resolved, filter, parent: atWindowsDriveRoot ? WINDOWS_DRIVES_PATH : path.dirname(resolved), rows };
}
ipcMain.handle('clipboard:read', () => clipboard.readText());
ipcMain.handle('clipboard:write', (_e, value) => { clipboard.writeText(String(value ?? '')); return true; });

ipcMain.handle('appearance:pickBackground', async () => {
  const picked = await dialog.showOpenDialog(win, { title: '选择背景图片', properties: ['openFile'], filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }] });
  if (picked.canceled || !picked.filePaths[0]) return null;
  const file = picked.filePaths[0], stat = fs.statSync(file);
  if (stat.size > 2.5 * 1024 * 1024) throw new Error('背景图片需小于 2.5 MB');
  const ext = path.extname(file).toLowerCase();
  const mime = ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp' })[ext];
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
});

ipcMain.handle('local:home', () => os.homedir());
ipcMain.handle('local:list', (_e, localPath) => jsonResult(() => localDirectory(localPath)));
ipcMain.handle('local:pickFiles', async (_e, currentPath) => {
  const startPath = currentPath && fs.existsSync(currentPath) && fs.statSync(currentPath).isDirectory() ? currentPath : os.homedir();
  const picked = await dialog.showOpenDialog(win, { title: '选择要上传的文件', defaultPath: startPath, properties: ['openFile', 'multiSelections'] });
  return picked.canceled ? [] : picked.filePaths;
});

ipcMain.handle('ssh:monitor', async (_e, sessionId) => {
  const session = sessions.get(sessionId);
  if (!session) return { ok: false, error: 'SSH 会话不存在' };
  const command = "printf '__SP_BOOT__\\n'; (uptime -s 2>/dev/null || true); printf '\\n__SP_UP__\\n'; awk '{print $1}' /proc/uptime; printf '\\n__SP_CPU__\\n'; head -n 1 /proc/stat; printf '\\n__SP_MEM__\\n'; awk '/MemTotal:/{t=$2} /MemAvailable:/{a=$2} END{printf \"%s %s\\n\",t,a}' /proc/meminfo; printf '__SP_NET__\\n'; cat /proc/net/dev";
  try { return { ok: true, data: await execRemote(session.client, command) }; }
  catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('ssh:sftp:list', async (_e, { sessionId, remotePath }) => {
  const session = sessions.get(sessionId);
  if (!session) return { ok: false, error: 'SSH 会话不存在' };
  try { return { ok: true, data: await sftpDirectory(await getSftp(session), remotePath) }; }
  catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('ssh:sftp:upload', async (event, { sessionId, localPath, remotePath }) => {
  const session = sessions.get(sessionId);
  if (!session) return { ok: false, error: 'SSH 会话不存在' };
  let transfer = null;
  try {
    const localStat = fs.statSync(localPath);
    if (!localStat.isFile()) throw new Error('目前仅支持上传文件');
    const sftp = await getSftp(session), target = path.posix.join(remotePath, path.basename(localPath));
    try { await sftpStat(sftp, target); throw new Error('远程文件已存在：' + path.posix.basename(target)); } catch (error) { if (error.message.startsWith('远程文件已存在')) throw error; }
    transfer = { sessionId, direction: 'upload', localPath, remotePath: target, total: localStat.size };
    reportSftpProgress(event, transfer, 'progress', 0, localStat.size);
    await sftpTransfer(sftp, 'fastPut', localPath, target, (sent, total) => reportSftpProgress(event, transfer, 'progress', sent, total || localStat.size));
    reportSftpProgress(event, transfer, 'complete', localStat.size, localStat.size);
    return { ok: true, data: { path: target } };
  } catch (error) {
    if (transfer) reportSftpProgress(event, transfer, 'error');
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('ssh:sftp:download', async (event, { sessionId, remotePath, localPath }) => {
  const session = sessions.get(sessionId);
  if (!session) return { ok: false, error: 'SSH 会话不存在' };
  let transfer = null;
  try {
    const sftp = await getSftp(session), stat = await sftpStat(sftp, remotePath);
    if ((Number(stat.mode) & 0o170000) === 0o040000) throw new Error('请先进入远程目录，再选择文件下载');
    const destination = path.resolve(localPath);
    if (fs.existsSync(destination)) throw new Error('本地文件已存在：' + path.basename(destination));
    transfer = { sessionId, direction: 'download', localPath: destination, remotePath, total: Number(stat.size) || 0 };
    reportSftpProgress(event, transfer, 'progress', 0, transfer.total);
    await sftpTransfer(sftp, 'fastGet', remotePath, destination, (received, total) => reportSftpProgress(event, transfer, 'progress', received, total || transfer.total));
    reportSftpProgress(event, transfer, 'complete', transfer.total, transfer.total);
    return { ok: true, data: { path: destination } };
  } catch (error) {
    if (transfer) reportSftpProgress(event, transfer, 'error');
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('servers:list', () => jsonResult(() => db.prepare('SELECT * FROM servers ORDER BY groupName,name').all().map(safeServer)));
ipcMain.handle('servers:save', (_e, data) => jsonResult(() => {
  if (!data.name?.trim() || !data.host?.trim() || !data.username?.trim()) throw new Error('名称、主机和用户名为必填项');
  const row = { name:data.name.trim(), host:data.host.trim(), port:Math.max(1,Math.min(65535,Number(data.port)||22)), username:data.username.trim(), authType:data.authType||'password', password:data.password||'', privateKeyPath:data.privateKeyPath||'', passphrase:data.passphrase||'', groupName:data.groupName?.trim()||'默认', remark:data.remark?.trim()||'' };
  if (data.id) {
    const old = db.prepare('SELECT * FROM servers WHERE id=?').get(data.id); if (!old) throw new Error('服务器不存在');
    if (row.authType !== 'key' && !row.password) row.password = old.password; if (!row.passphrase) row.passphrase = old.passphrase;
    db.prepare('UPDATE servers SET name=@name,host=@host,port=@port,username=@username,authType=@authType,password=@password,privateKeyPath=@privateKeyPath,passphrase=@passphrase,groupName=@groupName,remark=@remark WHERE id=@id').run({...row,id:data.id});
    return data.id;
  }
  const r = db.prepare('INSERT INTO servers(name,host,port,username,authType,password,privateKeyPath,passphrase,groupName,remark) VALUES(@name,@host,@port,@username,@authType,@password,@privateKeyPath,@passphrase,@groupName,@remark)').run(row); return r.lastInsertRowid;
}));
ipcMain.handle('servers:delete', (_e,id) => jsonResult(() => { db.prepare('DELETE FROM servers WHERE id=?').run(id); return true; }));
ipcMain.handle('servers:deleteGroup', (_e,name) => jsonResult(() => db.transaction(() => {
  const groupName=String(name||'').trim();if(!groupName)throw new Error('分组名称不能为空');
  const where="COALESCE(NULLIF(TRIM(groupName),''),'默认')=?";
  const ids=db.prepare(`SELECT id FROM servers WHERE ${where}`).all(groupName).map(row=>row.id);
  if(!ids.length)throw new Error('分组不存在或已删除');
  db.prepare(`DELETE FROM servers WHERE ${where}`).run(groupName);
  return {ids,deleted:ids.length};
})()));
ipcMain.handle('servers:get', (_e,id) => jsonResult(() => { const s=db.prepare('SELECT * FROM servers WHERE id=?').get(id); if(!s) throw new Error('服务器不存在'); return s; }));
ipcMain.handle('servers:pickKey', async () => { const r=await dialog.showOpenDialog(win,{title:'选择 SSH 私钥',properties:['openFile'],filters:[{name:'SSH Key',extensions:['*','pem','key','ppk']} ]}); return r.canceled?null:r.filePaths[0]; });

ipcMain.handle('servers:export', async () => {
  try {
    const picked = await dialog.showSaveDialog(win, { title: '导出 SSH 连接', defaultPath: path.join(os.homedir(), 'ShellPilot-SSH-connections.json'), filters: [{ name: 'JSON 文件', extensions: ['json'] }] });
    if (picked.canceled || !picked.filePath) return { ok: true, data: null };
    const rows = db.prepare('SELECT name,host,port,username,authType,password,privateKeyPath,passphrase,groupName,remark FROM servers ORDER BY groupName,name').all();
    const groups = new Map();
    for (const row of rows) {
      const name = String(row.groupName || '默认').trim() || '默认';
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push({ ...row, groupName: name });
    }
    const payload = { format: 'ShellPilot SSH Connections', version: 1, exportedAt: new Date().toISOString(), groups: [...groups].map(([name, servers]) => ({ name, servers })) };
    fs.writeFileSync(picked.filePath, JSON.stringify(payload, null, 2), 'utf8');
    return { ok: true, data: { path: picked.filePath, count: rows.length, groups: groups.size } };
  } catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('servers:import', async () => {
  try {
    const picked = await dialog.showOpenDialog(win, { title: '导入 SSH 连接', properties: ['openFile'], filters: [{ name: 'JSON 文件', extensions: ['json'] }] });
    if (picked.canceled || !picked.filePaths[0]) return { ok: true, data: null };
    const payload = JSON.parse(fs.readFileSync(picked.filePaths[0], 'utf8').replace(/^\uFEFF/, ''));
    let groups;
    if (Array.isArray(payload.groups)) groups = payload.groups;
    else if (Array.isArray(payload.servers)) {
      const grouped = new Map();
      for (const server of payload.servers) { const name = String(server.groupName || '默认'); if (!grouped.has(name)) grouped.set(name, []); grouped.get(name).push(server); }
      groups = [...grouped].map(([name, servers]) => ({ name, servers }));
    } else throw new Error('文件中没有有效的 SSH 分组');
    const exists = db.prepare("SELECT 1 FROM servers WHERE name=? AND host=? AND port=? AND username=? AND COALESCE(NULLIF(TRIM(groupName),''),'默认')=? LIMIT 1");
    const insert = db.prepare('INSERT INTO servers(name,host,port,username,authType,password,privateKeyPath,passphrase,groupName,remark) VALUES(@name,@host,@port,@username,@authType,@password,@privateKeyPath,@passphrase,@groupName,@remark)');
    let imported = 0, skipped = 0;
    db.transaction(() => {
      for (const group of groups) {
        const groupName = String(group?.name || '默认').trim() || '默认';
        const servers = Array.isArray(group?.servers) ? group.servers : Array.isArray(group?.connections) ? group.connections : [];
        for (const item of servers) {
          const row = {
            name: String(item?.name || '').trim(), host: String(item?.host || '').trim(),
            port: Math.max(1, Math.min(65535, Number(item?.port) || 22)), username: String(item?.username || '').trim(),
            authType: item?.authType === 'key' ? 'key' : 'password', password: String(item?.password || ''),
            privateKeyPath: String(item?.privateKeyPath || ''), passphrase: String(item?.passphrase || ''), groupName,
            remark: String(item?.remark || '')
          };
          if (!row.name || !row.host || !row.username || exists.get(row.name, row.host, row.port, row.username, row.groupName)) { skipped++; continue; }
          insert.run(row); imported++;
        }
      }
    })();
    return { ok: true, data: { imported, skipped, groups: groups.length } };
  } catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('commands:list', (_e, opts={}) => jsonResult(() => {
  const page=Math.max(1,Number(opts.page)||1), pageSize=Math.max(1,Math.min(200,Number(opts.pageSize)||60));
  const q=String(opts.q||'').trim(), category=String(opts.category||'全部');
  const where=[], args=[];
  if(q){where.push('(name LIKE ? OR command LIKE ? OR description LIKE ? OR category LIKE ?)'); const like=`%${q}%`;args.push(like,like,like,like);}
  if(category!=='全部'){where.push('category=?');args.push(category);}
  if(opts.favoriteOnly){where.push('favorite=1');}
  const sqlWhere=where.length?' WHERE '+where.join(' AND '):'';
  const total=db.prepare('SELECT COUNT(*) AS n FROM commands'+sqlWhere).get(...args).n;
  const rows=db.prepare('SELECT id,name,category,command,description,params,favorite,createdAt,updatedAt FROM commands'+sqlWhere+' ORDER BY favorite DESC,category,sortOrder,name LIMIT ? OFFSET ?').all(...args,pageSize,(page-1)*pageSize).map(r=>({...r,params:JSON.parse(r.params||'[]'),favorite:!!r.favorite}));
  const categories=db.prepare('SELECT c.name AS category,COUNT(m.id) AS count FROM command_categories c LEFT JOIN commands m ON m.category=c.name GROUP BY c.name ORDER BY c.sortOrder,c.name').all();
  return {rows,total,page,pageSize,pages:Math.max(1,Math.ceil(total/pageSize)),categories};
}));
ipcMain.handle('commands:palette', () => jsonResult(() => {
  const categories=db.prepare('SELECT c.name AS category,COUNT(m.id) AS count FROM command_categories c LEFT JOIN commands m ON m.category=c.name GROUP BY c.name ORDER BY c.sortOrder,c.name').all();
  const rows=db.prepare('SELECT m.id,m.name,m.category,m.command,m.description,m.params,m.favorite,m.createdAt,m.updatedAt FROM commands m LEFT JOIN command_categories c ON c.name=m.category ORDER BY COALESCE(c.sortOrder,2147483647),m.sortOrder,m.id').all().map(r=>({...r,params:JSON.parse(r.params||'[]'),favorite:!!r.favorite}));
  return {rows,categories};
}));
ipcMain.handle('commands:categoryCreate', (_e, name) => jsonResult(() => {
  const category=String(name||'').trim(); if(!category) throw new Error('分组名称不能为空');
  if(category==='自定义')throw new Error('“自定义”分组已停用，请使用其他名称');
  if(db.prepare('SELECT name FROM command_categories').all().some(row=>row.name.toLocaleLowerCase()===category.toLocaleLowerCase()))throw new Error(`分组“${category}”已存在`);
  db.prepare('INSERT INTO command_categories(name,sortOrder) VALUES(?,?)').run(category,nextCategoryOrder()); return category;
}));
ipcMain.handle('commands:categoryRename', (_e, { name: oldName, newName }) => jsonResult(() => {
  const previous=String(oldName||'').trim(),next=String(newName||'').trim();
  if(!previous||!next)throw new Error('分组名称不能为空');
  if(next==='自定义')throw new Error('“自定义”分组已停用，请使用其他名称');
  if(!db.prepare('SELECT 1 FROM command_categories WHERE name=?').get(previous))throw new Error('命令分组不存在');
  if(db.prepare('SELECT name FROM command_categories WHERE name<>?').all(previous).some(row=>row.name.toLocaleLowerCase()===next.toLocaleLowerCase()))throw new Error(`分组“${next}”已存在`);
  if(previous===next)return next;
  const row=db.prepare('SELECT sortOrder FROM command_categories WHERE name=?').get(previous);
  db.transaction(()=>{db.prepare('UPDATE commands SET category=? WHERE category=?').run(next,previous);db.prepare('UPDATE command_categories SET name=? WHERE name=?').run(next,previous);})();
  return {category:next,sortOrder:row.sortOrder};
}));
ipcMain.handle('commands:categoryDelete', (_e, name) => jsonResult(() => {
  const category=String(name||'').trim();
  if(!db.prepare('SELECT 1 FROM command_categories WHERE name=?').get(category))throw new Error('命令分组不存在');
  const count=db.prepare('SELECT COUNT(*) AS n FROM commands WHERE category=?').get(category).n;
  db.transaction(()=>{
    db.prepare('DELETE FROM commands WHERE category=?').run(category);
    db.prepare('DELETE FROM command_categories WHERE name=?').run(category);
  })();
  return {deleted:count};
}));
ipcMain.handle('commands:clearAll', () => jsonResult(() => db.transaction(() => {
  const commands=db.prepare('SELECT COUNT(*) AS n FROM commands').get().n;
  const groups=db.prepare('SELECT COUNT(*) AS n FROM command_categories').get().n;
  db.prepare('DELETE FROM commands').run();
  db.prepare('DELETE FROM command_categories').run();
  return {commands,groups};
})()));
ipcMain.handle('commands:reorderCategories', (_e, names) => jsonResult(() => {
  if(!Array.isArray(names))throw new Error('分组顺序无效');
  const current=db.prepare('SELECT name FROM command_categories').all().map(row=>row.name);
  const order=names.map(name=>String(name));
  if(new Set(order).size!==order.length||order.length!==current.length||order.some(name=>!current.includes(name)))throw new Error('分组顺序已变化，请刷新后重试');
  const update=db.prepare('UPDATE command_categories SET sortOrder=? WHERE name=?');
  db.transaction(rows=>rows.forEach((name,index)=>update.run(index,name)))(order);
  return true;
}));
ipcMain.handle('commands:reorder', (_e, { category, ids }) => jsonResult(() => {
  const group=String(category||'');
  if(!Array.isArray(ids))throw new Error('命令顺序无效');
  const order=ids.map(Number);
  const current=db.prepare('SELECT id FROM commands WHERE category=?').all(group).map(row=>row.id);
  if(new Set(order).size!==order.length||order.length!==current.length||order.some(id=>!current.includes(id)))throw new Error('命令顺序已变化，请刷新后重试');
  const update=db.prepare('UPDATE commands SET sortOrder=? WHERE id=? AND category=?');
  db.transaction(rows=>rows.forEach((id,index)=>update.run(index,id,group)))(order);
  return true;
}));
function hasCommandNameConflict(name, category, excludeId = 0) {
  const normalize = value => String(value ?? '').trim().toLocaleLowerCase();
  const targetName = normalize(name), targetCategory = normalize(category);
  return db.prepare('SELECT id,name,category FROM commands WHERE id<>?').all(Number(excludeId) || 0)
    .some(row => normalize(row.name) === targetName && normalize(row.category) === targetCategory);
}

ipcMain.handle('commands:save', (_e, d) => jsonResult(() => {
  if(!d.name?.trim()||!d.command?.trim()) throw new Error('命令名称和命令内容不能为空');
  const params=Array.isArray(d.params)?d.params:[];
  const requestedCategory=(d.category||'').trim();
  const row={name:d.name.trim(),category:!requestedCategory||requestedCategory==='自定义'?'其他':requestedCategory,command:d.command.trim(),description:d.description||'',params:JSON.stringify(params),favorite:d.favorite?1:0};
  if(hasCommandNameConflict(row.name,row.category,d.id))throw new Error(`分组“${row.category}”中已存在同名命令“${row.name}”`);
  if(!db.prepare('SELECT 1 FROM command_categories WHERE name=?').get(row.category))db.prepare('INSERT INTO command_categories(name,sortOrder) VALUES(?,?)').run(row.category,nextCategoryOrder());
  if(d.id){
    const existing=db.prepare('SELECT category,sortOrder FROM commands WHERE id=?').get(d.id);
    if(!existing)throw new Error('快捷命令不存在');
    row.sortOrder=existing.category===row.category?existing.sortOrder:nextCommandOrder(row.category);
    db.prepare('UPDATE commands SET name=@name,category=@category,command=@command,description=@description,params=@params,favorite=@favorite,sortOrder=@sortOrder,updatedAt=CURRENT_TIMESTAMP WHERE id=@id').run({...row,id:d.id});return d.id;
  }
  row.sortOrder=nextCommandOrder(row.category);
  return db.prepare('INSERT INTO commands(name,category,command,description,params,favorite,sortOrder) VALUES(@name,@category,@command,@description,@params,@favorite,@sortOrder)').run(row).lastInsertRowid;
}));
ipcMain.handle('commands:delete', (_e,id)=>jsonResult(()=>{db.prepare('DELETE FROM commands WHERE id=?').run(id);return true;}));
ipcMain.handle('commands:toggleFavorite', (_e,{id,favorite})=>jsonResult(()=>{db.prepare('UPDATE commands SET favorite=?,updatedAt=CURRENT_TIMESTAMP WHERE id=?').run(favorite?1:0,id);return true;}));
ipcMain.handle('commands:export', async () => {
  const rows=db.prepare('SELECT name,category,command,description,params,favorite FROM commands ORDER BY category,name').all().map(r=>({...r,params:JSON.parse(r.params||'[]'),favorite:!!r.favorite}));
  const r=await dialog.showSaveDialog(win,{title:'导出快捷命令',defaultPath:'shellpilot-commands.json',filters:[{name:'JSON',extensions:['json']},{name:'CSV',extensions:['csv']}]});
  if(r.canceled||!r.filePath)return {ok:true,data:null};
  const content=path.extname(r.filePath).toLowerCase()==='.csv'?toCsv(rows):JSON.stringify({format:'shellpilot-commands',version:1,commands:rows},null,2);
  fs.writeFileSync(r.filePath,content,'utf8');return {ok:true,data:{path:r.filePath,count:rows.length}};
});
function toCsv(rows){const esc=v=>'"'+String(v??'').replace(/"/g,'""')+'"';return '\ufeff'+['name,category,command,description,params,favorite',...rows.map(r=>[r.name,r.category,r.command,r.description,JSON.stringify(r.params),r.favorite?1:0].map(esc).join(','))].join('\r\n');}
function parseCsv(text){const lines=text.replace(/^\ufeff/,'').split(/\r?\n/).filter(Boolean);if(!lines.length)return[];const parse=line=>{const out=[];let s='',q=false;for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'&&q&&line[i+1]==='"'){s+='"';i++;}else if(c==='"')q=!q;else if(c===','&&!q){out.push(s);s='';}else s+=c;}out.push(s);return out;};const headers=parse(lines.shift()).map(x=>x.toLowerCase());return lines.map(line=>{const a=parse(line),r={};headers.forEach((h,i)=>r[h]=a[i]??'');try{r.params=JSON.parse(r.params||'[]');}catch{r.params=[];}r.favorite=r.favorite==='1'||r.favorite==='true';return r;});}
ipcMain.handle('commands:import',async()=>{
 const r=await dialog.showOpenDialog(win,{title:'导入快捷命令',properties:['openFile'],filters:[{name:'命令文件',extensions:['json','csv']} ]});
 if(r.canceled||!r.filePaths[0])return {ok:true,data:null};
 try{const file=r.filePaths[0],txt=fs.readFileSync(file,'utf8');let rows;
  if(path.extname(file).toLowerCase()==='.csv')rows=parseCsv(txt);else{const parsed=JSON.parse(txt);rows=Array.isArray(parsed)?parsed:(parsed.commands||parsed.shortcuts||parsed.data||[]);}
  if(!Array.isArray(rows))throw new Error('无法识别命令列表');
  const normalize=x=>{const category=String(x.category||x.group||x.folder||'导入').trim()||'导入';return{name:String(x.name||x.title||x.label||'未命名命令'),category:category==='自定义'?'其他':category,command:String(x.command||x.cmd||x.shell||x.content||''),description:String(x.description||x.desc||''),params:JSON.stringify(Array.isArray(x.params)?x.params:[]),favorite:x.favorite?1:0}};
  const insert=db.prepare('INSERT INTO commands(name,category,command,description,params,favorite,sortOrder) VALUES(@name,@category,@command,@description,@params,@favorite,@sortOrder)');
   const tx=db.transaction(items=>{let n=0,skipped=0;for(const item of items){const row=normalize(item);if(!row.command.trim()||hasCommandNameConflict(row.name,row.category)){skipped++;continue;}if(!db.prepare('SELECT 1 FROM command_categories WHERE name=?').get(row.category))db.prepare('INSERT INTO command_categories(name,sortOrder) VALUES(?,?)').run(row.category,nextCategoryOrder());row.sortOrder=nextCommandOrder(row.category);insert.run(row);n++;}return {imported:n,skipped};});
  return {ok:true,data:tx(rows)};
 }catch(e){return {ok:false,error:'导入失败：'+e.message};}
});

ipcMain.handle('ssh:connect', async (_e,id) => {
 const server=db.prepare('SELECT * FROM servers WHERE id=?').get(id); if(!server) return {ok:false,error:'服务器不存在'};
 const sessionId=`ssh-${Date.now()}-${Math.random().toString(16).slice(2)}`; const client=new Client();
 return await new Promise(resolve=>{
  let settled=false; const finish=x=>{if(!settled){settled=true;resolve(x);}};
  const config={host:server.host,port:server.port,username:server.username,readyTimeout:15000,keepaliveInterval:10000,keepaliveCountMax:3};
  if(server.authType==='key'){
   try{if(!server.privateKeyPath||!fs.existsSync(server.privateKeyPath))throw new Error('找不到私钥文件');config.privateKey=fs.readFileSync(server.privateKeyPath);if(server.passphrase)config.passphrase=server.passphrase;}catch(e){finish({ok:false,error:e.message});return;}
  }else config.password=server.password;
  client.on('ready',()=>{sessions.set(sessionId,{client,server,channel:null,sftp:null});finish({ok:true,data:{sessionId,serverName:server.name}});});
  client.on('error',e=>{if(!settled)finish({ok:false,error:e.message});if(win&&!win.isDestroyed())win.webContents.send('ssh:event',{sessionId,type:'error',message:e.message});});
  client.on('close',()=>{sessions.delete(sessionId);if(win&&!win.isDestroyed())win.webContents.send('ssh:event',{sessionId,type:'close'});});
  client.connect(config);
 });
});
ipcMain.handle('ssh:shell',async(_e,request)=>{const sessionId=typeof request==='string'?request:request?.sessionId;const s=sessions.get(sessionId);if(!s)return{ok:false,error:'SSH 会话不存在'};const cols=Math.max(2,Math.min(500,Number(request?.cols)||120)),rows=Math.max(1,Math.min(300,Number(request?.rows)||32));return await new Promise(resolve=>s.client.shell({term:'xterm-256color',cols,rows,env:{LANG:'zh_CN.UTF-8',VIMINIT:'set encoding=utf-8 | set fileencodings=utf-8,gb18030,gbk,gb2312'}},(err,stream)=>{if(err){resolve({ok:false,error:err.message});return;}s.channel=stream;const stdoutDecoder=new StringDecoder('utf8'),stderrDecoder=new StringDecoder('utf8');const send=data=>{if(data&&win&&!win.isDestroyed())win.webContents.send('ssh:data',{sessionId,data});};stream.on('data',data=>send(stdoutDecoder.write(data)));stream.stderr.on('data',data=>send(stderrDecoder.write(data)));stream.on('close',()=>{send(stdoutDecoder.end());send(stderrDecoder.end());if(win&&!win.isDestroyed())win.webContents.send('ssh:event',{sessionId,type:'shell-close'});});resolve({ok:true});}));});
ipcMain.handle('ssh:write',(_e,{sessionId,data})=>jsonResult(()=>{const s=sessions.get(sessionId);if(!s?.channel)throw new Error('终端尚未就绪');s.channel.write(String(data));return true;}));
ipcMain.handle('ssh:run',(_e,{sessionId,command})=>jsonResult(()=>{const s=sessions.get(sessionId);if(!s?.channel||s.channel.destroyed)throw new Error('终端尚未就绪');const line=String(command||'');if(!line.trim())throw new Error('命令不能为空');s.channel.write(`\x15${line}\r`);db.prepare('INSERT INTO history(serverName,command,exitCode) VALUES(?,?,?)').run(s.server.name,line,null);return true;}));
ipcMain.handle('ssh:resize',(_e,{sessionId,cols,rows})=>jsonResult(()=>{const s=sessions.get(sessionId);if(s?.channel)s.channel.setWindow(Math.max(1,rows|0),Math.max(2,cols|0),0,0);return true;}));
ipcMain.handle('ssh:disconnect',(_e,sessionId)=>jsonResult(()=>{const s=sessions.get(sessionId);if(s){s.client.end();sessions.delete(sessionId);}return true;}));
ipcMain.handle('ssh:exec',async(_e,{sessionId,command,cwd})=>{const s=sessions.get(sessionId);if(!s)return{ok:false,error:'SSH 会话不存在'};const originalCommand=String(command||''),workdir=String(cwd||'').trim(),quote=value=>`'${value.replace(/'/g,"'\\\"'\\\"'")}'`,runCommand=workdir?`cd -- ${quote(workdir)} && ${originalCommand}`:originalCommand;return await new Promise(resolve=>{s.client.exec(runCommand,(err,stream)=>{if(err){resolve({ok:false,error:err.message});return;}let stdout='',stderr='';const stdoutDecoder=new StringDecoder('utf8'),stderrDecoder=new StringDecoder('utf8');stream.on('data',d=>stdout+=stdoutDecoder.write(d));stream.stderr.on('data',d=>stderr+=stderrDecoder.write(d));stream.on('close',code=>{stdout+=stdoutDecoder.end();stderr+=stderrDecoder.end();db.prepare('INSERT INTO history(serverName,command,exitCode) VALUES(?,?,?)').run(s.server.name,originalCommand,code);resolve({ok:true,data:{stdout,stderr,code}});});});});});
ipcMain.handle('history:list',()=>jsonResult(()=>db.prepare('SELECT * FROM history ORDER BY id DESC LIMIT 200').all()));
ipcMain.handle('app:openExternal',(_e,url)=>{if(/^https:\/\//i.test(url))shell.openExternal(url);});

app.whenReady().then(()=>{Menu.setApplicationMenu(null);initDb();createWindow();app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)createWindow();});});
app.on('before-quit',()=>{for(const s of sessions.values())try{s.client.end();}catch{}if(db)db.close();});
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});
