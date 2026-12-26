export const STORE_KEY = "bili-toolkit:config:v1";
export const LEGACY_SHORTCUT_STORE_KEY = "qwerg-disabled-v3";

/**
 * 统一本地存储：localStorage 键 bili-toolkit:config:v1
 * 结构：{ version: 1, modules: { [id]: { enabled, options } }, ui: { showEntry } }
 * 所有读写都包 try/catch，隐私模式禁用 localStorage 时退化为内存配置。
 */
export function createStore(storage) {
  const mem = { version: 1, modules: {}, ui: {} };

  function readAll() {
    let raw = null;
    try {
      if (storage && typeof storage.getItem === 'function') raw = storage.getItem(STORE_KEY);
    } catch (e) { return mem; }
    if (!raw) return mem;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return mem;
      return {
        version: 1,
        modules: parsed.modules && typeof parsed.modules === 'object' ? parsed.modules : {},
        ui: parsed.ui && typeof parsed.ui === 'object' ? parsed.ui : {},
      };
    } catch (e) {
      return mem;
    }
  }

  function writeAll(state) {
    try {
      if (storage && typeof storage.setItem === 'function') {
        storage.setItem(STORE_KEY, JSON.stringify(state));
      }
    } catch (e) { /* 忽略写入失败 */ }
  }

  return {
    readAll,
    getModuleEntry(id) {
      const all = readAll();
      return all.modules[id] && typeof all.modules[id] === 'object' ? all.modules[id] : null;
    },
    saveModuleEntry(id, entry) {
      const all = readAll();
      all.modules[id] = JSON.parse(JSON.stringify(entry));
      writeAll(all);
    },
    getUi() { return readAll().ui || {}; },
    saveUi(patch) {
      const all = readAll();
      all.ui = Object.assign({}, all.ui, patch);
      writeAll(all);
    },
    readLegacyShortcutOptions() {
      let raw = null;
      try {
        if (storage && typeof storage.getItem === 'function') raw = storage.getItem(LEGACY_SHORTCUT_STORE_KEY);
      } catch (e) { return null; }
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
      } catch (e) { return null; }
    },
  };
}
