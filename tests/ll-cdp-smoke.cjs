'use strict';

// Run explicitly with a local SnowLora ll-cdp bridge and an open QQ main window.
// The fixture uses synthetic conversations and a private in-memory preference store.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function runFixture(makeModel, makeList, makeStrip, mount, css, reactive) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;left:0;top:0;width:580px;height:680px;opacity:0;pointer-events:none;border:0';
  frame.setAttribute('aria-hidden', 'true');
  const previousFocus = document.activeElement;
  document.body.append(frame);
  const w = frame.contentWindow;
  const d = frame.contentDocument;
  const owner = Symbol.for('snowlora.qq-chat-categories.renderer');
  const checks = [];
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function expect(name, check) {
    for (let attempt = 0; attempt < 45; attempt++) {
      if (check()) { checks.push(name); return; }
      await wait(32);
    }
    throw new Error(name);
  }
  try {
    w.location.hash = '/main';
    d.body.innerHTML = '<div class="container-sidebar"><div class="sidebar__nav"><button class="nav-item" aria-label="消息"></button></div></div>' +
      '<div class="recent-contact"><div class="contact-top-bar"><input class="main-search"></div>' +
      '<div class="q-scroll-view scroll-view--memory"><div class="rc-pin-list"></div>' +
      '<div class="pin-collapse-bar">置顶</div><div class="viewport-list"></div></div></div>';
    const style = d.createElement('style');
    style.textContent = 'body{margin:0;font:13px system-ui}.recent-contact{display:flex;width:304px;flex-direction:column}.contact-top-bar{display:flex;padding:8px}.main-search{flex:1;min-width:0}.q-scroll-view{height:360px;overflow:auto}.recent-contact-item{height:52px}';
    d.head.append(style);
    const theme = getComputedStyle(document.querySelector('.recent-contact') || document.body);
    for (const token of ['--ll-brand', '--ll-on-brand', '--ll-on-glass', '--ll-on-glass-2', '--ll-acrylic',
      '--ll-primary-container', '--ll-on-primary-container', '--ll-surface-high', '--ll-shadow', '--ll-radius']) {
      d.body.style.setProperty(token, theme.getPropertyValue(token));
    }
    const recent = d.querySelector('.recent-contact');
    const pins = recent.querySelector('.rc-pin-list');
    const collapse = recent.querySelector('.pin-collapse-bar');
    const view = recent.querySelector('.viewport-list');
    const record = (contactId, chatType, unreadCnt, extra = {}) =>
      ({ contactId, chatType, unreadCnt, peerUid: contactId, peerName: '会话 ' + contactId, ...extra });
    const table = {
      p1: record('p1', 2, '4', { shieldFlag: '4' }), p2: record('p2', 1, '3'), p3: record('p3', 2, '0'),
      g1: record('g1', 2, '5'), g2: record('g2', 2, '0'), c1: record('c1', 1, '9', { isMsgDisturb: true }),
      sys: record('sys', 132, '0', { unreadChatCnt: 4 })
    };
    const cache = { rCData: table, pinnedCacheList: ['p1', 'p2', 'p3'] };
    const source = ['g1', 'g2', 'c1', 'sys'];
    function row(id, pinned) {
      const e = d.createElement('div');
      e.className = 'recent-contact-item' + (pinned ? ' recent-contact-item--top' : '');
      e.dataset.contactId = id;
      return e;
    }
    pins.append(...cache.pinnedCacheList.map(id => row(id, true)));
    const bindings = new Map([['recent', [{ cache }]]]);
    const producer = { isUnmounted: false, proxy: { $forceUpdate: update } };
    const type = {};
    const child = { parent: producer, isUnmounted: false, subTree: { el: view },
      setupState: { qq_container__vue: { container: { _bindingDictionary: { _map: bindings } } } } };
    let watcher;
    if (reactive) {
      table.__v_isReactive = true;
      table.later = record('later', 2, 2);
      cache.rCList = [...cache.pinnedCacheList, ...source, 'later'];
      cache.rCList.__v_isReactive = true;
      child.proxy = { $watch(getter, callback) {
        getter();
        watcher = callback;
        return () => { watcher = null; };
      } };
    }
    producer.render = () => {
      const vnode = { __v_isVNode: true, type, key: null, el: view, component: child, props: { 'data-source': source } };
      return { __v_isVNode: true, type: 'div', children: [vnode], dynamicChildren: [vnode] };
    };
    const nativeRender = producer.render;
    recent._vnode = { __v_isVNode: true, type: {}, component: producer };
    function update() {
      producer.subTree = producer.render();
      child.vnode = producer.subTree.children[0];
      child.props = { dataSource: child.vnode.props['data-source'] };
      view.replaceChildren(...child.props.dataSource.map(id => row(id, false)));
    }
    update();
    const stored = new Map();
    let nextId = 0;
    const model = makeModel({ getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) },
      () => 'demo-' + (++nextId));
    model.savePlacement('search');
    model.create('fixture', '工作群', ['group:p1', 'private:c1', 'group:g2']);
    model.create('fixture', '测试组', ['private:p2', 'group:g1']);
    for (let i = 0; i < 9; i++) model.create('fixture', '其他分组 ' + i, []);
    const savedGroups = JSON.stringify(model.load('fixture'));
    w.LiuliQQ = { selfUid: () => 'fixture' };
    mount(w, d, model, makeList, makeStrip, css);
    const rail = () => d.querySelector('.sl-chat-categories-strip');
    const tab = id => rail()?.querySelector('[data-category="' + id + '"]');
    const active = () => rail()?.querySelector('[aria-pressed=true]')?.dataset.category;
    const menu = () => d.querySelector('.sl-chat-categories-panel');
    const more = () => rail().querySelector('.slcc-strip-more').click();
    const action = text => [...menu().querySelectorAll('button')].find(button => button.textContent === text);
    const choice = id => menu().querySelector('[data-category="' + id + '"]');
    const filter = () => menu().querySelector('.slcc-unread-toggle');
    const exit = () => rail()?.querySelector('.slcc-unread-clear');
    const rows = () => child.props.dataSource.join(',');
    const hidden = node => w.getComputedStyle(node).display === 'none';
    const pinned = () => [...pins.children].filter(item => !hidden(item)).map(item => item.dataset.contactId).join(',');
    const badge = id => tab(id).querySelector('.slcc-strip-badge');
    const search = () => menu().querySelector('.slcc-group-search');
    const key = (node, value) => node.dispatchEvent(new w.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: value }));
    const input = value => {
      search().value = value;
      search().dispatchEvent(new w.Event('input', { bubbles: true }));
    };
    await expect('分类栏已挂载并显示原有角标', () => tab('group') && !tab('group').disabled && badge('all').textContent === '5');
    const scroller = rail().querySelector('.slcc-strip-viewport');
    const wheel = (deltaY, extra = {}) => scroller.dispatchEvent(new w.WheelEvent('wheel', {
      bubbles: true, cancelable: true, deltaY, ...extra
    }));
    const height = rail().offsetHeight;
    more();
    if (reactive) {
      await expect('响应式监听已启用', () => Boolean(watcher));
      source.push('later');
      update();
      await expect('原生列表新增已缓存的未读会话时同步角标', () =>
        badge('all').textContent === '6' && choice('group')?.querySelector('.slcc-menu-badge')?.textContent === '3');
      source.pop();
      update();
      await expect('原生列表缩减后同步角标', () => badge('all').textContent === '5');
      cache.pinnedCacheList.push('later');
      pins.append(row('later', true));
      await expect('独立置顶列表变化后同步角标', () => badge('all').textContent === '6');
      cache.pinnedCacheList.pop();
      pins.lastElementChild.remove();
      await expect('置顶移除后恢复原角标', () => badge('all').textContent === '5');
    }
    view.remove();
    await expect('列表重建时清除旧角标并暂停菜单筛选', () =>
      badge('all').hidden && tab('group').disabled && choice('group')?.disabled && filter()?.disabled);
    collapse.after(view);
    await expect('重建完成后恢复列表角标及菜单', () =>
      !tab('group').disabled && !choice('group')?.disabled && !filter()?.disabled && badge('all').textContent === '5');
    if (search()) search().focus();
    await expect('更多菜单可切换全部分类并有未读开关', () => filter() && choice('demo-2') && choice('all'));
    await expect('同一份角标数据用于菜单和栏', () => choice('demo-1').querySelector('.slcc-menu-badge')?.textContent === '2');
    await expect('菜单不超出窗口', () => menu().getBoundingClientRect().bottom <= w.innerHeight && menu().getBoundingClientRect().left >= 0);
    await expect('三个设置入口在同一行', () => {
      const links = [...menu().querySelectorAll('.slcc-management')];
      return links.length === 3 && links.every(link => link.offsetTop === links[0].offsetTop && link.scrollWidth <= link.clientWidth);
    });
    filter().click();
    await expect('未读筛选覆盖普通和置顶及系统汇总', () => rows() === 'g1,c1,sys' && pinned() === 'p1,p2' && !hidden(exit()));
    await expect('单行高度稳定', () => rail().offsetHeight === height && !rail().querySelector('.slcc-strip-more').hidden);
    if (menu().hidden) more();
    input('其他分组 8');
    await expect('搜索只保留匹配的分类', () => [...menu().querySelectorAll('[data-category]')].filter(item => !hidden(item)).length === 1);
    key(search(), 'Escape');
    await expect('第一次 Esc 清空搜索', () => !menu().hidden && search().value === '');
    input('  工作  ');
    key(search(), 'Enter');
    await expect('回车切组并保留未读条件', () => menu().hidden && active() === 'demo-1' && rows() === 'c1' && pinned() === 'p1');
    more();
    action('未读角标').click();
    menu().querySelector('.slcc-check-setting input').click();
    await expect('过滤免打扰后同步隐藏空置顶区', () => !rows() && hidden(pins) && hidden(collapse) && badge('demo-1').hidden);
    await expect('显示未读空状态', () => {
      const empty = d.querySelector('.sl-chat-categories-empty');
      return !hidden(empty) && empty.textContent.includes('未读');
    });
    action('未读消息数').click();
    await expect('切换角标模式立即应用独立偏好', () => pinned() === 'p1' && rows() === 'c1' && badge('demo-1').textContent === '13');
    action('返回').click();
    choice('demo-2').click();
    await expect('快捷切到包含普通会话和置顶的自定义组', () => active() === 'demo-2' && rows() === 'g1' && pinned() === 'p2');
    table.g1.unreadCnt = 0;
    table.p2.unreadCnt = 0;
    watcher?.();
    await expect('读完后自动清空并隐藏置顶', () => rows() === '' && hidden(pins) && hidden(collapse));
    table.g1.unreadCnt = 2;
    watcher?.();
    await expect('新未读自动出现', () => rows() === 'g1' && badge('demo-2').textContent === '2');
    exit().click();
    await expect('退出未读后回到所在组', () => active() === 'demo-2' && hidden(exit()) && rows() === 'g1' && pinned() === 'p2');
    more();
    choice('demo-11').click();
    await expect('菜单切换自动露出最右标签', () => {
      const item = tab('demo-11').getBoundingClientRect(), bounds = scroller.getBoundingClientRect();
      return item.left >= bounds.left - 1 && item.right <= bounds.right + 1;
    });
    tab('all').click();
    await expect('全部恢复原生列表', () => child.props.dataSource === source && pinned() === 'p1,p2,p3' && scroller.scrollLeft < 1);
    const initial = scroller.scrollLeft;
    const passZoom = wheel(90, { ctrlKey: true });
    await expect('滚轮缩放不被拦截', () => passZoom && scroller.scrollLeft === initial);
    const consumed = !wheel(90);
    await expect('垂直滚轮横移且不切换分类', () => consumed && scroller.scrollLeft > 20 && active() === 'all');
    await expect('中间位置两边均有滚动提示', () => scroller.hasAttribute('data-before') && scroller.hasAttribute('data-after'));
    wheel(-2000);
    await expect('滚到左端后交还滚轮', () => scroller.scrollLeft === 0 && wheel(-50));
    await expect('回到起点后消除左侧渐隐', () => !scroller.hasAttribute('data-before') && scroller.hasAttribute('data-after'));
    const mouse = (dest, type, x, buttons) => dest.dispatchEvent(new w.PointerEvent(type, {
      bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 2, clientX: x, button: 0, buttons
    }));
    const target = tab('private');
    mouse(target, 'pointerdown', 240, 1);
    mouse(w, 'pointermove', 95, 1);
    mouse(w, 'pointerup', 95, 0);
    target.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    await expect('拖动不误切组', () => active() === 'all' && scroller.scrollLeft > 90);
    more();
    input('没有这种分类');
    key(search(), 'Enter');
    await expect('无结果时回车不会误切组', () => !menu().hidden && !hidden(menu().querySelector('.slcc-switcher p')) && active() === 'all');
    input('其他分组');
    key(search(), 'ArrowUp');
    await expect('向上键定位到最后一项匹配结果', () => d.activeElement === choice('demo-11'));
    key(d.activeElement, 'Escape');
    await expect('按 Esc 后焦点回到清空的搜索框', () => d.activeElement === search() && !search().value);
    key(search(), 'Escape');
    await expect('再次 Esc 关闭菜单', () => menu().hidden);
    more();
    action('分类位置').click();
    action('左侧导航栏').click();
    const sidebar = () => d.querySelector('.sl-chat-categories-trigger');
    await expect('切到侧边栏', () => sidebar() && !rail());
    sidebar().click();
    filter().click();
    if (menu().hidden) sidebar().click();
    choice('private').click();
    await expect('侧边栏同样支持未读筛选', () => rows() === 'c1' && hidden(pins) && sidebar().title.includes('未读'));
    table.c1.unreadCnt = 0;
    watcher?.();
    await expect('侧边栏没有分类条时依然刷新', () => rows() === '');
    w.LiuliQQ.selfUid = () => 'fixture-two';
    w.dispatchEvent(new w.Event('focus'));
    await expect('切换账号后恢复未筛选列表', () => child.props.dataSource === source && !sidebar().title.includes('未读'));
    await expect('原有自定义分组完整保留', () => savedGroups === JSON.stringify(model.load('fixture')));
    w[owner].dispose();
    await expect('卸载后恢复原始渲染及置顶', () => !watcher && producer.render === nativeRender && !sidebar() && !menu() && !d.querySelector('[data-slcc-pin-hidden]'));
    return { checks };
  } catch (error) {
    return { checks, error: String(error.message).slice(0, 180) };
  } finally {
    w[owner]?.dispose();
    frame.remove();
    if (previousFocus?.isConnected && document.activeElement === document.body) previousFocus.focus({ preventScroll: true });
  }
}

