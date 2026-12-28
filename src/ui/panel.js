/**
 * 「B站小工具」统一 Shadow DOM 设置面板（支持拖拽移动并记住右上角偏移位置）。
 * 全部用 createElement 构建并持有引用，刷新时原地更新值（不重建 DOM，不抢焦点）。
 * 位置存储在 ui.position = { right, top }（距视口右侧/顶部的像素距离），刷新及跨页面保持。
 */

export const DEFAULT_POSITION = { right: 14, top: 110 };
export const DRAG_THRESHOLD_PX = 4;

/** 把右上角偏移位置夹在可视区域内（保证不被拖出屏幕）。 */
export function clampFloatingPos(p, viewport, size) {
  const vw = (viewport && Number.isFinite(viewport.width) && viewport.width > 0) ? viewport.width : 1280;
  const vh = (viewport && Number.isFinite(viewport.height) && viewport.height > 0) ? viewport.height : 800;
  const w = (size && Number.isFinite(size.width) && size.width > 0) ? size.width : 120;
  const h = (size && Number.isFinite(size.height) && size.height > 0) ? size.height : 32;
  const maxRight = Math.max(4, vw - w - 4);
  const maxTop = Math.max(4, vh - h - 4);
  const rawR = p && Number.isFinite(p.right) ? p.right : DEFAULT_POSITION.right;
  const rawT = p && Number.isFinite(p.top) ? p.top : DEFAULT_POSITION.top;
  return {
    right: Math.round(Math.min(maxRight, Math.max(4, rawR))),
    top: Math.round(Math.min(maxTop, Math.max(4, rawT))),
  };
}

export function normalizePosition(raw) {
  if (!raw || typeof raw !== 'object') return { right: DEFAULT_POSITION.right, top: DEFAULT_POSITION.top };
  const r = Number(raw.right);
  const t = Number(raw.top);
  return {
    right: Number.isFinite(r) ? r : DEFAULT_POSITION.right,
    top: Number.isFinite(t) ? t : DEFAULT_POSITION.top,
  };
}

