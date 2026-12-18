'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const createRecentList = require('../qq-chat-categories/recent-list.cjs');

function makeList() {
  const group = { contactId: '101', chatType: 2, peerUid: '42', peerName: '同名会话', topFlag: 1 };
  const person = { contactId: '102', chatType: 1, peerUid: '42', peerName: '同名会话', remark: '备注', unread: 3 };
  const oldGroup = { contactId: '104', chatType: 2, peerUid: '98', peerName: '列表底部' };
  const system = { contactId: '103', chatType: 132, peerName: '系统通知' };
  const map = Object.fromEntries([group, person, system, oldGroup].map(record => [record.contactId, record]));
  let source = ['101', '102', '103', '104'];
  const viewportElement = {
    querySelectorAll: () => [group, person].map(item => ({ getAttribute: () => item.contactId }))
  };
  let pinnedList;
  let pinnedRows = [];
  let collapseBar;
  const recent = {
    querySelectorAll(selector) {
      if (selector === '.viewport-list') return [viewportElement];
      if (selector === '.rc-pin-list') return pinnedList ? [pinnedList] : [];
      if (selector === '.pin-collapse-bar') return collapseBar ? [collapseBar] : [];
      return [];
    },
    querySelector: () => null
  };
  const cache = { rCData: map };
  const bindings = [{ cache: { rCData: { 101: group } } }, { cache }];
  const container = { container: { _bindingDictionary: { _map: new Map([['store', bindings]]) } } };
  const viewport = { isUnmounted: false, subTree: { el: viewportElement }, setupState: { qq_container__vue: container } };
  const viewportType = {};
  const parent = { isUnmounted: false, proxy: { $forceUpdate: update } };
  viewport.parent = parent;

  function vnode(type, props, options = {}) {
    return { __v_isVNode: true, type, props, key: null, ...options };
  }

  parent.render = () => {
    const child = vnode(viewportType, {
      'data-source': source, 'estimated-count': 90, 'estimated-top-count': 37
    }, { el: viewportElement, patchFlag: 8, dynamicProps: ['data-source', 'estimated-count', 'estimated-top-count'] });
    return vnode('section', null, { children: [child], dynamicChildren: [child] });
  };

  function update() {
    parent.subTree = parent.render();
    viewport.vnode = parent.subTree.children[0];
    viewport.vnode.component = viewport;
    viewport.props = { dataSource: viewport.vnode.props['data-source'] };
  }

  update();
  recent._vnode = vnode({}, null, { component: parent });
  viewportElement.parentElement = recent;
  function node(id) {
    const attributes = new Set();
    return {
      dataset: { contactId: id },
      hasAttribute: attr => attributes.has(attr),
      setAttribute: attr => attributes.add(attr),
      removeAttribute: attr => attributes.delete(attr)
    };
  }

  function setNativePins(ids) {
    cache.pinnedCacheList = ids;
    pinnedRows = ids.map(node);
    collapseBar = { ...node(), matches: selector => selector === '.pin-collapse-bar' };
    pinnedList = { ...node(), nextElementSibling: collapseBar, querySelectorAll: () => pinnedRows };
    return { list: pinnedList, rows: pinnedRows, collapseBar };
  }

  return { recent, parent, viewport, cache, map, setNativePins, source: () => source, setSource(items) { source = items; update(); } };
}

test('filters the complete native input and leaves original entries and order intact', () => {
  const fixture = makeList();
  const adapter = createRecentList(fixture.recent, () => {});
  assert.ok(adapter);
  adapter.setFilter(chat => chat.kind === 'group');
  const projected = fixture.parent.subTree.children[0];
  assert.deepEqual(projected.props['data-source'], ['101', '104']);
  assert.equal(fixture.parent.subTree.dynamicChildren[0], projected);
  assert.deepEqual(fixture.source(), ['101', '102', '103', '104']);
  assert.deepEqual(adapter.getChats(), [
    { key: 'group:42', kind: 'group', name: '同名会话' },
    { key: 'private:42', kind: 'private', name: '备注' },
    { key: 'group:98', kind: 'group', name: '列表底部' }
  ]);
});

