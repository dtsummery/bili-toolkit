import { createStore } from "./core/store.js";
import { createModuleRegistry } from "./core/registry.js";
import { createShortcutBlockerDefinition } from "./modules/shortcut-blocker.js";
import { createBlockPromotedDefinition, isHomepageLocation, isVideoDetailLocation } from "./modules/block-promoted.js";
import { createBlockShortVideoDefinition } from "./modules/block-short-video.js";
import { createToolkitPanel } from "./ui/panel.js";

export const TOOLKIT_VERSION = "2.3.0";

/**
 * 组装 B站小工具：core store/registry + 各功能模块 + 设置面板 + 控制台 API。
 * env 可注入（便于测试）；浏览器内由文件底部自动构造。
 */
export function bootToolkit(env) {
  const win = env.window;
  const doc = env.document;
  const isFrame = win.self !== win.top;

  const store = createStore(env.localStorage);
  const registry = createModuleRegistry(env, store);

  registry.register(createShortcutBlockerDefinition());
  registry.register(createBlockPromotedDefinition());
  registry.register(createBlockShortVideoDefinition());
  registry.startAll();

  const panel = isFrame ? null : createToolkitPanel({ env, registry, store });
  if (panel) panel.init();

  function markRoot() {
    try {
      const root = doc.documentElement;
      if (!root) return;
      const mods = registry.list().map(function (m) { return m.id + ':' + (m.enabled ? '1' : '0'); }).join(',');
      root.setAttribute('data-bili-toolkit', TOOLKIT_VERSION);
      root.setAttribute('data-bili-toolkit-modules', mods);
    } catch (e) { /* 忽略 */ }
  }
  registry.onChange(function () { markRoot(); });
  markRoot();

  const shortcut = registry.getInstance('shortcut-blocker');
  const promoted = registry.getInstance('block-promoted');
  const shortVideo = registry.getInstance('block-short-video');

  const api = {
    name: 'B站小工具',
    version: TOOLKIT_VERSION,
    modules: function () { return registry.list(); },
    enable: function (id) { return registry.setEnabled(id, true); },
    disable: function (id) { return registry.setEnabled(id, false); },
    toggle: function (id) {
      const entry = registry.getEntry(id);
      if (!entry) return false;
      return registry.setEnabled(id, !entry.enabled);
    },
    setOption: function (id, key, val) { return registry.setOption(id, key, val); },
    runAction: function (id, actionId) { return registry.runAction(id, actionId); },
    panel: function () { return panel ? panel.open() : null; },
    closePanel: function () { if (panel) panel.close(); },
    reset: function () { registry.resetAll(); },
    isHomepage: function () { return isHomepageLocation(env.location); },
    isVideoDetail: function () { return isVideoDetailLocation(env.location); },
    promoted: {
      stats: function () { return promoted.getStats(); },
      scan: function () { return promoted.scanNow(); },
      unhideAll: function () { registry.setEnabled('block-promoted', false); },
    },
    shortVideo: {
      stats: function () { return shortVideo.getStats(); },
      scan: function () { return shortVideo.scanNow(); },
    },
    keys: {
      get state() { return shortcut.state; },
      stats: shortcut.stats,
      diag: function () { return shortcut.diag(); },
      probe: function (key) { return shortcut.probe(key); },
      set: function (group, on) { return shortcut.setGroup(group, on); },
      reset: function () { return shortcut.reset(); },
    },
  };

  // 兼容旧版控制台习惯：没有检测到旧脚本运行时，把 __qwerg 桥接到新快捷键模块
  const oldQwerg = win.__qwerg;
  if (!oldQwerg) {
    const legacy = {
      get version() { return TOOLKIT_VERSION; },
      inFrame: isFrame,
      get state() { return shortcut.state; },
      get stats() { return shortcut.stats; },
      panel: api.panel,
      toast: function () { console.log('[B站小工具] 快捷键拦截已就绪，详情运行 __qwerg.diag()'); },
      reset: api.keys.reset,
      diag: api.keys.diag,
      probe: api.keys.probe,
      set: api.keys.set,
    };
    win.__qwerg = legacy;
  } else {
    console.warn('[B站小工具] 检测到旧版脚本「B站快捷键禁用」也在页面运行（window.__qwerg），建议在篡改猴中停用旧脚本，避免重复拦截。');
  }

  win.__biliTools = api;
  win['B站小工具'] = api;
  console.log('[B站小工具] v' + TOOLKIT_VERSION + ' 已就绪' + (isFrame ? '（iframe：仅启用快捷键模块）' : '（快捷键防误触、推广视频屏蔽、短视频屏蔽）') + '；点击右侧「B站小工具」小胶囊或控制台输入 __biliTools.panel() 打开设置');
  return { api, registry, store, panel, shortcut, promoted, shortVideo };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && !window.__biliToolkitBooted) {
  window.__biliToolkitBooted = true;
  const autoEnv = {
    window,
    document,
    localStorage: (function () { try { return window.localStorage; } catch (e) { return null; } })(),
    location: window.location,
    nativeAdd: EventTarget.prototype.addEventListener,
    setTimeout: window.setTimeout ? window.setTimeout.bind(window) : null,
    setInterval: window.setInterval ? window.setInterval.bind(window) : null,
    clearInterval: window.clearInterval ? window.clearInterval.bind(window) : null,
    MutationObserver: window.MutationObserver,
  };
  bootToolkit(autoEnv);
}
