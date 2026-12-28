/**
 * 模块注册表：统一管理模块的启用状态、选项持久化、生命周期与面板模型。
 * 模块定义接口（definition）：
 *   id, name, description, defaultEnabled (默认 true), defaults,
 *   normalize(rawOptions),
 *   initialOptions?(env, store) 首次无保存配置时的初始选项（用于旧配置迁移）,
 *   create(ctx) -> instance
 * ctx 提供给实例：
 *   env, isEnabled(), getOptions(), updateOptions(nextRaw), setEnabled(on), notify()
 * instance 可实现：
 *   init(), sync(), dispose(),
 *   getPanelModel() -> { toggles, actions, hint },
 *   runAction(actionId),
 *   getStats() -> object
 */
export function createModuleRegistry(env, store) {
  const entries = new Map();
  const order = [];
  let changeListener = null;

  function persist(entry) {
    store.saveModuleEntry(entry.def.id, {
      enabled: entry.enabled === true,
      options: entry.options,
    });
  }

  const api = {
    onChange(fn) { changeListener = fn; },
    register(def) {
      if (!def || !def.id || typeof def.create !== 'function') {
        throw new Error('Invalid module definition');
      }
      if (entries.has(def.id)) throw new Error('Duplicate module id: ' + def.id);

      const saved = store.getModuleEntry(def.id);
      const defaultEnabled = def.defaultEnabled !== false;
      const enabled = saved && typeof saved.enabled === 'boolean' ? saved.enabled : defaultEnabled;
      const baseOptions = saved && saved.options && typeof saved.options === 'object'
        ? saved.options
        : (typeof def.initialOptions === 'function' ? def.initialOptions(env, store) : def.defaults);
      const options = def.normalize(baseOptions);

      const entry = { def, enabled, options, instance: null };
      entries.set(def.id, entry);
      order.push(def.id);

      const ctx = {
        env,
        isEnabled: () => entry.enabled === true,
        getOptions: () => entry.options,
        updateOptions(nextRaw) {
          entry.options = def.normalize(nextRaw);
          persist(entry);
          if (entry.instance && typeof entry.instance.sync === 'function') entry.instance.sync();
          api.notify();
        },
        setEnabled(on) { api.setEnabled(def.id, on); },
        notify() { api.notify(); },
      };
      entry.instance = def.create(ctx) || {};
      return entry;
    },
    startAll() {
      for (const id of order) {
        const entry = entries.get(id);
        if (entry.instance && typeof entry.instance.init === 'function') entry.instance.init();
      }
      api.syncAll();
    },
    syncAll() {
      for (const id of order) {
        const entry = entries.get(id);
        if (entry.instance && typeof entry.instance.sync === 'function') entry.instance.sync();
      }
      api.notify();
    },
    notify() {
      if (typeof changeListener === 'function') changeListener();
    },
    getEntry(id) { return entries.get(id) || null; },
    getInstance(id) { const e = entries.get(id); return e ? e.instance : null; },
    setEnabled(id, on) {
      const entry = entries.get(id);
      if (!entry) return false;
      entry.enabled = on === true;
      persist(entry);
      if (entry.instance && typeof entry.instance.sync === 'function') entry.instance.sync();
      api.notify();
      return true;
    },
    setOption(id, key, value) {
      const entry = entries.get(id);
      if (!entry) return false;
      entry.options = entry.def.normalize(Object.assign({}, entry.options, { [key]: value }));
      persist(entry);
      if (entry.instance && typeof entry.instance.sync === 'function') entry.instance.sync();
      api.notify();
      return true;
    },
    runAction(id, actionId) {
      const entry = entries.get(id);
      if (!entry || !entry.instance || typeof entry.instance.runAction !== 'function') return false;
      entry.instance.runAction(actionId);
      api.notify();
      return true;
    },
    resetAll() {
      for (const id of order) {
        const entry = entries.get(id);
        entry.enabled = entry.def.defaultEnabled !== false;
        entry.options = entry.def.normalize(entry.def.defaults);
        persist(entry);
      }
      api.syncAll();
      api.notify();
    },
    list() {
      return order.map((id) => {
        const e = entries.get(id);
        return {
          id: e.def.id,
          name: e.def.name,
          description: e.def.description,
          enabled: e.enabled === true,
          options: e.options,
          panel: e.instance && typeof e.instance.getPanelModel === 'function' ? e.instance.getPanelModel() : { toggles: [], numbers: [], actions: [] },
          stats: e.instance && typeof e.instance.getStats === 'function' ? e.instance.getStats() : {},
        };
      });
    },
  };

  return api;
}
