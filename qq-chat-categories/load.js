const require = process.getBuiltinModule('module').createRequire(snowlora.script);
const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow } = require('electron');

const handle = String(snowlora.window || '').toLowerCase();
const target = BrowserWindow.getAllWindows().find(window => {
  try {
    if (window.isDestroyed()) return false;
    const nativeHandle = window.getNativeWindowHandle();
    const value = nativeHandle.length >= 8 ? nativeHandle.readBigUInt64LE() : nativeHandle.readUInt32LE();
    return value.toString(16) === handle;
  } catch {
    return false;
  }
});
if (!target) return;

const wc = target.webContents;
const registryKey = Symbol.for('snowlora.qq-chat-categories.windows');
const windows = globalThis[registryKey] ??= new Map();
if (windows.has(wc.id)) return;

const createCategories = require('./categories.cjs');
const createRecentList = require('./recent-list.cjs');
const createCategoryStrip = require('./category-strip.cjs');
const mountChatCategories = require('./renderer.cjs');
const css = fs.readFileSync(path.join(path.dirname(snowlora.script), 'styles.css'), 'utf8');
const source = `(() => {
  const createCategories = (${createCategories.toString()});
  const createRecentList = (${createRecentList.toString()});
  const createCategoryStrip = (${createCategoryStrip.toString()});
  const mountChatCategories = (${mountChatCategories.toString()});
  const model = createCategories({
    getItem: key => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value)
  });
  mountChatCategories(window, document, model, createRecentList, createCategoryStrip, ${JSON.stringify(css)});
})()`;

let loading;
let installed = false;
let disposed = false;

function isMainChat(url) {
  try {
    const page = new URL(url);
    return page.protocol === 'app:' && page.pathname.endsWith('/renderer/index.html') &&
      /^#\/main(?:[/?]|$)/.test(page.hash);
  } catch {
    return false;
  }
}

async function install() {
  if (disposed || installed || loading || wc.isDestroyed() || wc.isLoadingMainFrame() || !isMainChat(wc.getURL())) return;
  const attempt = wc.executeJavaScript(source);
  loading = attempt;
  try {
    await attempt;
    if (loading === attempt) installed = true;
  } catch {
    console.warn('[qq-chat-categories] 聊天分类界面加载失败。');
  } finally {
    if (loading === attempt) loading = null;
  }
}

function onLoad() { installed = false; loading = null; void install(); }
function onRoute(_event, _url, mainFrame) { if (mainFrame) void install(); }
function detach() {
  disposed = true;
  loading = null;
  wc.removeListener('did-finish-load', onLoad);
  wc.removeListener('did-navigate-in-page', onRoute);
  wc.removeListener('destroyed', detach);
  windows.delete(wc.id);
}

windows.set(wc.id, detach);
wc.on('did-finish-load', onLoad);
wc.on('did-navigate-in-page', onRoute);
wc.once('destroyed', detach);
await install();
