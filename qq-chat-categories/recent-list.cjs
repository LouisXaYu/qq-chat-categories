'use strict';

module.exports = function createRecentList(recent, onChange) {
  const privateTypes = new Set([1, 99, 100, 101, 102]);
  const pinRows = '.recent-contact-item--top[data-contact-id]';
  const pinAttribute = 'data-slcc-pin-hidden';
  const viewportElements = new Set(recent.querySelectorAll('.viewport-list'));
  const roots = [];
  for (let element = recent; element; element = element.parentElement) {
    if (element._vnode) roots.push(element._vnode);
  }

  function findNodes(roots, accept, visitComponents = false) {
    const matches = [];
    const stack = [...roots];
    const visited = new Set();
    while (stack.length) {
      const node = stack.pop();
      if (!node?.__v_isVNode || visited.has(node)) continue;
      visited.add(node);
      if (accept(node)) matches.push(node);
      if (Array.isArray(node.children)) stack.push(...node.children);
      if (Array.isArray(node.dynamicChildren)) stack.push(...node.dynamicChildren);
      if (node.suspense?.activeBranch) stack.push(node.suspense.activeBranch);
      if (visitComponents && node.component?.subTree) stack.push(node.component.subTree);
    }
    return matches;
  }

  function recordAt(table, id) {
    if (table instanceof Map) return table.get(id);
    return table && Object.hasOwn(table, id) ? table[id] : null;
  }

  function tableOf(store) {
    return store?.rCData ?? store?.__rCData__;
  }

  function findRecentStore(instance, ids) {
    const bindingGroups = instance.setupState?.qq_container__vue?.container?._bindingDictionary?._map;
    if (!bindingGroups || typeof bindingGroups.values !== 'function') return null;
    const checked = new Set();
    let matchingStore;
    for (const bindings of bindingGroups.values()) {
      for (const binding of bindings) {
        // Use the already existing in-memory records. A binding may be shared by several components.
        const store = binding.cache;
        const table = Object.hasOwn(store ?? {}, '__rCData__') || Object.hasOwn(store ?? {}, 'rCData') ? tableOf(store) : null;
        if (!table || checked.has(table)) continue;
        checked.add(table);
        const required = ids.length ? ids : store.pinnedCacheList;
        if (!Array.isArray(required) || !required.length || !required.every(id => recordAt(table, id))) continue;
        if (matchingStore) return null;
        matchingStore = store;
      }
    }
    return matchingStore;
  }

  function describe(record) {
    const type = record?.chatType;
    const kind = type === 2 ? 'group' : privateTypes.has(type) ? 'private' : 'other';
    const peer = type === 1 || type === 2 ? record?.peerUid || record?.peerUin : record?.contactId;
    const identity = peer || record?.contactId;
    if (kind === 'other' || !identity) return null;
    return { key: kind + ':' + identity, kind, name: String(record.remark || record.peerName || identity) };
  }

  const viewports = findNodes(roots, node => viewportElements.has(node.el) && node.component &&
    !node.component.isUnmounted && Array.isArray(node.props?.['data-source']) &&
    node.component.props?.dataSource === node.props['data-source'], true);
  if (viewports.length !== 1) return null;
  const listNode = viewports[0];
  const viewport = listNode.el;
  const pinHost = viewport.closest?.('.q-scroll-view') || recent;
  let nativeProps = listNode.props;
  let source = nativeProps['data-source'];
  const store = findRecentStore(listNode.component, source);
  if (!store) return null;

  let producer = listNode.component.parent;
  while (producer && !findNodes([producer.subTree], node => node === listNode).length) producer = producer.parent;
  if (!producer || typeof producer.render !== 'function' || typeof producer.proxy?.$forceUpdate !== 'function') return null;

  function replaceList(root, target, nextRows) {
    const replacements = new Map();
    function replace(nodes) {
      if (!Array.isArray(nodes)) return nodes;
      const result = nodes.map(change);
      return result.some((node, index) => node !== nodes[index]) ? result : nodes;
    }
    function change(node) {
      if (!node?.__v_isVNode) return node;
      if (replacements.has(node)) return replacements.get(node);
      let next = node;
      if (node === target) {
        // The optimized block must patch the changed prop as well as its slot children.
        const fullProps = 16;
        next = { ...node, props: { ...node.props,
          'data-source': nextRows, 'estimated-count': nextRows.length, 'estimated-top-count': 0 },
          patchFlag: Math.max(0, node.patchFlag || 0) | fullProps };
      } else {
        const children = replace(node.children);
        const dynamicChildren = replace(node.dynamicChildren);
        if (children !== node.children || dynamicChildren !== node.dynamicChildren) {
          next = { ...node, children, dynamicChildren };
        }
      }
      replacements.set(node, next);
      return next;
    }
    return change(root);
  }

  let filter = null;
  let unreadOptions = null;
  let visibleIds = new Set();
  let disposed = false;
  let hiddenPins = new Set();
  const originalRender = producer.render;

  function pinnedIds() {
    const cached = store.pinnedCacheList;
    if (Array.isArray(cached)) return cached;
    return Array.from(pinHost.querySelectorAll('.rc-pin-list ' + pinRows), row => row.dataset.contactId);
  }

  function loadedIds() {
    return new Set([...pinnedIds(), ...source]);
  }

  function unreadInfo(record) {
    if (!record) return null;
    const count = Number(record.unreadCnt);
    const messages = Number.isSafeInteger(count) && count > 0 ? count : 0;
    if (!messages && !(Number(record.unreadChatCnt) > 0)) return null;
    // QQ uses shield flag 4 for group conversations with grey, muted badges.
    const muted = record.isMsgDisturb === true || Number(record.shieldFlag) === 4;
    return { messages, muted };
  }

  function matches(record) {
    if (!record) return false;
    if (unreadOptions) {
      const unread = unreadInfo(record);
      if (!unread || (unread.muted && !unreadOptions.includeMuted)) return false;
    }
    if (!filter) return true;
    const chat = describe(record);
    return chat && filter(chat);
  }

  function watchUnread(onUnread) {
    const proxy = listNode.component.proxy;
    if (!proxy?.$watch || !tableOf(store)?.__v_isReactive || !Array.isArray(store.rCList) ||
        !store.rCList.__v_isReactive) return null;
    try {
      // The native reactive list includes both the pinned and virtual sections.
      // Watching the projected viewport would miss messages in hidden categories.
      return proxy.$watch(() => {
        const table = tableOf(store);
        return (store.rCList || []).map(id => {
          const item = recordAt(table, id);
          return [id, item?.unreadCnt, item?.unreadChatCnt, item?.isMsgDisturb, item?.shieldFlag];
        });
      }, onUnread, { flush: 'post' });
    } catch {
      return null;
    }
  }

  function clearPinned() {
    for (const node of hiddenPins) node.removeAttribute(pinAttribute);
    hiddenPins.clear();
  }

  function matchingPinnedIds(table) {
    const matching = new Set();
    for (const id of pinnedIds()) {
      if (matches(recordAt(table, id))) matching.add(String(id));
    }
    return matching;
  }

  function syncPinned() {
    if ((!filter && !unreadOptions) || disposed) return;
    const matching = matchingPinnedIds(tableOf(store));
    // QQ 9.9.38 renders the non-virtual pin section separately, above the virtual list.
    const next = new Set();
    for (const list of pinHost.querySelectorAll('.rc-pin-list')) {
      if (!matching.size) next.add(list);
      for (const row of list.querySelectorAll(pinRows)) {
        if (!matching.has(row.dataset.contactId)) next.add(row);
      }
    }
    if (!matching.size) {
      for (const bar of pinHost.querySelectorAll('.pin-collapse-bar')) next.add(bar);
    }
    for (const node of hiddenPins) if (!next.has(node)) node.removeAttribute(pinAttribute);
    for (const node of next) if (!node.hasAttribute(pinAttribute)) node.setAttribute(pinAttribute, '');
    hiddenPins = next;
  }

  function render(...args) {
    const tree = originalRender.apply(this, args);
    if (disposed) return tree;

    try {
      const candidates = findNodes([tree], node => node.type === listNode.type && node.key === listNode.key &&
        node.props?.name === listNode.props.name && Array.isArray(node.props?.['data-source']));
      if (candidates.length !== 1) throw new Error();
      const nativeList = candidates[0];
      nativeProps = nativeList.props;
      source = nativeProps['data-source'];
      const table = tableOf(store);
      if (source.some(id => !recordAt(table, id))) throw new Error();
      if (!filter && !unreadOptions) {
        onChange({ available: true, visible: source.length });
        return tree;
      }
      const rows = source.filter(id => matches(recordAt(table, id)));
      const nextTree = replaceList(tree, nativeList, rows);
      visibleIds = matchingPinnedIds(table);
      for (const id of rows) visibleIds.add(String(id));
      onChange({ available: true, visible: visibleIds.size });
      return nextTree;
    } catch {
      filter = null;
      unreadOptions = null;
      clearPinned();
      onChange({ available: false, visible: source.length });
      return tree;
    }
  }

  producer.render = render;

  return {
    viewport,
    syncPinned,
    watchUnread,
    hasUnloadedChats() {
      return nativeProps['estimated-count'] > source.length || nativeProps['estimated-top-count'] > 0;
    },
    getUnreadChats() {
      const table = tableOf(store);
      const chats = [];
      const matching = unreadOptions ? new Set() : null;
      for (const id of loadedIds()) {
        const record = recordAt(table, id);
        const unread = unreadInfo(record);
        if (!unread) continue;
        const chat = describe(record);
        chats.push({ key: chat?.key || 'other:' + id, kind: chat?.kind || 'other', ...unread });
        if (matching && matches(record)) matching.add(String(id));
      }
      // Some clients update counts in place without re-rendering the parent list.
      if (matching && !disposed && !producer.isUnmounted &&
          (matching.size !== visibleIds.size || [...matching].some(id => !visibleIds.has(id)))) {
        syncPinned();
        producer.proxy.$forceUpdate();
      }
      return chats;
    },
    getChats() {
      const table = tableOf(store);
      const seen = new Set();
      const chats = [];
      for (const id of loadedIds()) {
        const chat = describe(recordAt(table, id));
        if (chat && !seen.has(chat.key)) {
          seen.add(chat.key);
          chats.push(chat);
        }
      }
      return chats;
    },
    setFilter(next, unread = null) {
      filter = next;
      unreadOptions = unread;
      if (filter || unreadOptions) syncPinned();
      else clearPinned();
      if (!disposed && !producer.isUnmounted) producer.proxy.$forceUpdate();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearPinned();
      if (producer.render === render) producer.render = originalRender;
      if ((filter || unreadOptions) && !producer.isUnmounted) producer.proxy.$forceUpdate();
    }
  };
};