test('native updates while filtered recompute the projection and counts', () => {
  const fixture = makeList();
  const counts = [];
  const adapter = createRecentList(fixture.recent, value => counts.push(value));
  adapter.setFilter(chat => chat.kind === 'private');
  fixture.map['105'] = { contactId: '105', chatType: 100, peerUid: 'new-person', peerName: '临时私聊' };
  fixture.setSource(['101', '105', '102', '104']);
  assert.deepEqual(fixture.parent.subTree.children[0].props['data-source'], ['105', '102']);
  assert.deepEqual(counts.at(-1), { available: true, visible: 2 });
});

test('filtered scrolling uses real match counts and a zero-based window', () => {
  const fixture = makeList();
  const adapter = createRecentList(fixture.recent, () => {});
  adapter.setFilter(chat => chat.kind === 'group');
  let viewport = fixture.parent.subTree.children[0].props;
  assert.equal(viewport['estimated-count'], 2);
  assert.equal(viewport['estimated-top-count'], 0);
  adapter.setFilter(null);
  viewport = fixture.parent.subTree.children[0].props;
  assert.equal(viewport['estimated-count'], 90);
  assert.equal(viewport['estimated-top-count'], 37);
});

test('reports the QQ data boundary even after projecting a category', () => {
  const fixture = makeList();
  const adapter = createRecentList(fixture.recent, () => {});
  assert.equal(adapter.hasUnloadedChats(), true);
  adapter.setFilter(chat => chat.kind === 'group');
  assert.equal(adapter.hasUnloadedChats(), true);
});

test('restores the exact native input when showing all chats or disposing the adapter', () => {
  const fixture = makeList();
  const nativeRender = fixture.parent.render;
  const adapter = createRecentList(fixture.recent, () => {});
  adapter.setFilter(() => false);
  assert.deepEqual(fixture.parent.subTree.children[0].props['data-source'], []);
  adapter.setFilter(null);
  assert.equal(fixture.parent.subTree.children[0].props['data-source'], fixture.source());
  adapter.setFilter(chat => chat.kind === 'private');
  adapter.dispose();
  assert.equal(fixture.parent.render, nativeRender);
  assert.equal(fixture.parent.subTree.children[0].props['data-source'], fixture.source());
});

test('skips a viewport with no matches to rendered native rows', () => {
  const fixture = makeList();
  fixture.setSource(['unrelated']);
  const nativeRender = fixture.parent.render;
  assert.equal(createRecentList(fixture.recent, () => {}), null);
  assert.equal(fixture.parent.render, nativeRender);
});

test('a partially populated metadata cache cannot bind to the conversation list', () => {
  const fixture = makeList();
  delete fixture.map['102'];
  assert.ok(!createRecentList(fixture.recent, () => {}));
});

test('a disappearing cache entry restores all native rows and reports filtering unavailable', () => {
  const fixture = makeList();
  const states = [];
  const adapter = createRecentList(fixture.recent, state => states.push(state));
  adapter.setFilter(chat => chat.kind === 'private');
  delete fixture.map['102'];
  fixture.setSource(['102', '101', '103', '104']);
  assert.equal(fixture.parent.subTree.children[0].props['data-source'], fixture.source());
  assert.deepEqual(states.at(-1), { available: false, visible: 4 });
});

test('a conversation with a numeric account number and no name still has a searchable label', () => {
  const fixture = makeList();
  fixture.map['102'] = { contactId: '102', chatType: 1, peerUin: 4212 };
  const adapter = createRecentList(fixture.recent, () => {});
  assert.equal(adapter.getChats().find(chat => chat.key === 'private:4212').name, '4212');
});

test('unread metadata comes from the full native input while another category is visible', () => {
  const fixture = makeList();
  Object.assign(fixture.map['101'], { unreadCnt: '0' });
  Object.assign(fixture.map['102'], { unreadCnt: '8', isMsgDisturb: true });
  Object.assign(fixture.map['103'], { unreadChatCnt: 3 });
  Object.assign(fixture.map['104'], { unreadCnt: '2' });
  const adapter = createRecentList(fixture.recent, () => {});
  adapter.setFilter(chat => chat.kind === 'group');
  assert.deepEqual(adapter.getUnreadChats(), [
    { key: 'private:42', kind: 'private', messages: 8, muted: true },
    { key: 'other:103', kind: 'other', messages: 0, muted: false },
    { key: 'group:98', kind: 'group', messages: 2, muted: false }
  ]);
  fixture.map['102'].unreadCnt = '0';
  assert.deepEqual(adapter.getUnreadChats().map(chat => chat.key), ['other:103', 'group:98']);
});

