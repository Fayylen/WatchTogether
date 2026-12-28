const { app, BrowserWindow, ipcMain, session, desktopCapturer, Menu } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { X509Certificate } = require('node:crypto');
let pinnedHost = '', pinnedFingerprint = '';
function pin(value) { return String(value || '').replace(/:/g,'').toLowerCase(); }
let win;
let picker;
const config = () => path.join(app.getPath('userData'), 'connection.json');
function openSetup() { win.loadFile(path.join(__dirname, 'setup.html')); }
function connect(url) {
  const target = new URL(url);
  if (!['http:', 'https:'].includes(target.protocol)) throw Error('Введите HTTP(S) адрес');
  const fingerprint = pin(target.hash.match(/(?:^|&)cert=([a-fA-F0-9:]+)/)?.[1]);
  if (fingerprint && (target.protocol !== 'https:' || !/^[a-f0-9]{64}$/.test(fingerprint))) throw Error('Некорректный отпечаток сертификата');
  pinnedHost = fingerprint ? target.hostname : '';
  pinnedFingerprint = fingerprint;
  fs.writeFileSync(config(), JSON.stringify({ url: target.href }));
  win.loadURL(target.href);
}
async function chooseSource(request, callback) {
  if (picker || !request.userGesture || request.frame !== win.webContents.mainFrame) return callback(null);
  let sources;
  try {
    sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } });
  } catch { return callback(null); }
  if (!sources.length || picker) return callback(null);
  const window = new BrowserWindow({
    parent: win, modal: true, width: 800, height: 660, minWidth: 620, minHeight: 450,
    title: 'Выбор источника трансляции', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'picker-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  picker = { window, sources, callback, audioRequested: request.audioRequested };
  window.on('closed', () => {
    if (picker?.window === window) { picker = null; callback(null); }
  });
  window.loadFile(path.join(__dirname, 'picker.html'));
}
app.whenReady().then(() => {
  win = new BrowserWindow({ width: 1250, height: 850, minWidth: 750, minHeight: 520, title: 'WatchTogether', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  session.defaultSession.setDisplayMediaRequestHandler(chooseSource);
  session.defaultSession.setCertificateVerifyProc((request, callback) => {
    if (!pinnedHost || request.hostname !== pinnedHost) return callback(-3);
    try {
      const certificate = new X509Certificate(request.certificate.data);
      const valid = Date.now() >= Date.parse(certificate.validFrom) && Date.now() <= Date.parse(certificate.validTo);
      callback(valid && pin(certificate.fingerprint256) === pinnedFingerprint ? 0 : -2);
    } catch { callback(-2); }
  });
  ipcMain.handle('capture:list', event => {
    if (!picker || event.sender !== picker.window.webContents) return [];
    return picker.sources.map(source => ({ id: source.id, name: source.name, image: source.thumbnail.isEmpty() ? '' : source.thumbnail.toDataURL() }));
  });
  ipcMain.handle('capture:select', (event, id, audio) => {
    if (!picker || event.sender !== picker.window.webContents) return false;
    const selected = picker.sources.find(source => source.id === id);
    if (!selected) return false;
    const active = picker;
    picker = null;
    active.callback({ video: selected, ...(audio && active.audioRequested ? { audio: 'loopback' } : {}) });
    active.window.close();
    return true;
  });
  ipcMain.handle('capture:cancel', event => {
    if (picker && event.sender === picker.window.webContents) picker.window.close();
  });
  ipcMain.handle('connect', (event, url) => {
    if (event.sender !== win.webContents || !event.senderFrame.url.startsWith('file:')) return 'Доступ запрещён';
    try { connect(url); return true; } catch (error) { return error.message; }
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'Подключение', submenu: [{ label: 'Изменить адрес сервера', click: openSetup }, { role: 'reload', label: 'Обновить' }, { role: 'quit', label: 'Выход' }] }]));
  try { connect(JSON.parse(fs.readFileSync(config(), 'utf8')).url); } catch { openSetup(); }
});
app.on('window-all-closed', () => app.quit());