const PANEL_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.entry {
  padding: 6px 11px; border-radius: 999px; cursor: grab; user-select: none; touch-action: none;
  background: rgba(0, 174, 236, .92); color: #fff;
  font: 12px/1.4 system-ui, 'Microsoft YaHei', 'PingFang SC', sans-serif;
  box-shadow: 0 4px 14px rgba(0, 0, 0, .2); opacity: .72;
  display: flex; align-items: center; gap: 6px; transition: opacity .2s;
}
.entry:hover { opacity: 1; }
.entry b { font-weight: 600; pointer-events: none; }
.entry span { font-size: 11px; opacity: .9; pointer-events: none; }
.entry.dragging { cursor: grabbing; opacity: 1; transition: none; }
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
.hd { display: flex; align-items: center; gap: 6px; padding: 9px 11px; cursor: move; background: var(--soft); user-select: none; touch-action: none; }
.hd.dragging { cursor: grabbing; }
.fold { width: 10px; color: var(--sub); font-size: 10px; }
.title { flex: 1; font-weight: 700; font-size: 13px; pointer-events: none; }
.ver { color: var(--sub); font-size: 11px; pointer-events: none; }
.sum { color: var(--accent); font-weight: 600; pointer-events: none; }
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
.num-row { display: flex; align-items: center; gap: 6px; padding: 4px 2px; flex-wrap: wrap; }
.num-row .k { font-weight: 600; white-space: nowrap; }
.num-row input { width: 64px; padding: 2px 6px; border: 1px solid var(--line); border-radius: 4px; background: var(--bg); color: var(--fg); font: inherit; }
.num-row .unit { color: var(--sub); font-size: 11px; }
.num-row .d { color: var(--sub); font-size: 11px; width: 100%; line-height: 1.4; }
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
  let foldEl = null;
  let closeBtn = null;
  let hdEl = null;
  let isOpen = false;
  let collapsedBody = false;
  let timer = null;

  let pos = { right: DEFAULT_POSITION.right, top: DEFAULT_POSITION.top };
  let suppressNextClick = false;
  let dragState = null;

  const moduleRefs = {};

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function viewportSize() {
    return {
      width: win.innerWidth || 1280,
      height: win.innerHeight || 800,
    };
  }

  function currentBoxSize() {
    const w = host && typeof host.offsetWidth === 'number' && host.offsetWidth > 0 ? host.offsetWidth : (isOpen ? 310 : 120);
    const h = host && typeof host.offsetHeight === 'number' && host.offsetHeight > 0 ? host.offsetHeight : (isOpen ? 440 : 32);
    return { width: w, height: h };
  }

  /** 把逻辑位置 pos 夹取后应用到 CSS（不改动逻辑 pos，避免瞬时小视口污染记忆位置）。 */
  function applyPosition(saveLogicalPos) {
    if (!host) return;
    const c = clampFloatingPos(pos, viewportSize(), currentBoxSize());
    host.style.setProperty('position', 'fixed');
    host.style.setProperty('left', 'auto');
    host.style.setProperty('right', c.right + 'px');
    host.style.setProperty('top', c.top + 'px');
    if (saveLogicalPos) store.saveUi({ position: { right: pos.right, top: pos.top } });
  }

  function onResize() {
    if (!host) return;
    applyPosition(false);
  }

  function stopDragListeners() {
    if (typeof win.removeEventListener !== 'function') return;
    win.removeEventListener('pointermove', onPointerMove);
    win.removeEventListener('pointerup', onPointerUp);
    win.removeEventListener('pointercancel', onPointerCancel);
    win.removeEventListener('blur', onPointerCancel);
  }

  function onPointerMove(e) {
    if (!dragState) return;
    const dx = (e.clientX || 0) - dragState.startX;
    const dy = (e.clientY || 0) - dragState.startY;
    if (!dragState.moved && Math.abs(dx) < DRAG_THRESHOLD_PX && Math.abs(dy) < DRAG_THRESHOLD_PX) return;
    dragState.moved = true;
    // 鼠标向右移动 dx，距视口右边的距离 right 就减少 dx
    pos = {
      right: dragState.startRight - dx,
      top: dragState.startTop + dy,
    };
    applyPosition(false);
  }

  function finishDrag(cancelled) {
    if (!dragState) return;
    const moved = dragState.moved;
    const sourceEl = dragState.el;
    dragState = null;
    stopDragListeners();
    if (entryBtn && typeof entryBtn.classList !== 'undefined') entryBtn.classList.remove('dragging');
    if (hdEl && typeof hdEl.classList !== 'undefined') hdEl.classList.remove('dragging');
    if (moved) {
      suppressNextClick = true;
      if (!cancelled) {
        const vp = viewportSize();
        if (vp.width >= 320 && vp.height >= 240) {
          pos = clampFloatingPos(pos, vp, currentBoxSize());
        }
        applyPosition(true);
      }
    }
    if (sourceEl) { /* noop */ }
  }

  function onPointerUp(e) {
    finishDrag(false);
  }

  function onPointerCancel(e) {
    finishDrag(true);
  }

  function startDrag(e, targetEl, isHeader) {
    if (!host || dragState) return;
    if (e && typeof e.button === 'number' && e.button !== 0) return;
    if (isHeader && closeBtn && e && (e.target === closeBtn || (e.target && typeof e.target.closest === 'function' && e.target.closest('.close')))) return;
    if (e && typeof e.preventDefault === 'function') {
      try { e.preventDefault(); } catch (err) { /* 忽略 */ }
    }
    pos = clampFloatingPos(pos, viewportSize(), currentBoxSize());
    dragState = {
      startX: e.clientX || 0,
      startY: e.clientY || 0,
      startRight: pos.right,
      startTop: pos.top,
      moved: false,
      el: targetEl,
    };
    if (entryBtn) entryBtn.classList.toggle('dragging', !isHeader);
    if (hdEl) hdEl.classList.toggle('dragging', !!isHeader);
    if (typeof win.addEventListener === 'function') {
      win.addEventListener('pointermove', onPointerMove);
      win.addEventListener('pointerup', onPointerUp);
      win.addEventListener('pointercancel', onPointerCancel);
      win.addEventListener('blur', onPointerCancel);
    }
  }

  function consumeSuppressClick() {
    if (suppressNextClick) {
      suppressNextClick = false;
      return true;
    }
    return false;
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
    if (!box || !host) return;
    if (host && doc.body && (host.isConnected === false || !host.parentNode)) {
      doc.body.appendChild(host);
    } else if (host && host.parentNode === doc.documentElement && doc.body) {
      // 从 <html> 游离节点纠正挂回 <body>，防止被页面解析器/Vue 清理
      doc.body.appendChild(host);
    }
    if (!host.parentNode) return;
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
      const hasControls = item.panel.toggles.length > 0 || (item.panel.numbers && item.panel.numbers.length > 0);
      ref.optWrap.style.display = item.enabled && hasControls ? '' : 'none';
      ref.statsEl.textContent = item.panel.statsText || '';
      ref.statsEl.style.display = item.panel.statsText ? '' : 'none';
      for (const t of item.panel.toggles) {
        const tcb = ref.optInputs[t.key];
        if (tcb) tcb.checked = t.value === true;
      }
      for (const n of (item.panel.numbers || [])) {
        const nInp = ref.numInputs[n.key];
        if (nInp && doc.activeElement !== nInp) {
          const nextVal = String(n.value);
          if (nInp.value !== nextVal) nInp.value = nextVal;
        }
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

    const numInputs = {};
    (item.panel.numbers || []).forEach(function (n) {
      const row = el('div', 'num-row');
      row.appendChild(el('span', 'k', n.label));
      const inp = el('input');
      inp.type = 'number';
      if (n.min !== undefined) inp.setAttribute('min', String(n.min));
      if (n.max !== undefined) inp.setAttribute('max', String(n.max));
      if (n.step !== undefined) inp.setAttribute('step', String(n.step));
      inp.value = String(n.value);
      inp.setAttribute('data-opt-key', n.key);
      inp.addEventListener('change', function () {
        registry.setOption(item.id, n.key, Number(inp.value));
        const entry = registry.getEntry(item.id);
        if (entry && entry.options) inp.value = String(entry.options[n.key]);
        refresh();
      });
      row.appendChild(inp);
      if (n.unit) row.appendChild(el('span', 'unit', n.unit));
      if (n.desc) row.appendChild(el('div', 'd', n.desc));
      optWrap.appendChild(row);
      numInputs[n.key] = inp;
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

    moduleRefs[item.id] = { modBox, cb, optWrap, optInputs, numInputs, statsEl };
    return modBox;
  }

  function build() {
    if (host || win.self !== win.top) return;
    const parent = doc.body || doc.documentElement;
    if (!parent) return;

    host = el('div');
    host.id = 'bili-toolkit-root';
    host.setAttribute('data-bili-toolkit-ui', '2.3.0');
    host.style.cssText = 'position:fixed;top:110px;right:14px;left:auto;z-index:2147483647;margin:0;padding:0;border:0;background:transparent;width:auto;height:auto;';

    shadow = host.attachShadow({ mode: 'open' });
    const style = doc.createElement('style');
    style.textContent = PANEL_CSS;
    shadow.appendChild(style);

    // 悬浮入口小胶囊（点击打开；按住拖动移动位置）
    entryBtn = el('div', 'entry');
    entryBtn.title = '点击打开 B站小工具；按住可拖动位置';
    entryBtn.appendChild(el('b', '', 'B站小工具'));
    entryBadge = el('span', '', '3/3');
    entryBtn.appendChild(entryBadge);
    entryBtn.addEventListener('pointerdown', function (e) { startDrag(e, entryBtn, false); });
    entryBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      if (consumeSuppressClick()) return;
      isOpen = true;
      applyVisibility();
      applyPosition(false);
      refresh();
    });
    shadow.appendChild(entryBtn);

    // 设置面板主体
    box = el('div', 'box');
    const hd = el('div', 'hd');
    hdEl = hd;
    const fold = el('span', 'fold', '▾');
    foldEl = fold;
    const title = el('span', 'title', 'B站小工具');
    const ver = el('span', 'ver', 'v2.3.0');
    sumEl = el('span', 'sum', '');
    const cbClose = el('span', 'close', '✕');
    closeBtn = cbClose;
    closeBtn.title = '收起面板（小胶囊可随时唤出）';

    hd.title = '按住标题栏可拖动位置；点击折叠/展开';
    hd.appendChild(fold);
    hd.appendChild(title);
    hd.appendChild(ver);
    hd.appendChild(sumEl);
    hd.appendChild(closeBtn);
    box.appendChild(hd);

    hd.addEventListener('pointerdown', function (e) { startDrag(e, hd, true); });
    hd.addEventListener('click', function (e) {
      if (consumeSuppressClick()) return;
      if (e && e.target === closeBtn) return;
      collapsedBody = !collapsedBody;
      fold.textContent = collapsedBody ? '▸' : '▾';
      applyVisibility();
      applyPosition(false);
    });
    closeBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      if (suppressNextClick) return;
      isOpen = false;
      applyVisibility();
      applyPosition(false);
    });

    bdEl = el('div', 'bd');
    registry.list().forEach(function (item) { bdEl.appendChild(buildModuleBlock(item)); });
    box.appendChild(bdEl);

    const ft = el('div', 'ft');
    const resetBtn = el('div', 'btn', '恢复默认配置');
    resetBtn.title = '恢复两个模块默认开关与选项（位置保持不动）';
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
      applyPosition(false);
    });
    ft.appendChild(resetBtn);
    ft.appendChild(hideBtn);
    box.appendChild(ft);

    shadow.appendChild(box);
    applyTheme();

    const savedUi = store.getUi() || {};
    pos = normalizePosition(savedUi.position);
    parent.appendChild(host);
    applyPosition(false);
    refresh();
  }

  return {
    init() {
      let pollTimer = null;
      let bodyListenerAttached = false;
      const ensureBuilt = () => {
        if (host && host.parentNode) return true;
        if (!doc.body) return false;
        if (!host) build();
        if (host && !host.parentNode) doc.body.appendChild(host);
        applyPosition(false);
        refresh();
        return !!(host && host.parentNode);
      };

      if (!ensureBuilt()) {
        if (typeof doc.addEventListener === 'function' && !bodyListenerAttached) {
          bodyListenerAttached = true;
          const onReady = function () { ensureBuilt(); };
          if (env.nativeAdd) env.nativeAdd.call(doc, 'DOMContentLoaded', onReady, { once: true });
          else doc.addEventListener('DOMContentLoaded', onReady, { once: true });
        }
        const setT = env.setInterval || win.setInterval;
        if (typeof setT === 'function') {
          pollTimer = setT(function () {
            if (ensureBuilt() && pollTimer !== null && env.clearInterval) { env.clearInterval(pollTimer); pollTimer = null; }
          }, 150);
        }
      }

      registry.onChange(function () { refresh(); });
      if (win.matchMedia) {
        const mq = win.matchMedia('(prefers-color-scheme: dark)');
        if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', applyTheme);
      }
      if (typeof win.addEventListener === 'function') {
        win.addEventListener('resize', onResize);
      }
      const setI = env.setInterval || win.setInterval;
      if (typeof setI === 'function') {
        timer = setI(function () { ensureBuilt(); refresh(); }, 1500);
      }
    },
    open() {
      if (!host && doc.body) build();
      if (host && doc.body && !host.parentNode) doc.body.appendChild(host);
      if (!host) return null;
      if (!isShowEntry()) store.saveUi({ showEntry: true });
      isOpen = true;
      collapsedBody = false;
      if (foldEl) foldEl.textContent = '▾';
      refresh();
      applyPosition(false);
      return host;
    },
    close() {
      isOpen = false;
      applyVisibility();
      applyPosition(false);
    },
    getPosition() { return { right: pos.right, top: pos.top }; },
    refresh,
    get host() { return host; },
    get isOpen() { return isOpen; },
  };
}