test('each category keeps only matching pinned chats ahead of its regular chats', () => {
  const fixture = makeList();
  fixture.map['105'] = { contactId: '105', chatType: 1, peerUid: '77', topFlag: 1 };
  fixture.setSource(['101', '105', '102', '103', '104']);
  const adapter = createRecentList(fixture.recent, () => {});
  const rows = () => fixture.parent.subTree.children[0].props['data-source'];
  adapter.setFilter(chat => chat.kind === 'private');
  assert.deepEqual(rows(), ['105', '102']);
  assert.deepEqual(rows().filter(id => fixture.map[id].topFlag), ['105']);
  adapter.setFilter(chat => chat.kind === 'group');
  assert.deepEqual(rows(), ['101', '104']);
  assert.deepEqual(rows().filter(id => fixture.map[id].topFlag), ['101']);
});

test('the separate native pinned section follows the category and is restored on disposal', () => {
  const fixture = makeList();
  fixture.map['105'] = { contactId: '105', chatType: 1, peerUid: '77', topFlag: 1 };
  fixture.setSource(['102', '103', '104']);
  const pins = fixture.setNativePins(['101', '105']);
  const adapter = createRecentList(fixture.recent, () => {});
  const hidden = node => node.hasAttribute('data-slcc-pin-hidden');
  adapter.setFilter(chat => chat.kind === 'private');
  assert.deepEqual(pins.rows.map(hidden), [true, false]);
  assert.equal(hidden(pins.list), false);
  adapter.setFilter(chat => chat.kind === 'group');
  assert.deepEqual(pins.rows.map(hidden), [false, true]);
  adapter.setFilter(chat => chat.key === 'private:77' || chat.key === 'group:98');
  assert.deepEqual(pins.rows.map(hidden), [true, false]);
  assert.deepEqual(fixture.parent.subTree.children[0].props['data-source'], ['104']);
  adapter.setFilter(chat => chat.key === 'group:98');
  assert.equal(hidden(pins.list), true);
  assert.equal(hidden(pins.collapseBar), true);
  adapter.dispose();
  assert.equal([pins.list, pins.collapseBar, ...pins.rows].some(hidden), false);
});

test('native pins outside the virtual list participate in member selection and badge counts', () => {
  const fixture = makeList();
  fixture.setSource(['102', '103', '104']);
  fixture.setNativePins(['101']);
  Object.assign(fixture.map['101'], { unreadCnt: '6', shieldFlag: '4', isMsgDisturb: false });
  const adapter = createRecentList(fixture.recent, () => {});
  assert.equal(adapter.getChats()[0].key, 'group:42');
  assert.deepEqual(adapter.getUnreadChats(), [{ key: 'group:42', kind: 'group', messages: 6, muted: true }]);
});

test('a category with only a selected native pin is not empty', () => {
  const fixture = makeList();
  fixture.setSource(['102', '103', '104']);
  const pins = fixture.setNativePins(['101']);
  const states = [];
  const adapter = createRecentList(fixture.recent, state => states.push(state));
  adapter.setFilter(chat => chat.key === 'group:42');
  assert.deepEqual(fixture.parent.subTree.children[0].props['data-source'], []);
  assert.equal(pins.list.hasAttribute('data-slcc-pin-hidden'), false);
  assert.deepEqual(states.at(-1), { available: true, visible: 1 });
});

