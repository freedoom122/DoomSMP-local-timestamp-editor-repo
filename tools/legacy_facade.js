// ---------------------------------------------------------------------------
// Compatibility layer: exposes the Revenge-Next plugin API that the tested core
// expects (`revenge`, `plugin`, `api`) on top of the legacy Vendetta-style API
// (`vendetta`) that legacy Revenge hands to plugins.
// ---------------------------------------------------------------------------
var __PLUGIN_ID = "dev.local-timestamp-editor.plugin";
var __PLUGIN_VERSION = "__VERSION__";
var revenge = (function (V) {
  var M = (V && V.metro) || {};
  var common = M.common || {};
  var React = common.React;
  var cleanups = [];
  var lastToast = 0;
  var TAG = "[LocalTimestampEditor]";

  function resolveBunny() {
    try { if (typeof window !== "undefined" && window.bunny) return window.bunny; } catch (e) {}
    try { if (typeof globalThis !== "undefined" && globalThis.bunny) return globalThis.bunny; } catch (e) {}
    return null;
  }
  function logError() {
    try {
      var a = Array.prototype.slice.call(arguments);
      a.unshift(TAG);
      V.logger.error.apply(V.logger, a);
    } catch (e) {}
  }
  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }
  function lazyModule(resolve) {
    return new Proxy({}, {
      get: function (_, key) {
        var target = resolve();
        if (target == null) return undefined;
        var value = target[key];
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  }

  // --- patcher: Revenge signature (object, key, hook) on top of spitroast (key, object, callback) ---
  var patcher = {
    before: function (obj, key, hook) {
      return V.patcher.before(key, obj, function (args) { return hook.call(this, args, this); });
    },
    after: function (obj, key, hook) {
      return V.patcher.after(key, obj, function (args, ret) { return hook.call(this, args, ret, this); });
    },
    instead: function (obj, key, hook) {
      return V.patcher.instead(key, obj, function (args, original) { return hook.call(this, args, original, this); });
    }
  };

  // --- module finders: withName(...) + getModules(...) on top of findByName ---
  var finders = {
    filters: { withName: function (name) { return { __lteName: name }; } },
    getModules: function (filter, callback, options) {
      var name = filter && filter.__lteName;
      var wantNamespace = !!(options && options.returnNamespace);
      var delays = [0, 3000, 10000, 30000];
      var attempts = 0;
      var stopped = false;
      var timer = null;
      function attempt() {
        timer = null;
        if (stopped) return;
        var found;
        try { found = M.findByName(name, !wantNamespace); } catch (e) { found = undefined; }
        if (found) {
          try { callback(found); } catch (e) { logError("module callback failed for " + name, e); }
          return;
        }
        attempts++;
        if (attempts < delays.length) timer = setTimeout(attempt, delays[attempts]);
      }
      attempt();
      return function () {
        stopped = true;
        if (timer !== null) clearTimeout(timer);
      };
    }
  };

  // --- logger ---
  function Logger(tag) {
    var prefix = "[" + tag + "]";
    var self = this;
    ["log", "info", "warn", "error"].forEach(function (level) {
      self[level] = function () {
        try {
          var a = Array.prototype.slice.call(arguments);
          a.unshift(prefix);
          (V.logger[level] || V.logger.log).apply(V.logger, a);
        } catch (e) {}
      };
    });
  }

  // --- persistent storage on top of the plugin's persistent proxy (vendetta.plugin.storage) ---
  var store = V.plugin.storage;
  var jsonStorage = {
    pluginStoragePathFor: function (id, file) { return id + "/" + file; },
    getJsonStorage: function (path, options) {
      var key = "json:" + path;
      return {
        get: function () {
          try {
            var current = store[key];
            return Promise.resolve(current === undefined ? clone(options && options.default) : clone(current));
          } catch (e) { return Promise.reject(e); }
        },
        set: function (value, replace) {
          try {
            var next = clone(value);
            if (!replace && next && typeof next === "object" && store[key] && typeof store[key] === "object") {
              next = Object.assign({}, clone(store[key]), next);
            }
            store[key] = next;
            return Promise.resolve();
          } catch (e) { return Promise.reject(e); }
        }
      };
    }
  };

  // --- settings storage (api.jsonStorage): cache + use() hook + set(partial) ---
  var settingsState = {};
  function initSettings(defaults) {
    var saved = {};
    try { saved = clone(store.settings) || {}; } catch (e) { saved = {}; }
    settingsState = Object.assign({}, clone(defaults) || {}, saved);
  }
  var subscribers = [];
  var settingsApi = {
    get cache() { return settingsState; },
    use: function () {
      var pair = React.useState(0);
      var bump = pair[1];
      React.useEffect(function () {
        var listener = function () { bump(function (n) { return n + 1; }); };
        subscribers.push(listener);
        return function () {
          var i = subscribers.indexOf(listener);
          if (i >= 0) subscribers.splice(i, 1);
        };
      }, []);
      return settingsState;
    },
    set: function (partial) {
      try {
        settingsState = Object.assign({}, settingsState, clone(partial));
        try { store.settings = clone(settingsState); } catch (e) { logError("could not persist settings", e); }
        subscribers.slice().forEach(function (listener) { try { listener(); } catch (e) {} });
        return Promise.resolve();
      } catch (e) { return Promise.reject(e); }
    }
  };

  // --- React + JSX runtime ---
  var runtime = null;
  function findRuntime() {
    if (runtime) return runtime;
    try {
      var found = M.findByProps("jsx", "jsxs");
      if (found && typeof found.jsx === "function" && typeof found.jsxs === "function") runtime = found;
    } catch (e) {}
    return runtime;
  }
  function createWithKey(type, props, key) {
    return React.createElement(type, key === undefined ? props : Object.assign({}, props, { key: key }));
  }
  var fallbackRuntime = { Fragment: React && React.Fragment, jsx: createWithKey, jsxs: createWithKey };
  var reactApi = {
    React: React,
    get ReactJSXRuntime() { return findRuntime() || fallbackRuntime; }
  };

  // --- Discord design components ---
  var designCache = {};
  var Design = new Proxy({}, {
    get: function (_, name) {
      if (typeof name !== "string") return undefined;
      if (Object.prototype.hasOwnProperty.call(designCache, name)) return designCache[name];
      var value;
      try {
        if (name === "ActionSheet") {
          // the real component (not a lazy proxy): the long-press sheet is located by element identity
          var sheetModule = M.findByProps("ActionSheet");
          value = sheetModule && sheetModule.ActionSheet;
        } else {
          var bunny = resolveBunny();
          var components = bunny && bunny.metro && bunny.metro.common && bunny.metro.common.components;
          value = components ? components[name] : undefined;
          if (value == null) {
            var holder = M.findByProps(name);
            value = holder && holder[name];
          }
        }
      } catch (e) { value = undefined; }
      if (value != null) designCache[name] = value;
      return value;
    }
  });

  // --- Discord actions ---
  var actions = {
    ActionSheetActionCreators: lazyModule(function () { return M.findByProps("openLazy", "hideActionSheet"); }),
    AlertActionCreators: lazyModule(function () { return M.findByProps("openAlert", "dismissAlert"); }),
    ToastActionCreators: {
      open: function (key, options) { V.ui.toasts.showToast(String(options && options.text)); }
    }
  };

  var api = {
    cleanup: function () {
      for (var i = 0; i < arguments.length; i++) cleanups.push(arguments[i]);
    },
    jsonStorage: settingsApi,
    plugin: {
      manifest: { id: __PLUGIN_ID, version: __PLUGIN_VERSION },
      startedLate: false,
      reportError: function (error) {
        logError(error);
        var now = Date.now();
        if (now - lastToast > 15000) {
          lastToast = now;
          try { V.ui.toasts.showToast("Local Timestamp Editor: " + String((error && error.message) || error)); } catch (e) {}
        }
      }
    }
  };

  return {
    patcher: patcher,
    modules: { finders: finders },
    jsonStorage: jsonStorage,
    plugins: { utils: { formatVersion: function (version) { return version == null ? "" : String(version); } } },
    react: reactApi,
    externals: {
      ReactNativeClipboard: {
        get Clipboard() { return common.clipboard || (common.ReactNative && common.ReactNative.Clipboard); }
      }
    },
    discord: {
      actions: actions,
      common: {
        logger: { Logger: Logger },
        flux: { get Dispatcher() { return common.FluxDispatcher; } }
      },
      design: { Design: Design }
    },
    __api: api,
    __initSettings: initSettings,
    __cleanups: cleanups,
    __logError: logError
  };
})(vendetta);
var plugin = function (options) { return options; };
function __legacyInstance(options) {
  var api = revenge.__api;
  var React = revenge.react.React;
  revenge.__initSettings(options.jsonStorage && options.jsonStorage.default);
  return {
    onLoad: function () {
      return Promise.resolve(options.start(api));
    },
    onUnload: function () {
      var pending = revenge.__cleanups.splice(0).reverse();
      for (var i = 0; i < pending.length; i++) {
        try { if (typeof pending[i] === "function") pending[i](); } catch (e) { revenge.__logError("cleanup failed", e); }
      }
      try { options.stop(); } catch (e) { revenge.__logError("stop failed", e); }
    },
    settings: function LocalTimestampEditorSettings() {
      var RN = (vendetta.metro && vendetta.metro.common && vendetta.metro.common.ReactNative) || {};
      var inner = React.createElement(options.SettingsComponent, { api: api });
      return RN.ScrollView
        ? React.createElement(RN.ScrollView, { style: { flex: 1 }, contentContainerStyle: { padding: 16, paddingBottom: 48 } }, inner)
        : inner;
    }
  };
}
