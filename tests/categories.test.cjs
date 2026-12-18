'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const createCategories = require('../qq-chat-categories/categories.cjs');

function testStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
}

const chats = [
  { key: 'group:42', kind: 'group', name: '同名会话' },
  { key: 'private:42', kind: 'private', name: '同名会话' },
  { key: '', kind: 'other', name: '系统通知' },
  { key: 'group:98', kind: 'group', name: '稍早的群' }
];

test('presets retain native order and keep system entries in all chats', () => {
  const model = createCategories(testStorage());
  assert.deepEqual(chats.filter(model.predicate('all', [])), chats);
  assert.deepEqual(chats.filter(model.predicate('private', [])).map(chat => chat.key), ['private:42']);
  assert.deepEqual(chats.filter(model.predicate('group', [])).map(chat => chat.key), ['group:42', 'group:98']);
});

test('custom groups share members and never confuse same-name chats', () => {
  const ids = ['first-id', 'second-id'];
  const model = createCategories(testStorage(), () => ids.shift());
  model.create('account-one', '工作', ['private:42', 'group:98', 'private:42']);
  const groups = model.create('account-one', '常用', ['private:42']);
  assert.deepEqual(groups[0].members, ['private:42', 'group:98']);
  assert.deepEqual(chats.filter(model.predicate('first-id', groups)).map(chat => chat.key), ['private:42', 'group:98']);
  assert.deepEqual(chats.filter(model.predicate('second-id', groups)).map(chat => chat.key), ['private:42']);
});

test('a new renderer reads saved groups only for the current QQ account', () => {
  const storage = testStorage();
  const first = createCategories(storage, () => 'first-id');
  first.create('account-one', ' 工作 ', ['group:42']);
  const reopened = createCategories(storage);
  assert.deepEqual(reopened.load('account-one'), [{ id: 'first-id', name: '工作', members: ['group:42'] }]);
  assert.deepEqual(reopened.load('account-two'), []);
  assert.throws(() => reopened.create('', '无账号', []), /账号/);
});

test('renaming preserves identity and deleting one group leaves other memberships', () => {
  const ids = ['first-id', 'second-id'];
  const model = createCategories(testStorage(), () => ids.shift());
  model.create('account-one', '工作', ['group:42']);
  model.create('account-one', '常用', ['group:42']);
  const renamed = model.edit('account-one', 'first-id', '同事', ['group:42', 'private:42']);
  assert.deepEqual(renamed[0], { id: 'first-id', name: '同事', members: ['group:42', 'private:42'] });
  assert.deepEqual(model.remove('account-one', 'first-id'), [{ id: 'second-id', name: '常用', members: ['group:42'] }]);
});

test('a missing group selection recovers the full list', () => {
  assert.deepEqual(chats.filter(createCategories(testStorage()).predicate('deleted-group', [])), chats);
});

test('invalid names and duplicate names leave saved groups intact', () => {
  const model = createCategories(testStorage(), () => 'first-id');
  assert.throws(() => model.create('account-one', '  ', []), /名称/);
  model.create('account-one', 'Team', []);
  assert.throws(() => model.create('account-one', 'team', []), /同名/);
  assert.deepEqual(model.load('account-one'), [{ id: 'first-id', name: 'Team', members: [] }]);
});

test('saved members outside the recent list remain available to remove in the editor', () => {
  const model = createCategories(testStorage());
  const recent = [chats[0]];
  const options = model.memberOptions(recent, new Set(['group:42', 'private:4312']));
  assert.deepEqual(options.map(chat => chat.key), ['group:42', 'private:4312']);
  assert.equal(options[0].name, '同名会话');
  assert.equal(options[1].kind, 'private');
  assert.match(options[1].name, /最近列表外.*4312/);
});

test('the placement setting defaults to the sidebar and survives reopening with existing groups', () => {
  const storage = testStorage();
  let model = createCategories(storage, () => 'local-group');
  assert.equal(model.loadPlacement(), 'sidebar');
  model.create('account-one', '工作', ['private:42']);
  model.savePlacement('search');
  model = createCategories(storage);
  assert.equal(model.loadPlacement(), 'search');
  assert.deepEqual(model.load('account-one'), [{ id: 'local-group', name: '工作', members: ['private:42'] }]);
  model.savePlacement('sidebar');
  assert.equal(createCategories(storage).loadPlacement(), 'sidebar');
});

test('unread badges count distinct conversations across built-in and overlapping custom groups', () => {
  const model = createCategories(testStorage());
  const groups = [
    { id: 'work', members: ['private:42', 'group:98'] },
    { id: 'usual', members: ['group:98'] },
    { id: 'empty', members: [] }
  ];
  const counts = model.unreadCounts([
    { key: 'private:42', kind: 'private' },
    { key: 'group:98', kind: 'group' },
    { key: 'group:98', kind: 'group' },
    { key: 'other:notice', kind: 'other' }
  ], groups);
  assert.deepEqual(Object.fromEntries(counts), { all: 3, private: 1, group: 1, work: 2, usual: 1, empty: 0 });
});

test('the badge mode and both mute preferences persist independently', () => {
  const storage = testStorage();
  let model = createCategories(storage);
  assert.deepEqual(model.loadBadgeSettings(), { mode: 'chats', includeMuted: { chats: true, messages: true } });
  model.saveBadgeSettings({ mode: 'messages', includeMuted: { chats: true, messages: false } });
  model = createCategories(storage);
  assert.deepEqual(model.loadBadgeSettings(), { mode: 'messages', includeMuted: { chats: true, messages: false } });
  model.saveBadgeSettings({ ...model.loadBadgeSettings(), mode: 'chats' });
  assert.deepEqual(model.loadBadgeSettings(), { mode: 'chats', includeMuted: { chats: true, messages: false } });
});

test('unread message totals sum available message counts without using summary chat counts', () => {
  const model = createCategories(testStorage());
  const chats = [
    { key: 'private:1', kind: 'private', messages: 4, muted: true },
    { key: 'group:2', kind: 'group', messages: 8, muted: false },
    { key: 'group:2', kind: 'group', messages: 8, muted: false },
    { key: 'other:notice', kind: 'other', messages: 0, muted: false }
  ];
  const groups = [{ id: 'work', members: ['private:1', 'group:2'] }];
  const includeMuted = { chats: true, messages: false };
  assert.deepEqual(Object.fromEntries(model.unreadCounts(chats, groups, { mode: 'chats', includeMuted })),
    { all: 3, private: 1, group: 1, work: 2 });
  assert.deepEqual(Object.fromEntries(model.unreadCounts(chats, groups, { mode: 'messages', includeMuted })),
    { all: 8, private: 0, group: 8, work: 8 });
  assert.deepEqual(Object.fromEntries(model.unreadCounts(chats, groups, { mode: 'messages', includeMuted: { chats: false, messages: true } })),
    { all: 12, private: 4, group: 8, work: 12 });
});
