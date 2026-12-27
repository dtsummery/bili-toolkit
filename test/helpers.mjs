/** 轻量 DOM / 浏览器环境 mock，覆盖本项目用到的所有选择器与监听行为。 */

function splitSelectors(sel) {
  return String(sel || '').split(',').map(s => s.trim()).filter(Boolean);
}

export function matchesSimple(el, simple) {
  if (!el || el.nodeType !== 1) return false;
  // 支持 .cls、tag、[attr]、[attr="v"]、tag[attr]、tag.cls1.cls2 的组合
  const re = /([.#]?[\w-]+|\[[^\]]+\])/g;
  const tokens = String(simple).match(re) || [];
  for (const t of tokens) {
    if (t.startsWith('.')) {
      if (!el.classList.contains(t.slice(1))) return false;
    } else if (t.startsWith('#')) {
      const id = t.slice(1);
      if (el.id !== id && el.getAttribute('id') !== id) return false;
    } else if (t.startsWith('[')) {
      const inner = t.slice(1, -1);
      const eq = inner.indexOf('=');
      if (eq === -1) {
        if (el.getAttribute(inner.trim()) === null) return false;
      } else {
        const k = inner.slice(0, eq).trim();
        const v = inner.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        if (el.getAttribute(k) !== v) return false;
      }
    } else {
      if (el.tagName !== t.toUpperCase()) return false;
    }
  }
  return true;
}

export function matchesSelector(el, sel) {
  return splitSelectors(sel).some(s => matchesSimple(el, s));
}

export class MockStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(String(k), String(v)); }
  removeItem(k) { this.map.delete(k); }
  clear() { this.map.clear(); }
}

class StyleMock {
  constructor() { this.props = {}; this.priorities = {}; this.rawCssText = ''; }
  setProperty(k, v, p = '') { this.props[k] = String(v); this.priorities[k] = p; this.rawCssText = ''; }
  getPropertyValue(k) { return this.props[k] || ''; }
  getPropertyPriority(k) { return this.priorities[k] || ''; }
  removeProperty(k) { const old = this.props[k] || ''; delete this.props[k]; delete this.priorities[k]; return old; }
  get display() { return this.getPropertyValue('display'); }
  set display(v) { this.setProperty('display', v); }
  get cssText() {
    if (this.rawCssText) return this.rawCssText;
    return Object.keys(this.props).map(k => k + ': ' + this.props[k] + (this.priorities[k] ? ' !' + this.priorities[k] : '')).join('; ');
  }
  set cssText(v) {
    this.props = {}; this.priorities = {}; this.rawCssText = String(v || '');
    for (const part of this.rawCssText.split(';')) {
      const idx = part.indexOf(':');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      if (k) this.props[k] = val;
    }
  }
}

class ClassListMock {
  constructor(el) { this.el = el; this.set = new Set(); }
  _fromClassName(str) { this.set = new Set(String(str || '').split(/\s+/).filter(Boolean)); }
  contains(c) { return this.set.has(c); }
  add(...cs) { cs.forEach(c => this.set.add(c)); }
  remove(...cs) { cs.forEach(c => this.set.delete(c)); }
  toggle(c, force) {
    const target = force === undefined ? !this.set.has(c) : !!force;
    if (target) this.set.add(c); else this.set.delete(c);
    return target;
  }
  toString() { return Array.from(this.set).join(' '); }
}

class EventTargetMock {
  constructor() { this.listeners = []; }
  _add(type, listener, options) {
    const capture = options === true || !!(options && typeof options === 'object' && options.capture);
    this.listeners.push({ type, listener, capture });
  }
  addEventListener(type, listener, options) { this._add(type, listener, options); }
  removeEventListener(type, listener) { this.listeners = this.listeners.filter(r => r.type !== type || r.listener !== listener); }
  invokeListeners(type, evt, phaseCapture) {
    for (const rec of this.listeners.slice()) {
      if (rec.type !== type || rec.capture !== phaseCapture) continue;
      if (evt.__immediateStopped || (evt.__propStopped && phaseCapture)) return;
      rec.listener.call(this, evt);
      if (evt.__immediateStopped) return;
    }
  }
  dispatchEvent(evt) {
    evt.target = evt.target || this;
    this.invokeListeners(evt.type, evt, true);
    if (!evt.__immediateStopped) this.invokeListeners(evt.type, evt, false);
    return !evt.defaultPrevented;
  }
}

