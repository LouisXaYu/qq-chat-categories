'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const nodeModule = require('node:module');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

test('SnowLora runs the renderer only on the QQ main document and once per document', async () => {
  const script = path.resolve(__dirname, '../qq-chat-categories/load.js');
  const nativeRequire = nodeModule.createRequire(script);
  const handle = Buffer.alloc(8);
  handle.writeBigUInt64LE(123n);
  const sends = [];
  let url = 'app://./renderer/index.html#/blank';
  const wc = Object.assign(new EventEmitter(), {
    id: 7,
    getURL: () => url,
    isDestroyed: () => false,
    isLoadingMainFrame: () => false,
    async executeJavaScript(source) { sends.push(new vm.Script(source)); }
  });
  const process = {
    getBuiltinModule: () => ({ createRequire: () => name => name === 'electron' ? {
      BrowserWindow: { getAllWindows: () => [{
        getNativeWindowHandle: () => handle,
        isDestroyed: () => false,
        webContents: wc
      }] }
    } : nativeRequire(name) })
  };
  const context = vm.createContext({ process, snowlora: { script, window: '7b' }, URL, console });
  const load = new vm.Script('(async () => {\n' + fs.readFileSync(script, 'utf8') + '\n})()');
  await load.runInContext(context);
  await load.runInContext(context);
  assert.equal(sends.length, 0);
  url = 'https://example.test/renderer/index.html#/main';
  wc.emit('did-finish-load');
  assert.equal(sends.length, 0);
  url = 'app://./renderer/index.html#/main/message';
  wc.emit('did-navigate-in-page', {}, url, true);
  wc.emit('did-navigate-in-page', {}, url, true);
  await new Promise(setImmediate);
  assert.equal(sends.length, 1);
  wc.emit('did-finish-load');
  await new Promise(setImmediate);
  assert.equal(sends.length, 2);
  wc.emit('destroyed');
  assert.equal(wc.listenerCount('did-navigate-in-page'), 0);
  assert.equal(wc.listenerCount('did-finish-load'), 0);
});