test('only unread intersects the current group, native pins and the active mute preference', () => {
  const fixture = makeList();
  fixture.setSource(['102', '103', '104']);
  Object.assign(fixture.map['101'], { unreadCnt: '3', shieldFlag: '4' });
  Object.assign(fixture.map['102'], { unreadCnt: 4, isMsgDisturb: true });
  Object.assign(fixture.map['103'], { unreadChatCnt: 2 });
  const pins = fixture.setNativePins(['101']);
  const states = [];
  const adapter = createRecentList(fixture.recent, state => states.push(state));
  const rows = () => fixture.parent.subTree.children[0].props['data-source'];
  const hidden = node => node.hasAttribute('data-slcc-pin-hidden');
  adapter.setFilter(null, { includeMuted: false });
  assert.deepEqual(rows(), ['103']);
  assert.equal(hidden(pins.list), true);
  assert.equal(hidden(pins.collapseBar), true);
  assert.deepEqual(states.at(-1), { available: true, visible: 1 });

  adapter.setFilter(null, { includeMuted: true });
  assert.deepEqual(rows(), ['102', '103']);
  assert.equal(hidden(pins.list), false);
  assert.deepEqual(states.at(-1), { available: true, visible: 3 });
  const custom = chat => ['group:42', 'group:98'].includes(chat.key);
  adapter.setFilter(custom, { includeMuted: true });
  assert.deepEqual(rows(), []);
  assert.equal(hidden(pins.rows[0]), false);
  assert.deepEqual(states.at(-1), { available: true, visible: 1 });
  adapter.setFilter(custom, { includeMuted: false });
  assert.deepEqual(states.at(-1), { available: true, visible: 0 });
  assert.equal(hidden(pins.list), true);
  adapter.setFilter(custom);
  assert.deepEqual(rows(), ['104']);
  assert.equal(hidden(pins.list), false);
  adapter.setFilter(null);
  assert.equal(rows(), fixture.source());
});

test('read receipts and new messages update filtered rows and pins without switching categories', () => {
  const fixture = makeList();
  fixture.setSource(['102', '103', '104']);
  const pins = fixture.setNativePins(['101']);
  fixture.map['101'].unreadCnt = 1;
  fixture.map['104'].unreadCnt = 5;
  const states = [];
  const adapter = createRecentList(fixture.recent, result => states.push(result));
  adapter.setFilter(chat => chat.kind === 'group', { includeMuted: true });
  const rows = () => fixture.parent.subTree.children[0].props['data-source'];
  assert.deepEqual(rows(), ['104']);
  assert.equal(states.at(-1).visible, 2);
  const before = states.length;
  fixture.map['104'].unreadCnt = 6;
  adapter.getUnreadChats();
  assert.equal(states.length, before, 'a new count on a matching chat must not reset the list');
  fixture.map['101'].unreadCnt = 0;
  fixture.map['104'].unreadCnt = 0;
  adapter.getUnreadChats();
  assert.deepEqual(rows(), []);
  assert.equal(pins.collapseBar.hasAttribute('data-slcc-pin-hidden'), true);
  assert.equal(states.at(-1).visible, 0);
  fixture.map['104'].unreadCnt = '1';
  adapter.getUnreadChats();
  assert.deepEqual(rows(), ['104']);
  assert.equal(states.at(-1).visible, 1);
  adapter.dispose();
  assert.equal(rows(), fixture.source());
});

test('unread view of all chats restores the original render on disposal and lost data', () => {
  const fixture = makeList();
  const original = fixture.parent.render;
  const adapter = createRecentList(fixture.recent, () => {});
  adapter.setFilter(null, { includeMuted: false });
  assert.deepEqual(fixture.viewport.props.dataSource, []);
  adapter.dispose();
  assert.equal(fixture.parent.render, original);
  assert.equal(fixture.viewport.props.dataSource, fixture.source());
  const next = createRecentList(fixture.recent, () => {});
  next.setFilter(null, { includeMuted: true });
  delete fixture.map['102'];
  fixture.setSource(fixture.source());
  assert.equal(fixture.viewport.props.dataSource, fixture.source());
  next.dispose();
});

test('reactive QQ unread changes can be observed and unsubscribed, with fallback for older clients', () => {
  const fixture = makeList();
  const adapter = createRecentList(fixture.recent, () => {});
  assert.equal(adapter.watchUnread(() => {}), null);
  fixture.map.__v_isReactive = true;
  fixture.cache.rCList = [...fixture.source()];
  fixture.cache.rCList.__v_isReactive = true;
  let stopped = false;
  let read;
  let changed;
  fixture.viewport.proxy = { $watch(getter, handler) {
    read = getter;
    changed = handler;
    return () => { stopped = true; };
  } };
  let updates = 0;
  const stop = adapter.watchUnread(() => { updates++; });
  const initial = read();
  fixture.map['101'].unreadCnt = 3;
  const withUnread = read();
  assert.notDeepEqual(withUnread, initial);
  changed(withUnread, initial);
  assert.equal(updates, 1);
  stop();
  assert.ok(stopped);
  adapter.dispose();
});