export class MockElement extends EventTargetMock {
  constructor(tag, doc) {
    super();
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.ownerDocument = doc || null;
    this.parentNode = null;
    this.children = [];
    this._className = '';
    this.classList = new ClassListMock(this);
    this.attributes = {};
    this.style = new StyleMock();
    this.textContent = '';
    this.id = '';
    this.type = '';
    this.value = '';
    this.checked = false;
    this.isContentEditable = false;
    this.shadowRoot = null;
    this._connected = true;
  }
  get className() { return this.classList.toString(); }
  set className(v) { this.classList._fromClassName(v); }
  get isConnected() { return this._connected !== false; }
  appendChild(c) { if (!c) return c; if (c.parentNode) c.parentNode.removeChild(c); this.children.push(c); c.parentNode = this; return c; }
  append(...nodes) { nodes.forEach(n => this.appendChild(n)); }
  removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); c.parentNode = null; return c; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'class') this.className = v; if (k === 'id') this.id = String(v); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; }
  removeAttribute(k) { delete this.attributes[k]; if (k === 'class') this.className = ''; }
  attachShadow() { const s = new MockElement('#shadow', this.ownerDocument); s.host = this; this.shadowRoot = s; return s; }
  closest(sel) {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (matchesSelector(cur, sel)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (node) => {
      for (const c of node.children) {
        if (matchesSelector(c, sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

export class MockDocument extends EventTargetMock {
  constructor() {
    super();
    this.nodeType = 9;
    this.documentElement = new MockElement('html', this);
    this.head = new MockElement('head', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
  }
  createElement(tag) { return new MockElement(tag, this); }
  querySelectorAll(sel) {
    const out = matchesSelector(this.documentElement, sel) ? [this.documentElement] : [];
    return out.concat(this.documentElement.querySelectorAll(sel));
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

export function createMockEvent(type, props = {}) {
  return Object.assign({
    type,
    key: '',
    code: '',
    keyCode: 0,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    defaultPrevented: false,
    __immediateStopped: false,
    __propStopped: false,
    target: null,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.__propStopped = true; },
    stopImmediatePropagation() { this.__immediateStopped = true; },
  }, props);
}

export function createMockEnv(options = {}) {
  const doc = new MockDocument();
  const storage = new MockStorage();
  if (options.storageSeed) {
    for (const [k, v] of Object.entries(options.storageSeed)) storage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }
  const win = new EventTargetMock();
  const intervals = [];
  const timeouts = [];
  Object.assign(win, {
    innerWidth: (options.viewport && options.viewport.width) || 1440,
    innerHeight: (options.viewport && options.viewport.height) || 900,
    document: doc,
    localStorage: storage,
    location: Object.assign({ hostname: 'www.bilibili.com', pathname: '/', href: 'https://www.bilibili.com/' }, options.location || {}),
    EventTarget: { prototype: { addEventListener: function (type, listener, options) { this._add(type, listener, options); } } },
    MutationObserver: class { constructor(cb) { this.cb = cb; this.observed = false; } observe() { this.observed = true; } disconnect() { this.observed = false; } },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    setTimeout: (fn) => { timeouts.push(fn); return timeouts.length; },
    setInterval: (fn, ms) => { intervals.push({ fn, ms, active: true }); return intervals.length - 1; },
    clearInterval: (id) => { if (intervals[id]) intervals[id].active = false; },
    clearTimeout: () => {},
  });
  win.self = win;
  win.top = options.isFrame ? { topMarker: true } : win;

  const env = {
    window: win,
    document: doc,
    localStorage: storage,
    location: win.location,
    nativeAdd: function (type, listener, options) { this._add(type, listener, options); },
    setTimeout: win.setTimeout,
    setInterval: win.setInterval,
    clearInterval: win.clearInterval,
    MutationObserver: win.MutationObserver,
    intervals,
    timeouts,
    runIntervals() { intervals.filter(x => x.active).forEach(x => x.fn()); },
    flushTimeouts() { const list = timeouts.splice(0); list.forEach(fn => fn()); },
    firePointer(target, type, props) {
      const evt = Object.assign({ type, clientX: 0, clientY: 0, button: 0, target: target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} }, props);
      const listeners = target.listeners ? target.listeners.slice() : [];
      for (const rec of listeners) { if (rec.type === type) rec.listener.call(target, evt); }
      return evt;
    },
    clickEl(target) {
      const evt = Object.assign({ type: 'click', button: 0, target: target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} });
      for (const rec of target.listeners.slice()) { if (rec.type === 'click') rec.listener.call(target, evt); }
      return evt;
    },
    /** 模拟浏览器按键传播：window capture -> document capture -> document bubble -> window bubble */
    fireKey(type, props) {
      const evt = createMockEvent(type, props);
      const stopped = () => evt.__immediateStopped;
      // window capture（原生层 + 页面层按注册顺序）
      for (const target of [win, doc]) {
        const caps = target.listeners.filter(r => r.type === type && r.capture);
        for (const r of caps) { if (stopped()) return evt; r.listener.call(target, evt); }
      }
      if (!stopped()) {
        for (const target of [doc, win]) {
          const bubs = target.listeners.filter(r => r.type === type && !r.capture);
          for (const r of bubs) { if (stopped()) return evt; r.listener.call(target, evt); }
        }
      }
      return evt;
    },
  };
  return env;
}
