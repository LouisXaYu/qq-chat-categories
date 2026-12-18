'use strict';

module.exports = function createCategories(storage, makeId = () => {
  return 'custom-' + crypto.getRandomValues(new Uint32Array(4)).join('-');
}) {
  const presets = [
    { id: 'all', name: '全部聊天' },
    { id: 'private', name: '私人聊天' },
    { id: 'group', name: '群组聊天' }
  ];
  const placementKey = 'snowlora.qq-chat-categories.placement';
  const badgeSettingsKey = 'snowlora.qq-chat-categories.badges';

  function normalizeBadgeSettings(settings) {
    return {
      mode: settings?.mode === 'messages' ? 'messages' : 'chats',
      includeMuted: {
        chats: settings?.includeMuted?.chats !== false,
        messages: settings?.includeMuted?.messages !== false
      }
    };
  }

  function loadBadgeSettings() {
    try {
      return normalizeBadgeSettings(JSON.parse(storage.getItem(badgeSettingsKey)));
    } catch {
      return normalizeBadgeSettings();
    }
  }

  function saveBadgeSettings(settings) {
    const next = normalizeBadgeSettings(settings);
    try {
      storage.setItem(badgeSettingsKey, JSON.stringify(next));
    } catch {
      throw new Error('无法保存未读角标设置。');
    }
    return next;
  }

  function loadPlacement() {
    try {
      return storage.getItem(placementKey) === 'search' ? 'search' : 'sidebar';
    } catch {
      return 'sidebar';
    }
  }

  function savePlacement(placement) {
    if (placement !== 'sidebar' && placement !== 'search') throw new Error('无法识别分类位置。');
    try {
      storage.setItem(placementKey, placement);
    } catch {
      throw new Error('无法保存分类位置。');
    }
  }

  function storageKey(account) {
    if (typeof account !== 'string' || !account) throw new Error('暂时无法识别当前 QQ 账号。');
    return 'snowlora.qq-chat-categories.v1:' + account;
  }

  function load(account) {
    const key = storageKey(account);
    try {
      const saved = storage.getItem(key);
      if (saved === null) return [];
      const data = JSON.parse(saved);
      if (data?.version !== 1 || !Array.isArray(data.groups)) throw new Error();
      const ids = new Set(presets.map(group => group.id));
      for (const group of data.groups) {
        if (typeof group?.id !== 'string' || !group.id || ids.has(group.id) ||
            typeof group.name !== 'string' || !Array.isArray(group.members) ||
            group.members.some(member => typeof member !== 'string' || !member)) throw new Error();
        ids.add(group.id);
      }
      return data.groups;
    } catch {
      throw new Error('无法读取本地分组。');
    }
  }

  function save(account, groups) {
    const key = storageKey(account);
    try {
      storage.setItem(key, JSON.stringify({ version: 1, groups }));
    } catch {
      throw new Error('无法保存本地分组。');
    }
    return groups;
  }

  function validateName(value, groups, editingId) {
    const name = value.trim().normalize();
    if (!name || name.length > 32) throw new Error('分组名称需要 1 至 32 个字符。');
    if (presets.concat(groups).some(group => group.id !== editingId && group.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('已有同名分组。');
    }
    return name;
  }

  function uniqueMembers(members) {
    return [...new Set(members)].filter(member => typeof member === 'string' && member);
  }

  function create(account, name, members) {
    const groups = load(account);
    const group = { id: makeId(), name: validateName(name, groups), members: uniqueMembers(members) };
    if (!group.id || presets.concat(groups).some(item => item.id === group.id)) {
      throw new Error('创建分组失败，请重试。');
    }
    return save(account, [...groups, group]);
  }

  function edit(account, id, name, members) {
    const groups = load(account);
    if (!groups.some(group => group.id === id)) throw new Error('这个分组已删除。');
    const updated = { id, name: validateName(name, groups, id), members: uniqueMembers(members) };
    return save(account, groups.map(group => group.id === id ? updated : group));
  }

  function remove(account, id) {
    return save(account, load(account).filter(group => group.id !== id));
  }

  function predicate(categoryId, groups) {
    if (categoryId === 'private' || categoryId === 'group') return chat => chat.kind === categoryId;
    const group = groups.find(item => item.id === categoryId);
    if (!group) return () => true;
    const members = new Set(group.members);
    return chat => members.has(chat.key);
  }

  function unreadCounts(chats, groups, settings = normalizeBadgeSettings()) {
    const { mode, includeMuted } = settings;
    const weights = new Map();
    const counts = new Map(presets.map(category => [category.id, 0]));
    let total = 0;
    for (const chat of chats) {
      if (weights.has(chat.key) || (chat.muted && !includeMuted[mode])) continue;
      const weight = mode === 'messages' ? chat.messages || 0 : 1;
      weights.set(chat.key, weight);
      total += weight;
      if (chat.kind === 'private' || chat.kind === 'group') counts.set(chat.kind, counts.get(chat.kind) + weight);
    }
    counts.set('all', total);
    for (const group of groups) {
      let count = 0;
      for (const key of new Set(group.members)) {
        count += weights.get(key) || 0;
      }
      counts.set(group.id, count);
    }
    return counts;
  }

  function memberOptions(recent, members) {
    const listed = new Set(recent.map(chat => chat.key));
    const missing = [];
    for (const key of members) {
      if (listed.has(key)) continue;
      missing.push({ key, kind: key.startsWith('group:') ? 'group' : 'private',
        name: '最近列表外 · ' + key.slice(key.indexOf(':') + 1) });
    }
    return recent.concat(missing);
  }

  return { presets, placementKey, loadPlacement, savePlacement, badgeSettingsKey, loadBadgeSettings, saveBadgeSettings,
    load, create, edit, remove, predicate, unreadCounts, memberOptions };
};