async function main() {
  const port = Number(process.env.LL_CDP_PORT) || 9333;
  const base = 'http://127.0.0.1:' + port;
  const targets = await (await fetch(base + '/targets', { signal: AbortSignal.timeout(4000) })).json();
  const target = targets.targets.find(item => item.url.startsWith('app:') && item.url.includes('#/main'));
  assert.ok(target, '请在 QQ 主窗口登录并启用本地 ll-cdp');
  const root = path.resolve(__dirname, '../qq-chat-categories');
  const sources = ['categories.cjs', 'recent-list.cjs', 'category-strip.cjs', 'renderer.cjs']
    .map(file => '(' + require(path.join(root, file)).toString() + ')');
  sources.push(JSON.stringify(fs.readFileSync(path.join(root, 'styles.css'), 'utf8')));
  for (const reactive of [true, false]) {
    const response = await fetch(base + '/eval', {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(22000),
      body: JSON.stringify({ target: target.id, code: '(' + runFixture.toString() + ')(' + [...sources, reactive].join(',') + ')', timeout: 18000 })
    });
    const result = await response.json();
    assert.equal(result.ok, true, result.error);
    const mode = reactive ? '响应式监听' : '兼容模式';
    console.log(mode + '通过 ' + result.value.checks.length + ' 项 ll-cdp 界面检查');
    if (result.value.error) {
      console.error(mode + '失败项：' + result.value.error);
      process.exitCode = 1;
    }
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
