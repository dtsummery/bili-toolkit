/**
 * 「B站小工具」统一 Shadow DOM 设置面板。
 * 全部用 createElement 构建并持有引用，刷新时原地更新值（不重建 DOM，不抢焦点）。
 */

const PANEL_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.entry {
  padding: 6px 11px; border-radius: 999px; cursor: pointer; user-select: none;
  background: rgba(0, 174, 236, .92); color: #fff;
  font: 12px/1.4 system-ui, 'Microsoft YaHei', 'PingFang SC', sans-serif;
  box-shadow: 0 4px 14px rgba(0, 0, 0, .2); opacity: .72;
  display: flex; align-items: center; gap: 6px; transition: opacity .2s;
}
.entry:hover { opacity: 1; }
.entry b { font-weight: 600; }
.entry span { font-size: 11px; opacity: .9; }
.box {
  --bg: #ffffff; --fg: #18191c; --sub: #61666d; --line: rgba(0,0,0,.12);
  --soft: rgba(0,0,0,.04); --hover: rgba(0,0,0,.07); --accent: #00aeec;
  width: 310px; font: 12px/1.55 system-ui, 'Microsoft YaHei', 'PingFang SC', sans-serif;
  color: var(--fg); background: var(--bg); border: 1px solid var(--line); border-radius: 10px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, .18); overflow: hidden; color-scheme: light;
}
.box.dark {
  --bg: #1e2026; --fg: #e7e9ee; --sub: #9aa4b2; --line: rgba(255,255,255,.14);
  --soft: rgba(255,255,255,.06); --hover: rgba(255,255,255,.12);
  box-shadow: 0 10px 28px rgba(0, 0, 0, .5); color-scheme: dark;
}
.hd { display: flex; align-items: center; gap: 6px; padding: 9px 11px; cursor: pointer; background: var(--soft); user-select: none; }
.fold { width: 10px; color: var(--sub); font-size: 10px; }
.title { flex: 1; font-weight: 700; font-size: 13px; }
.ver { color: var(--sub); font-size: 11px; }
.sum { color: var(--accent); font-weight: 600; }
.close { color: var(--sub); padding: 0 3px; cursor: pointer; font-size: 13px; }
.close:hover { color: #ff7a7a; }
.bd { padding: 6px 8px; max-height: 68vh; overflow-y: auto; }
.mod { border: 1px solid var(--line); border-radius: 8px; margin-bottom: 7px; padding: 7px 8px; }
.mod.off { opacity: .72; }
.mod-hd { display: flex; align-items: flex-start; gap: 7px; cursor: pointer; }
.mod-hd input { margin: 2px 0 0; accent-color: var(--accent); cursor: pointer; }
.mod-meta { flex: 1; }
.mod-name { font-weight: 600; font-size: 12px; }
.mod-desc { color: var(--sub); font-size: 11px; margin-top: 1px; line-height: 1.4; }
.opts { margin-top: 6px; padding-top: 4px; border-top: 1px dashed var(--line); }
.opt { display: grid; grid-template-columns: 15px 58px 1fr; gap: 0 6px; align-items: start; padding: 3px 2px; border-radius: 4px; cursor: pointer; }
.opt:hover { background: var(--hover); }
.opt input { margin: 2px 0 0; accent-color: var(--accent); cursor: pointer; }
.opt .k { font-weight: 600; white-space: nowrap; }
.opt .d { color: var(--sub); font-size: 11px; line-height: 1.4; }
.acts { display: flex; gap: 6px; margin-top: 6px; flex-wrap: wrap; }
.btn { flex: 1; min-width: 72px; padding: 4px 6px; text-align: center; border-radius: 5px; cursor: pointer; background: var(--soft); user-select: none; font-size: 11px; }
.btn:hover { background: var(--hover); }
.stat { margin-top: 6px; color: var(--sub); font-size: 11px; line-height: 1.4; }
.ft { display: flex; gap: 6px; padding: 7px 9px 9px; border-top: 1px solid var(--line); }
`;

export function createToolkitPanel(deps) {
  const env = deps.env;
  const registry = deps.registry;
  const store = deps.store;
  const doc = env.document;
  const win = env.window;

  let host = null;
  let shadow = null;
  let box = null;
  let entryBtn = null;
  let entryBadge = null;
  let sumEl = null;
  let bdEl = null;
  let isOpen = false;
  let collapsedBody = false;
  let timer = null;

  const moduleRefs = {};

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function applyTheme() {
    if (!box) return;
    const dark = !!(win.matchMedia && win.matchMedia('(prefers-color-scheme: dark)').matches);
    box.classList.toggle('dark', dark);
  }

  function isShowEntry() {
    const ui = store.getUi();
    return ui.showEntry !== false;
  }

  function applyVisibility() {
    if (!box || !entryBtn) return;
    box.style.display = isOpen ? '' : 'none';
    entryBtn.style.display = !isOpen && isShowEntry() ? 'flex' : 'none';
    bdEl.style.display = collapsedBody ? 'none' : '';
  }

  function refresh() {
    if (!box) return;
    const items = registry.list();
    const onCount = items.filter(function (it) { return it.enabled; }).length;
    sumEl.textContent = onCount + '/' + items.length;
    entryBadge.textContent = onCount + '/' + items.length;
    box.classList.toggle('collapsed', collapsedBody);

    for (const item of items) {
      const ref = moduleRefs[item.id];
      if (!ref) continue;
      ref.cb.checked = item.enabled;
      ref.modBox.classList.toggle('off', !item.enabled);
      ref.optWrap.style.display = item.enabled && item.panel.toggles.length > 0 ? '' : 'none';
      ref.statsEl.textContent = item.panel.statsText || '';
      ref.statsEl.style.display = item.panel.statsText ? '' : 'none';
      for (const t of item.panel.toggles) {
        const tcb = ref.optInputs[t.key];
        if (tcb) tcb.checked = t.value === true;
      }
    }
    applyVisibility();
  }

  function buildModuleBlock(item) {
    const modBox = el('div', 'mod');
    const hd = el('label', 'mod-hd');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = item.enabled;
    cb.addEventListener('change', function () { registry.setEnabled(item.id, cb.checked); refresh(); });

    const meta = el('div', 'mod-meta');
    meta.appendChild(el('div', 'mod-name', item.name));
    meta.appendChild(el('div', 'mod-desc', item.description));
    hd.appendChild(cb);
    hd.appendChild(meta);
    modBox.appendChild(hd);

    const optWrap = el('div', 'opts');
    const optInputs = {};
    item.panel.toggles.forEach(function (t) {
      const lab = el('label', 'opt');
      const icb = el('input');
      icb.type = 'checkbox';
      icb.checked = t.value === true;
      icb.addEventListener('change', function () { registry.setOption(item.id, t.key, icb.checked); refresh(); });
      lab.appendChild(icb);
      lab.appendChild(el('span', 'k', t.label));
      lab.appendChild(el('span', 'd', t.desc));
      optWrap.appendChild(lab);
      optInputs[t.key] = icb;
    });

    if (item.panel.actions && item.panel.actions.length) {
      const acts = el('div', 'acts');
      item.panel.actions.forEach(function (a) {
        const btn = el('div', 'btn', a.label);
        btn.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          registry.runAction(item.id, a.id);
          refresh();
        });
        acts.appendChild(btn);
      });
      optWrap.appendChild(acts);
    }
    modBox.appendChild(optWrap);

    const statsEl = el('div', 'stat', item.panel.statsText || '');
    modBox.appendChild(statsEl);

    moduleRefs[item.id] = { modBox, cb, optWrap, optInputs, statsEl };
    return modBox;
  }

  function build() {
    if (host || win.self !== win.top) return;
    const parent = doc.body || doc.documentElement;
    if (!parent) return;

    host = el('div');
    host.id = 'bili-toolkit-root';
    host.setAttribute('data-bili-toolkit-ui', '2.0.0');
    host.style.cssText = 'position:fixed;top:110px;right:14px;z-index:2147483647;margin:0;padding:0;border:0;background:transparent;width:auto;height:auto;';

    shadow = host.attachShadow({ mode: 'open' });
    const style = doc.createElement('style');
    style.textContent = PANEL_CSS;
    shadow.appendChild(style);

    // 悬浮入口小胶囊
    entryBtn = el('div', 'entry');
    entryBtn.title = '打开 B站小工具 设置面板';
    entryBtn.appendChild(el('b', '', 'B站小工具'));
    entryBadge = el('span', '', '2/2');
    entryBtn.appendChild(entryBadge);
    entryBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      isOpen = true;
      refresh();
    });
    shadow.appendChild(entryBtn);

    // 设置面板主体
    box = el('div', 'box');
    const hd = el('div', 'hd');
    const fold = el('span', 'fold', '▾');
    const title = el('span', 'title', 'B站小工具');
    const ver = el('span', 'ver', 'v2.0.0');
    sumEl = el('span', 'sum', '');
    const closeBtn = el('span', 'close', '✕');
    closeBtn.title = '收起面板（右侧悬浮小胶囊可随时唤出）';

    hd.appendChild(fold);
    hd.appendChild(title);
    hd.appendChild(ver);
    hd.appendChild(sumEl);
    hd.appendChild(closeBtn);
    box.appendChild(hd);

    hd.addEventListener('click', function (e) {
      if (e) {
        // 仅点标题栏空白/标题时折叠，点关闭按钮除外
        if (e.target === closeBtn) return;
      }
      collapsedBody = !collapsedBody;
      fold.textContent = collapsedBody ? '▸' : '▾';
      applyVisibility();
    });
    closeBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      isOpen = false;
      applyVisibility();
    });

    bdEl = el('div', 'bd');
    registry.list().forEach(function (item) { bdEl.appendChild(buildModuleBlock(item)); });
    box.appendChild(bdEl);

    const ft = el('div', 'ft');
    const resetBtn = el('div', 'btn', '恢复默认配置');
    resetBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      registry.resetAll();
      refresh();
    });
    const hideBtn = el('div', 'btn', '隐藏悬浮入口');
    hideBtn.title = '隐藏后可在控制台输入 __biliTools.panel() 或 B站小工具.panel() 重新打开';
    hideBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      store.saveUi({ showEntry: false });
      isOpen = false;
      applyVisibility();
    });
    ft.appendChild(resetBtn);
    ft.appendChild(hideBtn);
    box.appendChild(ft);

    shadow.appendChild(box);
    applyTheme();
    parent.appendChild(host);
    refresh();
  }

  return {
    init() {
      build();
      registry.onChange(function () { refresh(); });
      if (win.matchMedia) {
        const mq = win.matchMedia('(prefers-color-scheme: dark)');
        if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', applyTheme);
      }
      const setI = env.setInterval || win.setInterval;
      if (typeof setI === 'function') {
        timer = setI(function () { refresh(); }, 1500);
      }
    },
    open() {
      if (!host) build();
      if (!host) return null;
      // 若之前点过「隐藏悬浮入口」，手动打开面板时恢复入口可见，方便以后使用
      if (!isShowEntry()) store.saveUi({ showEntry: true });
      isOpen = true;
      collapsedBody = false;
      refresh();
      return host;
    },
    close() { isOpen = false; applyVisibility(); },
    refresh,
    get host() { return host; },
    get isOpen() { return isOpen; },
  };
}
