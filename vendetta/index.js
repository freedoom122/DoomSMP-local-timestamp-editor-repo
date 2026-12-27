(function() {
    "use strict";
    // ---------------------------------------------------------------------------
    // Compatibility layer: exposes the Revenge-Next plugin API that the tested core
    // expects (`revenge`, `plugin`, `api`) on top of the legacy Vendetta-style API
    // (`vendetta`) that legacy Revenge hands to plugins.
    // ---------------------------------------------------------------------------
    var __PLUGIN_ID = "dev.local-timestamp-editor.plugin";
    var __PLUGIN_VERSION = "1.2.8";
    var revenge = function(V) {
        var M = V && V.metro || {};
        var common = M.common || {};
        var React = common.React;
        var cleanups = [];
        var lastToast = 0;
        var TAG = "[LocalTimestampEditor]";
        function resolveBunny() {
            try {
                if (typeof window !== "undefined" && window.bunny) return window.bunny;
            } catch (e) {}
            try {
                if (typeof globalThis !== "undefined" && globalThis.bunny) return globalThis.bunny;
            } catch (e) {}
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
                get: function get(_, key) {
                    var target = resolve();
                    if (target == null) return undefined;
                    var value = target[key];
                    return typeof value === "function" ? value.bind(target) : value;
                }
            });
        }
        // --- patcher: Revenge signature (object, key, hook) on top of spitroast (key, object, callback) ---
        var patcher = {
            before: function before(obj, key, hook) {
                return V.patcher.before(key, obj, function(args) {
                    return hook.call(this, args, this);
                });
            },
            after: function after(obj, key, hook) {
                return V.patcher.after(key, obj, function(args, ret) {
                    return hook.call(this, args, ret, this);
                });
            },
            instead: function instead(obj, key, hook) {
                return V.patcher.instead(key, obj, function(args, original) {
                    return hook.call(this, args, original, this);
                });
            }
        };
        // --- module finders: withName(...) + getModules(...) on top of findByName ---
        var finders = {
            filters: {
                withName: function withName(name) {
                    return {
                        __lteName: name
                    };
                }
            },
            getModules: function getModules(filter, callback, options) {
                var name = filter && filter.__lteName;
                var wantNamespace = !!(options && options.returnNamespace);
                var delays = [
                    0,
                    3000,
                    10000,
                    30000
                ];
                var attempts = 0;
                var stopped = false;
                var timer = null;
                function attempt() {
                    timer = null;
                    if (stopped) return;
                    var found;
                    try {
                        found = M.findByName(name, !wantNamespace);
                    } catch (e) {
                        found = undefined;
                    }
                    if (found) {
                        try {
                            callback(found);
                        } catch (e) {
                            logError("module callback failed for " + name, e);
                        }
                        return;
                    }
                    attempts++;
                    if (attempts < delays.length) timer = setTimeout(attempt, delays[attempts]);
                }
                attempt();
                return function() {
                    stopped = true;
                    if (timer !== null) clearTimeout(timer);
                };
            }
        };
        // --- logger ---
        function Logger(tag) {
            var prefix = "[" + tag + "]";
            var self = this;
            [
                "log",
                "info",
                "warn",
                "error"
            ].forEach(function(level) {
                self[level] = function() {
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
            pluginStoragePathFor: function pluginStoragePathFor(id, file) {
                return id + "/" + file;
            },
            getJsonStorage: function getJsonStorage(path, options) {
                var key = "json:" + path;
                return {
                    get: function get() {
                        try {
                            var current = store[key];
                            return Promise.resolve(current === undefined ? clone(options && options.default) : clone(current));
                        } catch (e) {
                            return Promise.reject(e);
                        }
                    },
                    set: function set(value, replace) {
                        try {
                            var next = clone(value);
                            if (!replace && next && typeof next === "object" && store[key] && typeof store[key] === "object") {
                                next = Object.assign({}, clone(store[key]), next);
                            }
                            store[key] = next;
                            return Promise.resolve();
                        } catch (e) {
                            return Promise.reject(e);
                        }
                    }
                };
            }
        };
        // --- settings storage (api.jsonStorage): cache + use() hook + set(partial) ---
        var settingsState = {};
        function initSettings(defaults) {
            var saved = {};
            try {
                saved = clone(store.settings) || {};
            } catch (e) {
                saved = {};
            }
            settingsState = Object.assign({}, clone(defaults) || {}, saved);
        }
        var subscribers = [];
        var settingsApi = {
            get cache () {
                return settingsState;
            },
            use: function use() {
                var pair = React.useState(0);
                var bump = pair[1];
                React.useEffect(function() {
                    var listener = function listener() {
                        bump(function(n) {
                            return n + 1;
                        });
                    };
                    subscribers.push(listener);
                    return function() {
                        var i = subscribers.indexOf(listener);
                        if (i >= 0) subscribers.splice(i, 1);
                    };
                }, []);
                return settingsState;
            },
            set: function set(partial) {
                try {
                    settingsState = Object.assign({}, settingsState, clone(partial));
                    try {
                        store.settings = clone(settingsState);
                    } catch (e) {
                        logError("could not persist settings", e);
                    }
                    subscribers.slice().forEach(function(listener) {
                        try {
                            listener();
                        } catch (e) {}
                    });
                    return Promise.resolve();
                } catch (e) {
                    return Promise.reject(e);
                }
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
            return React.createElement(type, key === undefined ? props : Object.assign({}, props, {
                key: key
            }));
        }
        var fallbackRuntime = {
            Fragment: React && React.Fragment,
            jsx: createWithKey,
            jsxs: createWithKey
        };
        var reactApi = {
            React: React,
            get ReactJSXRuntime () {
                return findRuntime() || fallbackRuntime;
            }
        };
        // --- Discord design components ---
        var designCache = {};
        var Design = new Proxy({}, {
            get: function get(_, name) {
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
                } catch (e) {
                    value = undefined;
                }
                if (value != null) designCache[name] = value;
                return value;
            }
        });
        // --- Discord actions ---
        var actions = {
            ActionSheetActionCreators: lazyModule(function() {
                return M.findByProps("openLazy", "hideActionSheet");
            }),
            AlertActionCreators: lazyModule(function() {
                return M.findByProps("openAlert", "dismissAlert");
            }),
            ToastActionCreators: {
                open: function open(key, options) {
                    V.ui.toasts.showToast(String(options && options.text));
                }
            }
        };
        var api = {
            cleanup: function cleanup() {
                for(var i = 0; i < arguments.length; i++)cleanups.push(arguments[i]);
            },
            jsonStorage: settingsApi,
            plugin: {
                manifest: {
                    id: __PLUGIN_ID,
                    version: __PLUGIN_VERSION
                },
                startedLate: false,
                reportError: function reportError(error) {
                    logError(error);
                    var now = Date.now();
                    if (now - lastToast > 15000) {
                        lastToast = now;
                        try {
                            V.ui.toasts.showToast("Local Timestamp Editor: " + String(error && error.message || error));
                        } catch (e) {}
                    }
                }
            }
        };
        return {
            patcher: patcher,
            modules: {
                finders: finders
            },
            jsonStorage: jsonStorage,
            plugins: {
                utils: {
                    formatVersion: function formatVersion(version) {
                        return version == null ? "" : String(version);
                    }
                }
            },
            react: reactApi,
            externals: {
                ReactNativeClipboard: {
                    get Clipboard () {
                        return common.clipboard || common.ReactNative && common.ReactNative.Clipboard;
                    }
                }
            },
            discord: {
                actions: actions,
                common: {
                    logger: {
                        Logger: Logger
                    },
                    flux: {
                        get Dispatcher () {
                            return common.FluxDispatcher;
                        }
                    }
                },
                design: {
                    Design: Design
                }
            },
            __api: api,
            __initSettings: initSettings,
            __cleanups: cleanups,
            __logError: logError
        };
    }(vendetta);
    var plugin = function plugin(options) {
        return options;
    };
    function __legacyInstance(options) {
        var api = revenge.__api;
        var React = revenge.react.React;
        revenge.__initSettings(options.jsonStorage && options.jsonStorage.default);
        return {
            onLoad: function onLoad() {
                return Promise.resolve(options.start(api));
            },
            onUnload: function onUnload() {
                var pending = revenge.__cleanups.splice(0).reverse();
                for(var i = 0; i < pending.length; i++){
                    try {
                        if (typeof pending[i] === "function") pending[i]();
                    } catch (e) {
                        revenge.__logError("cleanup failed", e);
                    }
                }
                try {
                    options.stop();
                } catch (e) {
                    revenge.__logError("stop failed", e);
                }
            },
            settings: function LocalTimestampEditorSettings() {
                var RN = vendetta.metro && vendetta.metro.common && vendetta.metro.common.ReactNative || {};
                var inner = React.createElement(options.SettingsComponent, {
                    api: api
                });
                return RN.ScrollView ? React.createElement(RN.ScrollView, {
                    style: {
                        flex: 1
                    },
                    contentContainerStyle: {
                        padding: 16,
                        paddingBottom: 48
                    }
                }, inner) : inner;
            }
        };
    }
    var __core = function() {
        "use strict";
        var __create = Object.create;
        var __defProp = Object.defineProperty;
        var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
        var __getOwnPropNames = Object.getOwnPropertyNames;
        var __getProtoOf = Object.getPrototypeOf;
        var __hasOwnProp = Object.prototype.hasOwnProperty;
        var __commonJS = function __commonJS(cb, mod) {
            return function __require() {
                return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = {
                    exports: {}
                }).exports, mod), mod.exports;
            };
        };
        var __lazy = function __lazy(resolve) {
            return new Proxy({}, {
                get: function get(_, key) {
                    var target = resolve();
                    return key === "default" ? target : target?.[key];
                },
                has: function has(_, key) {
                    return key === "default" || key in Object(resolve());
                }
            });
        };
        var __copyProps = function __copyProps(to, from, except, desc) {
            if (from && typeof from === "object" || typeof from === "function") {
                var _loop = function _loop(key) {
                    if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
                        get: function get() {
                            return from[key];
                        },
                        enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
                    });
                };
                for (var key of __getOwnPropNames(from))_loop(key);
            }
            return to;
        };
        var __toESM = function __toESM(mod, isNodeMode, target) {
            return target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(// file that has been converted to a CommonJS file using a Babel-
            // compatible transform (i.e. "__esModule" has not been set), then set
            // "default" to the CommonJS "module.exports" for node compatibility.
            isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", {
                value: mod,
                enumerable: true
            }) : target, mod);
        };
        // revenge:revenge:@revenge-mod/discord/actions
        var require_actions = __commonJS({
            "revenge:revenge:@revenge-mod/discord/actions" (exports, module) {
                module.exports = revenge.discord.actions;
            }
        });
        // revenge:revenge:@revenge-mod/discord/common/logger
        var require_logger = __commonJS({
            "revenge:revenge:@revenge-mod/discord/common/logger" (exports, module) {
                module.exports = revenge.discord.common.logger;
            }
        });
        // revenge:revenge:@revenge-mod/json-storage
        var require_json_storage = __commonJS({
            "revenge:revenge:@revenge-mod/json-storage" (exports, module) {
                module.exports = revenge.jsonStorage;
            }
        });
        // revenge:revenge:@revenge-mod/plugins/utils
        var require_utils = __commonJS({
            "revenge:revenge:@revenge-mod/plugins/utils" (exports, module) {
                module.exports = revenge.plugins.utils;
            }
        });
        // revenge:revenge:@revenge-mod/modules/finders
        var require_finders = __commonJS({
            "revenge:revenge:@revenge-mod/modules/finders" (exports, module) {
                module.exports = revenge.modules.finders;
            }
        });
        // revenge:revenge:@revenge-mod/modules/finders/filters
        var require_filters = __commonJS({
            "revenge:revenge:@revenge-mod/modules/finders/filters" (exports, module) {
                module.exports = revenge.modules.finders.filters;
            }
        });
        // revenge:revenge:@revenge-mod/patcher
        var require_patcher = __commonJS({
            "revenge:revenge:@revenge-mod/patcher" (exports, module) {
                module.exports = revenge.patcher;
            }
        });
        // revenge:revenge:@revenge-mod/react
        var require_react = __commonJS({
            "revenge:revenge:@revenge-mod/react" (exports, module) {
                module.exports = revenge.react;
            }
        });
        // revenge:revenge:@revenge-mod/discord/design
        var require_design = __commonJS({
            "revenge:revenge:@revenge-mod/discord/design" (exports, module) {
                module.exports = revenge.discord.design;
            }
        });
        // revenge:revenge:react
        var require_revenge_react = __commonJS({
            "revenge:revenge:react" (exports, module) {
                module.exports = revenge.react.React;
            }
        });
        // revenge:revenge:react/jsx-runtime
        var require_jsx_runtime = __commonJS({
            "revenge:revenge:react/jsx-runtime" (exports, module) {
                module.exports = revenge.react.ReactJSXRuntime;
            }
        });
        // revenge:revenge:@revenge-mod/externals/react-native-clipboard
        var require_react_native_clipboard = __commonJS({
            "revenge:revenge:@revenge-mod/externals/react-native-clipboard" (exports, module) {
                module.exports = revenge.externals.ReactNativeClipboard;
            }
        });
        // plugins/local-timestamp-editor/js/index.tsx
        var import_actions4 = __lazy(function() {
            return revenge.discord.actions;
        });
        var import_logger = __lazy(function() {
            return revenge.discord.common.logger;
        });
        var import_json_storage = __lazy(function() {
            return revenge.jsonStorage;
        });
        var import_utils = __lazy(function() {
            return revenge.plugins.utils;
        });
        // plugins/local-timestamp-editor/js/bind.ts
        var import_finders = __lazy(function() {
            return revenge.modules.finders;
        });
        var import_filters = __lazy(function() {
            return revenge.modules.finders.filters;
        });
        var import_patcher = __lazy(function() {
            return revenge.patcher;
        });
        var import_react = __lazy(function() {
            return revenge.react;
        });
        // plugins/local-timestamp-editor/js/guards.ts
        function isRecord(value) {
            return typeof value === "object" && value !== null && !Array.isArray(value);
        }
        function isSnowflake(value) {
            return typeof value === "string" && /^[1-9]\d{0,19}$/.test(value);
        }
        function describeError(error) {
            if (error instanceof Error) return error.message;
            return String(error);
        }
        // plugins/local-timestamp-editor/js/time.ts
        var deviceOffsets = function deviceOffsets(instant) {
            return -new Date(instant).getTimezoneOffset() * 6e4;
        };
        var DayMs = 864e5;
        var MinuteMs = 6e4;
        var MinEpochMs = -621355968e5;
        var MaxEpochMs = 253402300799999;
        var MonthNames = [
            "January",
            "February",
            "March",
            "April",
            "May",
            "June",
            "July",
            "August",
            "September",
            "October",
            "November",
            "December"
        ];
        function isInteger(value) {
            return typeof value === "number" && Number.isInteger(value);
        }
        function pad2(value) {
            return value < 10 ? `0${value}` : String(value);
        }
        function daysInMonth(year, month) {
            return new Date(Date.UTC(year, month, 0)).getUTCDate();
        }
        function validateWallClock(clock) {
            if (!isInteger(clock.year) || clock.year < 1e3 || clock.year > 9999) return "The year must be between 1000 and 9999.";
            if (!isInteger(clock.month) || clock.month < 1 || clock.month > 12) return "The month must be between 1 and 12.";
            var lastDay = daysInMonth(clock.year, clock.month);
            if (!isInteger(clock.day) || clock.day < 1 || clock.day > lastDay) return `${MonthNames[clock.month - 1]} ${clock.year} has ${lastDay} days.`;
            if (!isInteger(clock.hour) || clock.hour < 0 || clock.hour > 23) return "The hour must be between 0 and 23.";
            if (!isInteger(clock.minute) || clock.minute < 0 || clock.minute > 59) return "The minute must be between 0 and 59.";
        }
        function isValidEpochMs(value) {
            return isInteger(value) && value >= MinEpochMs && value <= MaxEpochMs;
        }
        function describeClock(clock) {
            return `${MonthNames[clock.month - 1]} ${clock.day}, ${clock.year} at ${pad2(clock.hour)}:${pad2(clock.minute)}`;
        }
        function wallClockAt(instant, offsets = deviceOffsets) {
            var shifted = new Date(instant + offsets(instant));
            return {
                year: shifted.getUTCFullYear(),
                month: shifted.getUTCMonth() + 1,
                day: shifted.getUTCDate(),
                hour: shifted.getUTCHours(),
                minute: shifted.getUTCMinutes()
            };
        }
        function sameWallClock(a, b) {
            return a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour && a.minute === b.minute;
        }
        function sameCalendarDay(a, b) {
            return a.year === b.year && a.month === b.month && a.day === b.day;
        }
        function resolveWallClock(clock, offsets = deviceOffsets) {
            var invalid = validateWallClock(clock);
            if (invalid) return {
                kind: "invalid",
                reason: invalid
            };
            var guess = Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute);
            var candidates = /* @__PURE__ */ new Set([
                offsets(guess - DayMs),
                offsets(guess),
                offsets(guess + DayMs)
            ]);
            var instants = [];
            for (var offset of candidates){
                var instant = guess - offset;
                if (sameWallClock(wallClockAt(instant, offsets), clock) && !instants.includes(instant)) instants.push(instant);
            }
            if (instants.length === 0) return {
                kind: "nonexistent",
                reason: `${pad2(clock.hour)}:${pad2(clock.minute)} on ${MonthNames[clock.month - 1]} ${clock.day}, ${clock.year} does not occur in this time zone because the clock moved forward. Pick a different time.`
            };
            if (instants.length === 1) return {
                kind: "exact",
                ms: instants[0]
            };
            instants.sort(function(a, b) {
                return a - b;
            });
            return {
                kind: "ambiguous",
                earlierMs: instants[0],
                laterMs: instants[instants.length - 1]
            };
        }
        function instantForWallClock(clock, choice, offsets = deviceOffsets) {
            var resolution = resolveWallClock(clock, offsets);
            if (resolution.kind === "exact") return resolution.ms;
            if (resolution.kind !== "ambiguous") return void 0;
            return choice === "later" ? resolution.laterMs : resolution.earlierMs;
        }
        function offsetLabel(instant, offsets = deviceOffsets) {
            var totalMinutes = Math.round(offsets(instant) / MinuteMs);
            var sign = totalMinutes < 0 ? "-" : "+";
            var absolute = Math.abs(totalMinutes);
            var hours = Math.floor(absolute / 60);
            var minutes = absolute % 60;
            return minutes === 0 ? `GMT${sign}${hours}` : `GMT${sign}${hours}:${pad2(minutes)}`;
        }
        function deviceTimeZone() {
            try {
                return Intl.DateTimeFormat().resolvedOptions().timeZone || "local time";
            } catch  {
                return "local time";
            }
        }
        function parseDateInput(text) {
            var match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text.trim());
            if (!match) return "Use the YYYY-MM-DD format, for example 2024-01-01.";
            var clock = {
                year: Number(match[1]),
                month: Number(match[2]),
                day: Number(match[3]),
                hour: 0,
                minute: 0
            };
            return validateWallClock(clock) ?? clock;
        }
        function parseTimeInput(text) {
            var value = text.trim();
            var twelveHour = /^(\d{1,2}):(\d{2})\s*([ap])\.?m\.?$/i.exec(value);
            if (twelveHour) {
                var hour12 = Number(twelveHour[1]);
                var minute2 = Number(twelveHour[2]);
                if (hour12 < 1 || hour12 > 12) return "The hour must be between 1 and 12.";
                if (minute2 > 59) return "The minute must be between 0 and 59.";
                return {
                    hour: hour12 % 12 + (twelveHour[3].toLowerCase() === "p" ? 12 : 0),
                    minute: minute2
                };
            }
            var twentyFourHour = /^(\d{1,2}):(\d{2})$/.exec(value);
            if (!twentyFourHour) return "Use the HH:MM format, for example 22:40 or 10:40 PM.";
            var hour = Number(twentyFourHour[1]);
            var minute = Number(twentyFourHour[2]);
            if (hour > 23) return "The hour must be between 0 and 23.";
            if (minute > 59) return "The minute must be between 0 and 59.";
            return {
                hour,
                minute
            };
        }
        function draftForWallClock(clock) {
            return {
                date: `${clock.year}-${pad2(clock.month)}-${pad2(clock.day)}`,
                time: `${pad2(clock.hour)}:${pad2(clock.minute)}`
            };
        }
        function anchorFor(clock, offsets) {
            return instantForWallClock(clock, void 0, offsets) ?? Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute);
        }
        function addMinutes(clock, minutes, offsets = deviceOffsets) {
            var resolved = instantForWallClock(clock, void 0, offsets);
            if (resolved === void 0) {
                var shifted = new Date(Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute) + minutes * MinuteMs);
                return {
                    year: shifted.getUTCFullYear(),
                    month: shifted.getUTCMonth() + 1,
                    day: shifted.getUTCDate(),
                    hour: shifted.getUTCHours(),
                    minute: shifted.getUTCMinutes()
                };
            }
            return wallClockAt(resolved + minutes * MinuteMs, offsets);
        }
        function toIsoString(instant) {
            return new Date(instant).toISOString();
        }
        // plugins/local-timestamp-editor/js/render.ts
        var MessageRowType = 1;
        var DisplayCopyCacheLimit = 512;
        function createRenderStats() {
            return {
                rowOverrides: 0,
                propsOverrides: 0,
                listReorders: 0,
                skipped: 0,
                failures: 0
            };
        }
        var IsoTimestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
        function isIsoTimestamp(value) {
            return typeof value === "string" && value.length <= 40 && IsoTimestampPattern.test(value);
        }
        function readInstantMs(value) {
            try {
                if (value === null || value === void 0) return void 0;
                var ms;
                if (typeof value === "string") ms = isIsoTimestamp(value) ? Date.parse(value) : Number.NaN;
                else if (typeof value === "number") ms = value;
                else if (value instanceof Date) ms = value.getTime();
                else if (typeof value === "object" && typeof value.valueOf === "function") ms = value.valueOf();
                return typeof ms === "number" && Number.isFinite(ms) && ms >= MinEpochMs && ms <= MaxEpochMs ? ms : void 0;
            } catch (error) {
                return void 0;
            }
        }
        function snowflakeMs(id) {
            if (!isSnowflake(id)) return void 0;
            var ms = Math.floor(Number(id) / 4194304) + 14200704e5;
            return Number.isFinite(ms) && ms >= MinEpochMs && ms <= MaxEpochMs ? ms : void 0;
        }
        function messageInstantMs(message) {
            return readInstantMs(message.timestamp) ?? snowflakeMs(message.id);
        }
        function describeType(value) {
            if (value === null) return "null";
            if (typeof value !== "object") return typeof value;
            return value instanceof Date ? "Date" : value.constructor && value.constructor.name || "object";
        }
        function convertTimestamp(original, ms) {
            try {
                if (original && typeof original === "object" && typeof original.clone === "function" && typeof original.add === "function" && typeof original.valueOf === "function") {
                    var current = original.valueOf();
                    if (typeof current === "number" && Number.isFinite(current)) {
                        var moved = original.clone().add(ms - current, "milliseconds");
                        if (moved && moved.valueOf() === ms) return moved;
                    }
                }
                if (original instanceof Date) return new Date(ms);
                if (typeof original === "number") return ms;
                if (typeof original === "string") return toIsoString(ms);
            } catch (error) {}
            return void 0;
        }
        function withTimestamp(message, timestamp) {
            var descriptors = Object.getOwnPropertyDescriptors(message);
            descriptors.timestamp = {
                value: timestamp,
                writable: true,
                enumerable: true,
                configurable: true
            };
            return Object.create(Object.getPrototypeOf(message), descriptors);
        }
        var messageCopies = /* @__PURE__ */ new WeakMap();
        function copyWithInstant(message, instant, converted) {
            var hit = messageCopies.get(message);
            if (hit && hit.instant === instant) return hit.copy;
            var copy = withTimestamp(message, converted);
            messageCopies.set(message, {
                instant,
                copy
            });
            return copy;
        }
        var pendingRefresh = /* @__PURE__ */ new Set();
        var guildByChannel = /* @__PURE__ */ new Map();
        var menuDiag = {
            hookFound: false,
            opened: 0,
            added: 0,
            note: ""
        };
        function noteMenu(note) {
            menuDiag.note = note;
        }
        function findRecord(source, channelId, messageId) {
            if (!isSnowflake(messageId)) return void 0;
            if (isSnowflake(channelId)) return source.lookup(channelId, messageId);
            return typeof source.lookupById === "function" ? source.lookupById(messageId) : void 0;
        }
        function refreshMessage(channelId, messageId) {
            try {
                var dispatcher = revenge.discord.common.flux?.Dispatcher;
                if (!dispatcher || typeof dispatcher.dispatch !== "function") return false;
                if (pendingRefresh.size > 500) pendingRefresh.clear();
                pendingRefresh.add(messageId);
                dispatcher.dispatch({
                    type: "MESSAGE_UPDATE",
                    guildId: guildByChannel.get(channelId),
                    message: {
                        id: messageId,
                        channel_id: channelId
                    }
                });
                return true;
            } catch (error) {
                return false;
            }
        }
        function markRefreshed(row) {
            if (pendingRefresh.size === 0 || !isRecord(row) || row.type !== MessageRowType) return;
            var id = isRecord(row.message) ? row.message.id : void 0;
            if (typeof id === "string" && pendingRefresh.delete(id)) row.changeType = 2;
        }
        function swapInputMessage(input, source, stats, settings) {
            if (!source.hasAny() || !isRecord(input)) return void 0;
            var message = input.message;
            if (!isRecord(message) || !isSnowflake(message.id)) return void 0;
            var channelId = channelIdOf(message, input.channelId ?? input.channel_id);
            var record = findRecord(source, channelId, message.id);
            if (!record) return void 0;
            var instant = effectiveTimestampMs(record, settings);
            if (readInstantMs(message.timestamp) === instant) return void 0;
            var converted = convertTimestamp(message.timestamp, instant);
            if (converted === void 0) {
                stats.skipped++;
                return void 0;
            }
            input.message = copyWithInstant(message, instant, converted);
            stats.rowOverrides++;
            return message;
        }
        function overrideObjectMessage(args, props, nested, source, stats, settings) {
            var original = nested.timestamp;
            if (original === null || typeof original !== "object") {
                if (typeof original === "string") stats.skipped++;
                return args;
            }
            var channelId = channelIdOf(nested, props.channelId ?? props.channel_id);
            var record = findRecord(source, channelId, nested.id);
            if (!record) return args;
            var instant = effectiveTimestampMs(record, settings);
            if (readInstantMs(original) === instant) return args;
            var converted = convertTimestamp(original, instant);
            if (converted === void 0) {
                stats.skipped++;
                return args;
            }
            try {
                args[1] = {
                    ...props,
                    message: copyWithInstant(nested, instant, converted)
                };
                stats.propsOverrides++;
            } catch (error) {
                noteFailure(stats, error);
            }
            return args;
        }
        function noteFailure(stats, error) {
            stats.failures++;
            stats.lastFailure = describeError(error);
        }
        function effectiveTimestampMs(record, settings = DefaultSettings) {
            if (!settings.keepSavedWallClock) return record.customTimestampMs;
            var resolution = resolveWallClock(record.wallClock);
            if (resolution.kind === "exact") return resolution.ms;
            if (resolution.kind === "ambiguous") return record.ambiguous === "later" ? resolution.laterMs : resolution.earlierMs;
            return record.customTimestampMs;
        }
        function overrideInstantIso(record, settings = DefaultSettings) {
            return toIsoString(effectiveTimestampMs(record, settings));
        }
        function channelIdOf(message, fallback) {
            if (isSnowflake(message.channelId)) return message.channelId;
            if (isSnowflake(message.channel_id)) return message.channel_id;
            return fallback;
        }
        function applyMessageOverride(holder, message, fallbackChannelId, source, stats, settings) {
            if (!isIsoTimestamp(message.timestamp)) return false;
            var record = source.lookup(channelIdOf(message, fallbackChannelId), message.id);
            if (!record) return false;
            var iso = overrideInstantIso(record, settings);
            if (message.timestamp === iso) return false;
            try {
                holder.message = {
                    ...message,
                    timestamp: iso
                };
                stats.rowOverrides++;
                return true;
            } catch (error) {
                noteFailure(stats, error);
                return false;
            }
        }
        function applyRowOverride(row, source, stats, settings) {
            if (!source.hasAny() || !isRecord(row) || row.type !== MessageRowType) return false;
            var changed = false;
            if (isRecord(row.message)) changed = applyMessageOverride(row, row.message, row.channelId, source, stats, settings);
            var content = row.content;
            if (Array.isArray(content)) {
                for (var child of content){
                    if (!isRecord(child) || child.type !== MessageRowType) continue;
                    if (!isRecord(child.message)) continue;
                    if (applyMessageOverride(child, child.message, child.channelId ?? child.channel_id ?? row.channelId ?? row.channel_id, source, stats, settings)) changed = true;
                }
            }
            return changed;
        }
        function createDisplayCopyCache() {
            var entries = /* @__PURE__ */ new Map();
            return {
                message (key, iso, source) {
                    var existing = entries.get(key);
                    if (existing && existing.iso === iso) return existing.copy;
                    var copy = {
                        ...source,
                        timestamp: iso
                    };
                    if (entries.size >= DisplayCopyCacheLimit) entries.clear();
                    entries.set(key, {
                        iso,
                        copy
                    });
                    return copy;
                },
                clear () {
                    entries.clear();
                }
            };
        }
        function placedRow(item, index, source, settings) {
            if (!isRecord(item) || item.type !== MessageRowType) return void 0;
            var message = item.message;
            if (!isRecord(message) || !isSnowflake(message.id)) return void 0;
            var channelId = channelIdOf(message, item.channelId);
            var record = findRecord(source, channelId, message.id);
            var instant = record ? effectiveTimestampMs(record, settings) : messageInstantMs(message) ?? Number.NaN;
            if (!Number.isFinite(instant)) return void 0;
            return {
                index,
                channelId: isSnowflake(channelId) ? channelId : "",
                instant,
                overridden: record !== void 0
            };
        }
        function listDirection(group) {
            var ascending = 0;
            var descending = 0;
            var previous;
            for (var row of group){
                if (row.overridden) continue;
                if (previous !== void 0 && row.instant !== previous) {
                    if (row.instant > previous) ascending++;
                    else descending++;
                }
                previous = row.instant;
            }
            if (ascending === descending) return 0;
            return ascending > descending ? 1 : -1;
        }
        function reorderRowList(rows, source, settings) {
            var _loop = function _loop(movable) {
                if (movable.length < 2 || !movable.some(function(row) {
                    return row.overridden;
                })) return "continue";
                var direction = listDirection(movable);
                if (direction === 0) return "continue";
                var ordered = [
                    ...movable
                ].sort(function(a, b) {
                    return direction * (a.instant - b.instant) || a.index - b.index;
                });
                if (ordered.every(function(row, position) {
                    return row.index === movable[position].index;
                })) return "continue";
                output ?? (output = [
                    ...rows
                ]);
                for(var position = 0; position < movable.length; position++)output[movable[position].index] = rows[ordered[position].index];
            };
            if (!source.hasAny() || !Array.isArray(rows) || rows.length < 2) return void 0;
            var byChannel = /* @__PURE__ */ new Map();
            for(var index = 0; index < rows.length; index++){
                var placed = placedRow(rows[index], index, source, settings);
                if (!placed) continue;
                var group = byChannel.get(placed.channelId);
                if (group) group.push(placed);
                else byChannel.set(placed.channelId, [
                    placed
                ]);
            }
            var output;
            for (var movable of byChannel.values())_loop(movable);
            return output;
        }
        function overrideListArgs(args, source, stats, settings) {
            if (!source.hasAny()) return args;
            var props = args[1];
            if (!isRecord(props)) return args;
            try {
                var reordered = reorderRowList(props.data, source, settings);
                if (!reordered) return args;
                args[1] = {
                    ...props,
                    data: reordered
                };
                stats.listReorders++;
            } catch (error) {
                noteFailure(stats, error);
            }
            return args;
        }
        function overrideJsxArgs(args, source, cache, stats, settings) {
            if (!source.hasAny()) return args;
            var props = args[1];
            if (!isRecord(props)) return args;
            var nested = props.message;
            if (isRecord(nested) && typeof nested.id === "string") {
                if (!isIsoTimestamp(nested.timestamp)) return overrideObjectMessage(args, props, nested, source, stats, settings);
                var channelId = channelIdOf(nested, props.channelId ?? props.channel_id);
                if (!isSnowflake(channelId)) return args;
                var record = source.lookup(channelId, nested.id);
                if (!record) return args;
                var iso = overrideInstantIso(record, settings);
                if (nested.timestamp === iso) return args;
                try {
                    args[1] = {
                        ...props,
                        message: cache.message(`${String(channelId)}:${nested.id}`, iso, nested)
                    };
                    stats.propsOverrides++;
                } catch (error) {
                    noteFailure(stats, error);
                }
                return args;
            }
            if (typeof props.id === "string") {
                if (!isIsoTimestamp(props.timestamp)) {
                    if (typeof props.timestamp === "string") stats.skipped++;
                    return args;
                }
                var channelId1 = isSnowflake(props.channelId) ? props.channelId : isSnowflake(props.channel_id) ? props.channel_id : props.channel?.id;
                if (!isSnowflake(channelId1)) return args;
                var record1 = source.lookup(channelId1, props.id);
                if (!record1) return args;
                var iso1 = overrideInstantIso(record1, settings);
                if (props.timestamp === iso1) return args;
                try {
                    args[1] = {
                        ...props,
                        timestamp: iso1
                    };
                    stats.propsOverrides++;
                } catch (error) {
                    noteFailure(stats, error);
                }
            }
            return args;
        }
        // plugins/local-timestamp-editor/js/bind.ts
        function bindDisplayOverrides(options) {
            var cleanups = [];
            var cache = createDisplayCopyCache();
            var propsHooks = 0;
            var released = false;
            var handle = {
                rowPatched: false,
                get propsHooks () {
                    return propsHooks;
                },
                release () {
                    released = true;
                    for (var cleanup of cleanups.splice(0)){
                        try {
                            cleanup();
                        } catch (error) {
                            options.onError("Failed to remove a display patch", error);
                        }
                    }
                    cache.clear();
                }
            };
            function register(label, bind) {
                if (released) return false;
                try {
                    var cleanup = bind();
                    if (typeof cleanup === "function") cleanups.push(cleanup);
                    return true;
                } catch (error) {
                    options.onError(`Failed to register ${label}`, error);
                    return false;
                }
            }
            register("the message row hook", function() {
                return (0, import_finders.getModules)((0, import_filters.withName)("RowManager"), function(module) {
                    var prototype = module?.prototype;
                    if (!prototype || typeof prototype.generate !== "function") return;
                    var rowOk = register("the message row override", function() {
                        return (0, import_patcher.instead)(prototype, "generate", function(args, original, self) {
                            var input = args[0];
                            var restore;
                            try {
                                if (options.rowStrategyEnabled()) restore = swapInputMessage(input, options.source, options.stats, options.settings());
                            } catch (error) {
                                restore = void 0;
                                options.onError("Failed to apply a timestamp override before building a message row", error);
                            }
                            var receiver = self !== void 0 ? self : this;
                            var row;
                            try {
                                row = Reflect.apply(original, receiver, args);
                            } catch (error) {
                                if (restore === void 0) throw error;
                                input.message = restore;
                                restore = void 0;
                                options.onError("Discord could not build a row with the new timestamp, so the original is shown", error);
                                row = Reflect.apply(original, receiver, args);
                            } finally{
                                if (restore !== void 0) {
                                    try {
                                        input.message = restore;
                                    } catch (error) {}
                                }
                            }
                            try {
                                if (options.rowStrategyEnabled()) {
                                    applyRowOverride(row, options.source, options.stats, options.settings());
                                    markRefreshed(row);
                                }
                            } catch (error) {
                                options.onError("Failed to apply a timestamp override to a message row", error);
                            }
                            return row;
                        });
                    });
                    if (rowOk) handle.rowPatched = true;
                });
            });
            function patchProps(args) {
                try {
                    if (!options.propsStrategyEnabled()) return args;
                    var patched = overrideJsxArgs(args, options.source, cache, options.stats, options.settings());
                    if (!options.reorderEnabled()) return patched;
                    return overrideListArgs(patched, options.source, options.stats, options.settings());
                } catch (error) {
                    noteFailure(options.stats, error);
                    return args;
                }
            }
            var patchCreateElement = patchProps;
            var hooks = [
                [
                    "the jsx hook",
                    function() {
                        return (0, import_patcher.before)(import_react.ReactJSXRuntime, "jsx", patchProps);
                    }
                ],
                [
                    "the jsxs hook",
                    function() {
                        return (0, import_patcher.before)(import_react.ReactJSXRuntime, "jsxs", patchProps);
                    }
                ],
                [
                    "the createElement hook",
                    function() {
                        return (0, import_patcher.before)(import_react.React, "createElement", patchCreateElement);
                    }
                ]
            ];
            var hookTargets = [
                import_react.ReactJSXRuntime,
                import_react.ReactJSXRuntime,
                import_react.React
            ];
            var hookKeys = [
                "jsx",
                "jsxs",
                "createElement"
            ];
            hooks.forEach(function([label, bind], i) {
                var prev;
                try {
                    prev = hookTargets[i]?.[hookKeys[i]];
                } catch (e) {}
                if (register(label, bind)) {
                    var next;
                    try {
                        next = hookTargets[i]?.[hookKeys[i]];
                    } catch (e) {}
                    if (typeof next === "function" && next !== prev) propsHooks++;
                    else options.onError(label + " registered but did not replace its target function");
                }
            });
            return handle;
        }
        // plugins/local-timestamp-editor/js/context.ts
        var active;
        function setPluginContext(context) {
            active = context;
        }
        function pluginContext() {
            return active;
        }
        async function restoreOriginalTimestamp(context, channelId, messageId) {
            var removed = await context.store.remove(channelId, messageId);
            var failed = !removed && context.store.lookup(channelId, messageId) !== void 0;
            context.toast(removed ? "Original timestamp restored." : failed ? "The override could not be removed. Check the plugin error log." : "There was no override to remove.", removed ? "success" : failed ? "critical" : "default");
            return removed;
        }
        // plugins/local-timestamp-editor/js/menu.tsx
        var import_actions2 = __lazy(function() {
            return revenge.discord.actions;
        });
        var import_design2 = __lazy(function() {
            return revenge.discord.design;
        });
        var import_finders2 = __lazy(function() {
            return revenge.modules.finders;
        });
        var import_filters2 = __lazy(function() {
            return revenge.modules.finders.filters;
        });
        var import_patcher2 = __lazy(function() {
            return revenge.patcher;
        });
        // plugins/local-timestamp-editor/js/settings.ts
        var DefaultSettings = {
            preset: "client",
            pattern: "YYYY-MM-DD HH:mm",
            locale: "",
            keepSavedWallClock: true,
            applyToMessageRows: true,
            applyToPropsRenderingMessages: true,
            moveMessages: true
        };
        var PresetLabels = {
            client: "Client-style (Today at 10:40 PM)",
            full12: "Full date and time (12-hour)",
            full24: "Full date and time (24-hour)",
            relative: "Relative (3 years ago)",
            sortable: "Sortable (2024-01-01 22:40)",
            custom: "Custom pattern"
        };
        var FormatPresets = Object.keys(PresetLabels);
        function isFormatPreset(value) {
            return typeof value === "string" && Object.prototype.hasOwnProperty.call(PresetLabels, value);
        }
        function normaliseSettings(raw) {
            var preset = isFormatPreset(raw?.preset) ? raw.preset : DefaultSettings.preset;
            return {
                preset,
                pattern: typeof raw?.pattern === "string" && raw.pattern.trim() ? raw.pattern : DefaultSettings.pattern,
                locale: typeof raw?.locale === "string" ? raw.locale : DefaultSettings.locale,
                keepSavedWallClock: raw?.keepSavedWallClock !== false,
                applyToMessageRows: raw?.applyToMessageRows !== false,
                applyToPropsRenderingMessages: raw?.applyToPropsRenderingMessages !== false,
                moveMessages: raw?.moveMessages !== false
            };
        }
        // plugins/local-timestamp-editor/js/format.ts
        var SupportedTokens = [
            "YYYY",
            "YY",
            "MMMM",
            "MMM",
            "MM",
            "M",
            "DD",
            "D",
            "dddd",
            "ddd",
            "HH",
            "H",
            "hh",
            "h",
            "mm",
            "m",
            "ss",
            "A"
        ];
        var TokenPattern = /'([^']*)'|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|m|ss|A/g;
        var FormatterCacheLimit = 64;
        var formatterCache = /* @__PURE__ */ new Map();
        var relativeCache = /* @__PURE__ */ new Map();
        var MinuteMs2 = 6e4;
        var HourMs = 36e5;
        var DayMs2 = 864e5;
        function anchor(clock) {
            return new Date(Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute));
        }
        function anchorDay(clock) {
            return Date.UTC(clock.year, clock.month - 1, clock.day);
        }
        function previousCalendarDay(now) {
            var date = new Date(anchorDay(now) - DayMs2);
            return {
                year: date.getUTCFullYear(),
                month: date.getUTCMonth() + 1,
                day: date.getUTCDate(),
                hour: 0,
                minute: 0
            };
        }
        function formatter(locale, options) {
            var key = `${locale ?? ""}|${JSON.stringify(options)}`;
            var cached = formatterCache.get(key);
            if (cached) return cached;
            if (formatterCache.size >= FormatterCacheLimit) formatterCache.clear();
            var created = new Intl.DateTimeFormat(locale, {
                ...options,
                timeZone: "UTC"
            });
            formatterCache.set(key, created);
            return created;
        }
        function englishRelative(value, unit) {
            if (value === 0) return "now";
            var amount = Math.abs(value);
            var label = amount === 1 ? unit : `${unit}s`;
            return value < 0 ? `${amount} ${label} ago` : `in ${amount} ${label}`;
        }
        function relativeFormatter(locale) {
            var key = locale ?? "";
            var cached = relativeCache.get(key);
            if (cached) return cached;
            if (relativeCache.size >= FormatterCacheLimit) relativeCache.clear();
            var created;
            try {
                created = new Intl.RelativeTimeFormat(locale, {
                    numeric: "auto"
                });
            } catch  {
                created = {
                    format: englishRelative
                };
            }
            relativeCache.set(key, created);
            return created;
        }
        var localeCache = /* @__PURE__ */ new Map();
        function resolveLocale(value) {
            var text = typeof value === "string" ? value.trim() : "";
            if (!text) return void 0;
            var known = localeCache.get(text);
            if (known !== void 0) return known === "" ? void 0 : known;
            var resolved = "";
            try {
                new Intl.DateTimeFormat(text);
                resolved = text;
            } catch  {}
            if (localeCache.size >= FormatterCacheLimit) localeCache.clear();
            localeCache.set(text, resolved);
            return resolved === "" ? void 0 : resolved;
        }
        function localeError(value) {
            var text = typeof value === "string" ? value.trim() : "";
            if (!text) return void 0;
            return resolveLocale(text) ? void 0 : `"${text}" is not a valid locale. Use a tag such as en-US or de-DE.`;
        }
        function validatePattern(pattern) {
            if (!pattern.trim()) return "The pattern is empty.";
            var remainder = pattern.replace(TokenPattern, " ");
            var unknown = /[A-Za-z]+/.exec(remainder)?.[0];
            if (unknown) return `Unknown token "${unknown}". Supported tokens: ${SupportedTokens.join(", ")}.`;
        }
        function dayPeriod(locale, clock) {
            var parts = formatter(locale, {
                hour: "numeric",
                hour12: true
            }).formatToParts(anchor(clock));
            var labelled = parts.find(function(part) {
                return part.type === "dayPeriod";
            })?.value;
            if (labelled) return labelled;
            var words = parts.map(function(part) {
                return part.value;
            }).join("").replace(/[0-9\s:]/g, "");
            return words || (clock.hour < 12 ? "AM" : "PM");
        }
        function formatPattern(pattern, clock, locale) {
            var hour12 = clock.hour % 12 === 0 ? 12 : clock.hour % 12;
            return pattern.replace(TokenPattern, function(token, quoted) {
                if (quoted !== void 0) return quoted;
                switch(token){
                    case "YYYY":
                        return String(clock.year).padStart(4, "0");
                    case "YY":
                        return pad2(clock.year % 100);
                    case "MMMM":
                        return formatter(locale, {
                            month: "long"
                        }).format(anchor(clock));
                    case "MMM":
                        return formatter(locale, {
                            month: "short"
                        }).format(anchor(clock));
                    case "MM":
                        return pad2(clock.month);
                    case "M":
                        return String(clock.month);
                    case "DD":
                        return pad2(clock.day);
                    case "D":
                        return String(clock.day);
                    case "dddd":
                        return formatter(locale, {
                            weekday: "long"
                        }).format(anchor(clock));
                    case "ddd":
                        return formatter(locale, {
                            weekday: "short"
                        }).format(anchor(clock));
                    case "HH":
                        return pad2(clock.hour);
                    case "H":
                        return String(clock.hour);
                    case "hh":
                        return pad2(hour12);
                    case "h":
                        return String(hour12);
                    case "mm":
                        return pad2(clock.minute);
                    case "m":
                        return String(clock.minute);
                    case "ss":
                        return "00";
                    case "A":
                        return dayPeriod(locale, clock);
                    default:
                        return token;
                }
            });
        }
        function timeOf(locale, clock, hour12) {
            return formatter(locale, {
                hour: "numeric",
                minute: "2-digit",
                hour12
            }).format(anchor(clock));
        }
        function monthLong(locale, clock) {
            return formatter(locale, {
                month: "long"
            }).format(anchor(clock));
        }
        function longDate(locale, clock) {
            return `${monthLong(locale, clock)} ${clock.day}, ${clock.year}`;
        }
        function relativeText(locale, clock, now) {
            var delta = anchor(clock).getTime() - anchor(now).getTime();
            var absolute = Math.abs(delta);
            var sign = delta < 0 ? -1 : 1;
            var text = relativeFormatter(locale);
            if (absolute < MinuteMs2) return text.format(0, "second");
            if (absolute < HourMs) return text.format(sign * Math.round(absolute / MinuteMs2), "minute");
            if (absolute < DayMs2) return text.format(sign * Math.round(absolute / HourMs), "hour");
            if (absolute < 30 * DayMs2) return text.format(sign * Math.round(absolute / DayMs2), "day");
            if (absolute < 365 * DayMs2) return text.format(sign * Math.round(absolute / (30 * DayMs2)), "month");
            return text.format(sign * Math.round(absolute / (365 * DayMs2)), "year");
        }
        function activePattern(settings) {
            return validatePattern(settings.pattern) ? DefaultSettings.pattern : settings.pattern;
        }
        function formatClock({ clock, now, settings }) {
            var locale = resolveLocale(settings.locale);
            var preset = settings.preset;
            switch(preset){
                case "full12":
                    return `${longDate(locale, clock)} at ${timeOf(locale, clock, true)}`;
                case "full24":
                    return `${longDate(locale, clock)} at ${timeOf(locale, clock, false)}`;
                case "relative":
                    return relativeText(locale, clock, now);
                case "sortable":
                    return `${clock.year}-${pad2(clock.month)}-${pad2(clock.day)} ${pad2(clock.hour)}:${pad2(clock.minute)}`;
                case "custom":
                    return formatPattern(activePattern(settings), clock, locale);
                default:
                    {
                        var time = timeOf(locale, clock, void 0);
                        if (sameCalendarDay(clock, now)) return `Today at ${time}`;
                        if (sameCalendarDay(clock, previousCalendarDay(now))) return `Yesterday at ${time}`;
                        if (clock.year === now.year) return `${monthLong(locale, clock)} ${clock.day} at ${time}`;
                        return `${longDate(locale, clock)} at ${time}`;
                    }
            }
        }
        // plugins/local-timestamp-editor/js/display.ts
        function displayClock(record, settings) {
            return settings.keepSavedWallClock ? record.wallClock : wallClockAt(record.customTimestampMs);
        }
        function displayZoneLabel(record, settings) {
            return settings.keepSavedWallClock ? record.timeZone : `${deviceTimeZone()} (${offsetLabel(record.customTimestampMs)})`;
        }
        function displayText(record, settings) {
            return formatClock({
                clock: displayClock(record, settings),
                now: wallClockAt(Date.now()),
                settings
            });
        }
        function describeOriginal(record, settings) {
            var parsed = Date.parse(record.originalTimestamp);
            if (!Number.isFinite(parsed)) return record.originalTimestamp;
            return formatClock({
                clock: wallClockAt(parsed),
                now: wallClockAt(Date.now()),
                settings
            });
        }
        // plugins/local-timestamp-editor/js/ui/editor.tsx
        var import_actions = __lazy(function() {
            return revenge.discord.actions;
        });
        var import_design = __lazy(function() {
            return revenge.discord.design;
        });
        var import_react2 = __lazy(function() {
            return revenge.react.React;
        });
        var import_jsx_runtime = __lazy(function() {
            return revenge.react.ReactJSXRuntime;
        });
        var SheetKey = "local-timestamp-editor:editor";
        var Steppers = [
            {
                minutes: -1440,
                text: "\u22121d",
                label: "Move one day earlier"
            },
            {
                minutes: -60,
                text: "\u22121h",
                label: "Move one hour earlier"
            },
            {
                minutes: 60,
                text: "+1h",
                label: "Move one hour later"
            },
            {
                minutes: 1440,
                text: "+1d",
                label: "Move one day later"
            }
        ];
        var styles = {
            form: {
                paddingHorizontal: 16,
                paddingVertical: 12
            },
            actions: {
                paddingHorizontal: 16,
                paddingTop: 4,
                paddingBottom: 8
            }
        };
        function openTimestampEditor(request) {
            import_actions.ActionSheetActionCreators.hideActionSheet();
            import_actions.ActionSheetActionCreators.openLazy(Promise.resolve({
                default: TimestampEditorSheet
            }), SheetKey, request);
        }
        function TimestampEditorSheet(request) {
            var context = pluginContext();
            if (!context) return null;
            return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Editor, {
                context,
                request
            });
        }
        function Editor({ context, request }) {
            var stored = context.storage.use();
            var settings = normaliseSettings(stored);
            var record = context.store.lookup(request.channelId, request.messageId);
            var now = wallClockAt(Date.now());
            var originalInstant = request.originalTimestamp ? Date.parse(request.originalTimestamp) : Number.NaN;
            var originalClock = Number.isFinite(originalInstant) ? wallClockAt(originalInstant) : void 0;
            var startClock = record ? displayClock(record, settings) : originalClock ?? now;
            var [date, setDate] = (0, import_react2.useState)(function() {
                return draftForWallClock(startClock).date;
            });
            var [time, setTime] = (0, import_react2.useState)(function() {
                return draftForWallClock(startClock).time;
            });
            var [choice, setChoice] = (0, import_react2.useState)(record && sameWallClock(record.wallClock, startClock) ? record.ambiguous : void 0);
            var [busy, setBusy] = (0, import_react2.useState)(false);
            var dateValue = parseDateInput(date);
            var timeValue = parseTimeInput(time);
            var dateError = typeof dateValue === "string" ? dateValue : void 0;
            var timeError = typeof timeValue === "string" ? timeValue : void 0;
            var inputError = dateError ?? timeError;
            var clock = typeof dateValue === "string" || typeof timeValue === "string" ? void 0 : {
                ...dateValue,
                hour: timeValue.hour,
                minute: timeValue.minute
            };
            var resolution = clock ? resolveWallClock(clock) : void 0;
            var ambiguous = resolution?.kind === "ambiguous" ? resolution : void 0;
            var resolutionError = resolution?.kind === "invalid" || resolution?.kind === "nonexistent" ? resolution.reason : void 0;
            var chosenMs = resolution?.kind === "exact" ? resolution.ms : ambiguous && choice ? choice === "later" ? ambiguous.laterMs : ambiguous.earlierMs : void 0;
            var preview = clock && !resolutionError ? formatClock({
                clock,
                now,
                settings
            }) : void 0;
            var originalText = originalClock ? describeClock(originalClock) : void 0;
            var currentOverride = record !== void 0 && chosenMs !== void 0 && record.customTimestampMs === chosenMs;
            var zoneLine = chosenMs === void 0 ? deviceTimeZone() : `${deviceTimeZone()} \xB7 ${offsetLabel(chosenMs)}`;
            var canSave = chosenMs !== void 0 && originalClock !== void 0 && context.store.loaded && !context.store.readOnly;
            var messageLabel = request.content ?? request.authorName;
            var messageSubLabel = request.content && request.authorName ? `From ${request.authorName}` : void 0;
            function changeDate(next) {
                setDate(next);
                setChoice(void 0);
            }
            function changeTime(next) {
                setTime(next);
                setChoice(void 0);
            }
            function step(minutes) {
                if (!clock) return;
                var draft = draftForWallClock(addMinutes(clock, minutes));
                setDate(draft.date);
                setTime(draft.time);
                setChoice(void 0);
            }
            async function save() {
                if (busy || !canSave || !clock || chosenMs === void 0 || !request.originalTimestamp) return;
                setBusy(true);
                var saved = false;
                try {
                    saved = await context.store.save({
                        channelId: request.channelId,
                        messageId: request.messageId,
                        originalTimestamp: request.originalTimestamp,
                        customTimestampMs: chosenMs,
                        wallClock: clock,
                        timeZone: deviceTimeZone(),
                        ambiguous: ambiguous ? choice : void 0,
                        createdAtMs: 0,
                        updatedAtMs: 0
                    });
                } catch (error) {
                    context.error("Failed to save the displayed timestamp", error);
                }
                if (!saved) {
                    setBusy(false);
                    context.toast("The displayed timestamp could not be saved.", "critical");
                    return;
                }
                import_actions.ActionSheetActionCreators.hideActionSheet(SheetKey);
                context.toast(settings.moveMessages ? "Timestamp updated. Reopen the channel to refresh the message order." : "Timestamp updated.", "success");
            }
            async function reset() {
                if (busy) return;
                setBusy(true);
                try {
                    await restoreOriginalTimestamp(context, request.channelId, request.messageId);
                } catch (error) {
                    context.error("Failed to restore the original timestamp", error);
                    context.toast("The original timestamp could not be restored.", "critical");
                    setBusy(false);
                    return;
                }
                import_actions.ActionSheetActionCreators.hideActionSheet(SheetKey);
            }
            return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_design.Design.ActionSheet, {
                scrollable: true,
                keyboardShouldPersistTaps: "handled",
                children: [
                    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.BottomSheetTitleHeader, {
                        title: "Edit timestamp",
                        subtitle: "Changes what you see on this device. The message itself is unchanged."
                    }),
                    messageLabel ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.ActionSheetRow.Group, {
                        title: "Message",
                        children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.ActionSheetRow, {
                            label: messageLabel,
                            subLabel: messageSubLabel,
                            labelLineClamp: messageSubLabel ? 2 : 3,
                            subLabelLineClamp: 1
                        })
                    }) : null,
                    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_design.Design.ActionSheetRow.Group, {
                        title: "When it appears",
                        children: [
                            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.ActionSheetRow, {
                                label: preview ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Text, {
                                    variant: "heading-sm/semibold",
                                    children: preview
                                }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Text, {
                                    color: "text-muted",
                                    variant: "text-md/medium",
                                    children: "Waiting for a valid date and time"
                                }),
                                subLabel: preview ? currentOverride ? "Current override, shown only to you" : "Shown only to you" : void 0
                            }),
                            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.ActionSheetRow, {
                                label: originalText ?? "Unavailable",
                                subLabel: originalText ? "Everyone else still sees this" : "This message has no readable original timestamp",
                                labelLineClamp: 1
                            })
                        ]
                    }),
                    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_design.Design.Stack, {
                        spacing: 12,
                        style: styles.form,
                        children: [
                            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_design.Design.Stack, {
                                direction: "horizontal",
                                spacing: 8,
                                children: [
                                    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.TextInput, {
                                        label: "Date",
                                        placeholder: "2024-01-01",
                                        value: date,
                                        onChange: changeDate,
                                        status: dateError ? "error" : void 0,
                                        returnKeyType: "done",
                                        maxLength: 10,
                                        style: {
                                            flex: 1
                                        }
                                    }),
                                    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.TextInput, {
                                        label: "Time",
                                        placeholder: "22:40",
                                        value: time,
                                        onChange: changeTime,
                                        status: timeError ? "error" : void 0,
                                        returnKeyType: "done",
                                        maxLength: 8,
                                        style: {
                                            flex: 1
                                        }
                                    })
                                ]
                            }),
                            inputError ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Text, {
                                color: "text-feedback-critical",
                                variant: "text-xs/medium",
                                children: inputError
                            }) : null,
                            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Stack, {
                                direction: "horizontal",
                                spacing: 6,
                                children: Steppers.map(function(stepper) {
                                    return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Button, {
                                        size: "md",
                                        variant: "secondary",
                                        grow: true,
                                        text: stepper.text,
                                        accessibilityLabel: stepper.label,
                                        hitSlop: 4,
                                        disabled: !clock || busy,
                                        onPress: function onPress() {
                                            return step(stepper.minutes);
                                        }
                                    }, stepper.minutes);
                                })
                            }),
                            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Text, {
                                variant: "text-xs/medium",
                                color: "text-muted",
                                children: `Time zone: ${zoneLine}`
                            }),
                            ambiguous ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_design.Design.Stack, {
                                spacing: 8,
                                children: [
                                    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_design.Design.Stack, {
                                        spacing: 2,
                                        children: [
                                            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Text, {
                                                variant: "text-sm/semibold",
                                                children: "This time occurs twice"
                                            }),
                                            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Text, {
                                                variant: "text-xs/medium",
                                                color: "text-muted",
                                                children: "The clock moved back. Choose the occurrence to use."
                                            })
                                        ]
                                    }),
                                    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_design.Design.Stack, {
                                        direction: "horizontal",
                                        spacing: 8,
                                        children: [
                                            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Button, {
                                                size: "md",
                                                grow: true,
                                                variant: choice === "earlier" ? "primary" : "secondary",
                                                text: `First \xB7 ${offsetLabel(ambiguous.earlierMs)}`,
                                                onPress: function onPress() {
                                                    return setChoice("earlier");
                                                }
                                            }),
                                            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Button, {
                                                size: "md",
                                                grow: true,
                                                variant: choice === "later" ? "primary" : "secondary",
                                                text: `Second \xB7 ${offsetLabel(ambiguous.laterMs)}`,
                                                onPress: function onPress() {
                                                    return setChoice("later");
                                                }
                                            })
                                        ]
                                    })
                                ]
                            }) : null,
                            resolutionError ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Text, {
                                color: "text-feedback-critical",
                                variant: "text-xs/medium",
                                children: resolutionError
                            }) : null,
                            !request.originalTimestamp ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Text, {
                                color: "text-feedback-critical",
                                variant: "text-xs/medium",
                                children: "The original timestamp of this message could not be read, so it will not be changed."
                            }) : null,
                            context.store.readOnly ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Text, {
                                color: "text-feedback-critical",
                                variant: "text-xs/medium",
                                children: context.store.diagnostics().loadFailed ? "Overrides are read-only because stored data could not be read. Restart after checking storage access; existing data has been protected." : "Overrides are read-only because the stored data was written by a newer version of this plugin."
                            }) : null
                        ]
                    }),
                    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_design.Design.Stack, {
                        direction: "horizontal",
                        spacing: 8,
                        style: styles.actions,
                        children: [
                            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Button, {
                                variant: "secondary",
                                text: "Cancel",
                                disabled: busy,
                                onPress: function onPress() {
                                    return import_actions.ActionSheetActionCreators.hideActionSheet(SheetKey);
                                }
                            }),
                            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.Button, {
                                grow: true,
                                text: busy ? "Applying\u2026" : "Apply changes",
                                loading: busy,
                                disabled: !canSave || busy,
                                onPress: function onPress() {
                                    return void save();
                                }
                            })
                        ]
                    }),
                    record ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.ActionSheetRow.Group, {
                        children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_design.Design.ActionSheetRow, {
                            label: "Restore original timestamp",
                            subLabel: "Show Discord's original time again.",
                            variant: "danger",
                            disabled: busy || context.store.readOnly,
                            onPress: function onPress() {
                                return void reset();
                            }
                        })
                    }) : null
                ]
            });
        }
        // plugins/local-timestamp-editor/js/menu.tsx
        var import_jsx_runtime2 = __lazy(function() {
            return revenge.react.ReactJSXRuntime;
        });
        function bindMessageMenu(options) {
            var unpatches = [];
            var released = false;
            var unsubscribe;
            try {
                unsubscribe = (0, import_finders2.getModules)((0, import_filters2.withName)("LongPressMessageActionSheet"), function(namespace) {
                    var module = namespace;
                    if (released || typeof module.default !== "function") return;
                    var unpatch = (0, import_patcher2.instead)(module, "default", function(args, Sheet) {
                        var tree = Reflect.apply(Sheet, void 0, args);
                        try {
                            var props = args[0];
                            var group = props ? timestampActions(props) : void 0;
                            if (group) {
                                var next = appendToActionSheet(tree, group);
                                if (next === tree) noteMenu("the menu layout was not recognised, so nothing could be added");
                                tree = next;
                            }
                        } catch (error) {
                            options.onError("Failed to add the timestamp action to the message menu", error);
                        }
                        return tree;
                    });
                    if (typeof unpatch === "function") unpatches.push(unpatch);
                    menuDiag.hookFound = true;
                }, {
                    returnNamespace: true
                });
            } catch (error) {
                options.onError("Failed to hook the message long press menu", error);
            }
            return function() {
                released = true;
                unsubscribe?.();
                for (var unpatch of unpatches.splice(0)){
                    try {
                        unpatch();
                    } catch (error) {
                        options.onError("Failed to remove a message-menu patch", error);
                    }
                }
            };
        }
        function timestampActions(props) {
            menuDiag.opened++;
            var context = pluginContext();
            var message = props?.message;
            if (!context || !context.store.loaded) {
                noteMenu("the plugin was still loading");
                return void 0;
            }
            if (!isRecord(message)) {
                noteMenu("the menu had no message");
                return void 0;
            }
            var channelId = channelIdOf(message, props.channelId ?? props.channel_id ?? props.channel?.id);
            if (!isSnowflake(message.id) || !isSnowflake(channelId)) {
                noteMenu("could not read the message or channel id");
                return void 0;
            }
            var originalMs = messageInstantMs(message);
            if (originalMs === void 0) {
                noteMenu(`could not read the message time (timestamp is ${describeType(message.timestamp)})`);
                return void 0;
            }
            var guildId = props.channel?.guild_id ?? props.channel?.guildId ?? props.guildId;
            if (typeof guildId === "string" && guildId) guildByChannel.set(channelId, guildId);
            var id = message.id;
            var record = context.store.lookup(channelId, id);
            var settings = normaliseSettings(context.storage.cache);
            var { authorName, content } = previewOf(message);
            menuDiag.added++;
            noteMenu("Edit timestamp was added to the menu");
            return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_design2.Design.ActionSheetRow?.Group ?? import_jsx_runtime2.Fragment, {
                children: [
                    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_design2.Design.ActionSheetRow, {
                        label: "Edit timestamp",
                        subLabel: record ? `Shown as ${displayText(record, settings)}` : "Set a date and time only you will see",
                        subLabelLineClamp: 2,
                        onPress: closeAndRun(function() {
                            return openTimestampEditor({
                                channelId,
                                messageId: id,
                                originalTimestamp: record?.originalTimestamp ?? toIsoString(originalMs),
                                authorName,
                                content
                            });
                        })
                    }),
                    record ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_design2.Design.ActionSheetRow, {
                        label: "Restore original timestamp",
                        variant: "danger",
                        onPress: closeAndRun(function() {
                            void restoreOriginalTimestamp(context, channelId, id);
                        })
                    }) : null
                ]
            });
        }
        function previewOf(message) {
            var author = isRecord(message.author) ? message.author : void 0;
            var globalName = typeof author?.globalName === "string" ? author.globalName.trim() : "";
            var username = typeof author?.username === "string" ? author.username.trim() : "";
            var raw = typeof message.content === "string" ? message.content.trim() : "";
            var content = raw.length > 400 ? `${raw.slice(0, 399).trimEnd()}\u2026` : raw;
            return {
                authorName: globalName || username || void 0,
                content: content || void 0
            };
        }
        function closeAndRun(action) {
            return function() {
                import_actions2.ActionSheetActionCreators.hideActionSheet();
                action();
            };
        }
        function appendToActionSheet(tree, group) {
            var sheet = findActionSheet(tree);
            if (!sheet?.props) return tree;
            var current = sheet.props.children;
            var children = Array.isArray(current) ? current.filter(Boolean) : current ? [
                current
            ] : [];
            children.push(group);
            var replacement = {
                ...sheet,
                props: {
                    ...sheet.props,
                    children
                }
            };
            return replaceElement(tree, sheet, replacement);
        }
        function replaceElement(element, target, replacement) {
            if (element === target) return replacement;
            if (Array.isArray(element)) {
                var changed = false;
                var next = element.map(function(child) {
                    var replaced = replaceElement(child, target, replacement);
                    if (replaced !== child) changed = true;
                    return replaced;
                });
                return changed ? next : element;
            }
            if (!isRecord(element) || !isRecord(element.props)) return element;
            var current = element.props.children;
            var next1 = replaceElement(current, target, replacement);
            if (next1 === current) return element;
            return {
                ...element,
                props: {
                    ...element.props,
                    children: next1
                }
            };
        }
        function isNamedActionSheet(type) {
            try {
                return (typeof type === "function" || typeof type === "object" && type !== null) && (type.displayName === "ActionSheet" || type.name === "ActionSheet");
            } catch (error) {
                return false;
            }
        }
        function findActionSheet(element) {
            if (!element || typeof element !== "object") return void 0;
            if (Array.isArray(element)) {
                for (var child of element){
                    var found = findActionSheet(child);
                    if (found) return found;
                }
                return void 0;
            }
            var candidate = element;
            var sheetType = import_design2.Design.ActionSheet;
            if (sheetType != null && candidate.type === sheetType || isNamedActionSheet(candidate.type)) return candidate;
            return findActionSheet(candidate.props?.children);
        }
        // plugins/local-timestamp-editor/js/storage.ts
        var SchemaVersion = 1;
        var MaxOverrides = 5e3;
        var MaxOriginalTimestampLength = 40;
        var MaxTimeZoneLength = 64;
        function overrideKey(channelId, messageId) {
            return `${channelId}:${messageId}`;
        }
        function readWallClock(value) {
            if (!isRecord(value)) return void 0;
            var clock = {
                year: Number(value.year),
                month: Number(value.month),
                day: Number(value.day),
                hour: Number(value.hour),
                minute: Number(value.minute)
            };
            return validateWallClock(clock) ? void 0 : clock;
        }
        function readAmbiguous(value) {
            return value === "earlier" || value === "later" ? value : void 0;
        }
        function normaliseRecord(raw) {
            if (!isRecord(raw)) return void 0;
            if (!isSnowflake(raw.channelId) || !isSnowflake(raw.messageId)) return void 0;
            if (!isValidEpochMs(raw.customTimestampMs)) return void 0;
            var originalTimestamp = raw.originalTimestamp;
            if (typeof originalTimestamp !== "string" || originalTimestamp.length > MaxOriginalTimestampLength || !Number.isFinite(Date.parse(originalTimestamp))) return void 0;
            var wallClock = readWallClock(raw.wallClock);
            if (!wallClock) return void 0;
            var timeZone = typeof raw.timeZone === "string" && raw.timeZone.length <= MaxTimeZoneLength ? raw.timeZone : deviceTimeZone();
            var created = raw.createdAtMs;
            var updated = raw.updatedAtMs;
            var record = {
                channelId: raw.channelId,
                messageId: raw.messageId,
                originalTimestamp,
                customTimestampMs: raw.customTimestampMs,
                wallClock,
                timeZone,
                createdAtMs: isValidEpochMs(created) ? created : raw.customTimestampMs,
                updatedAtMs: isValidEpochMs(updated) ? updated : raw.customTimestampMs
            };
            var ambiguous = readAmbiguous(raw.ambiguous);
            if (ambiguous) record.ambiguous = ambiguous;
            return record;
        }
        function instantFromLegacyTimestamp(value) {
            if (typeof value === "number" && Number.isFinite(value)) {
                var milliseconds = Math.abs(value) < 1e11 ? value * 1e3 : value;
                return isValidEpochMs(Math.round(milliseconds)) ? Math.round(milliseconds) : void 0;
            }
            if (typeof value === "string") {
                var parsed = Date.parse(value);
                return Number.isFinite(parsed) && isValidEpochMs(parsed) ? parsed : void 0;
            }
        }
        function migrateLegacyRecord(raw) {
            if (!isRecord(raw)) return void 0;
            if (!isSnowflake(raw.channelId) || !isSnowflake(raw.messageId)) return void 0;
            var instant = instantFromLegacyTimestamp(raw.timestamp);
            if (instant === void 0) return void 0;
            var originalTimestamp = typeof raw.originalTimestamp === "string" && raw.originalTimestamp.length <= MaxOriginalTimestampLength && Number.isFinite(Date.parse(raw.originalTimestamp)) ? raw.originalTimestamp : new Date(instant).toISOString();
            return {
                channelId: raw.channelId,
                messageId: raw.messageId,
                originalTimestamp,
                customTimestampMs: instant,
                wallClock: wallClockAt(instant),
                timeZone: deviceTimeZone(),
                createdAtMs: instant,
                updatedAtMs: instant
            };
        }
        function readDocument(raw) {
            var empty = {
                document: {
                    schemaVersion: SchemaVersion,
                    overrides: {}
                },
                dropped: 0,
                unsupported: false
            };
            if (!isRecord(raw)) return empty;
            var version = Number.isInteger(raw.schemaVersion) ? raw.schemaVersion : 0;
            if (version > SchemaVersion) return {
                ...empty,
                unsupported: true
            };
            var source = isRecord(raw.overrides) ? raw.overrides : {};
            var overrides = {};
            var dropped = 0;
            var migrated = 0;
            for (var [key, value] of Object.entries(source)){
                var record = version >= SchemaVersion ? normaliseRecord(value) : migrateLegacyRecord(value);
                if (!record || key !== overrideKey(record.channelId, record.messageId)) {
                    dropped++;
                    continue;
                }
                if (version < SchemaVersion) migrated++;
                overrides[key] = record;
            }
            return {
                document: {
                    schemaVersion: SchemaVersion,
                    overrides
                },
                dropped,
                // An untouched or empty document is not a migration, so it is not rewritten.
                migratedFrom: migrated > 0 ? version : void 0,
                unsupported: false
            };
        }
        function createOverrideStore(storage, events) {
            var records = /* @__PURE__ */ new Map();
            var listeners = /* @__PURE__ */ new Set();
            var loaded = false;
            var readOnly = false;
            var loadFailed = false;
            var lastReadError;
            var dropped = 0;
            var migratedFrom;
            var writeFailures = 0;
            var lastWriteError;
            var writeChain = Promise.resolve();
            var idIndex = null;
            function snapshot() {
                var overrides = {};
                for (var key of [
                    ...records.keys()
                ].sort())overrides[key] = records.get(key);
                return {
                    schemaVersion: SchemaVersion,
                    overrides
                };
            }
            function notify() {
                idIndex = null;
                for (var listener of listeners){
                    try {
                        listener();
                    } catch (error) {
                        events.onError("An override listener failed", error);
                    }
                }
            }
            function persist() {
                if (readOnly) return Promise.resolve(false);
                var operation = writeChain.then(async function() {
                    try {
                        await storage.set(snapshot(), true);
                        return true;
                    } catch (error) {
                        writeFailures++;
                        lastWriteError = error instanceof Error ? error.message : String(error);
                        events.onError("Failed to save timestamp overrides", error);
                        return false;
                    }
                });
                writeChain = operation.then(function() {
                    return void 0;
                }, function() {
                    return void 0;
                });
                return operation;
            }
            function enqueueChange(change) {
                var operation = writeChain.then(async function() {
                    if (readOnly) return false;
                    var previous = [
                        ...records.entries()
                    ];
                    var result = change();
                    if (!result.changed) return result.value;
                    try {
                        await storage.set(snapshot(), true);
                    } catch (error) {
                        records.clear();
                        for (var [key, record] of previous)records.set(key, record);
                        idIndex = null;
                        writeFailures++;
                        lastWriteError = error instanceof Error ? error.message : String(error);
                        events.onError("Failed to save timestamp overrides", error);
                        return false;
                    }
                    notify();
                    return result.value;
                });
                writeChain = operation.then(function() {
                    return void 0;
                }, function() {
                    return void 0;
                });
                return operation;
            }
            async function load() {
                var raw;
                try {
                    raw = await storage.get();
                } catch (error) {
                    loaded = true;
                    readOnly = true;
                    loadFailed = true;
                    lastReadError = error instanceof Error ? error.message : String(error);
                    events.onError("Failed to read stored timestamp overrides. Editing is disabled to protect existing data.", error);
                    return;
                }
                var result = readDocument(raw);
                readOnly = result.unsupported;
                dropped = result.dropped;
                migratedFrom = result.migratedFrom;
                if (readOnly) {
                    events.onError(`Stored overrides use schema version ${raw.schemaVersion}, which is newer than this plugin supports. Editing is disabled so newer data is not overwritten.`);
                    loaded = true;
                    return;
                }
                for (var [key, record] of Object.entries(result.document.overrides))records.set(key, record);
                idIndex = null;
                if (dropped) events.log(`Ignored ${dropped} unreadable stored override(s); the rest were loaded.`);
                loaded = true;
                if (migratedFrom !== void 0) {
                    events.log(`Migrated overrides from schema version ${migratedFrom} to ${SchemaVersion}.`);
                    await persist();
                }
            }
            return {
                get size () {
                    return records.size;
                },
                get loaded () {
                    return loaded;
                },
                get readOnly () {
                    return readOnly;
                },
                diagnostics () {
                    return {
                        loaded,
                        size: records.size,
                        dropped,
                        migratedFrom,
                        readOnly,
                        loadFailed,
                        lastReadError,
                        writeFailures,
                        lastWriteError
                    };
                },
                load,
                hasAny () {
                    return records.size > 0;
                },
                lookup (channelId, messageId) {
                    if (!isSnowflake(channelId) || !isSnowflake(messageId)) return void 0;
                    return records.get(overrideKey(channelId, messageId));
                },
                lookupById (messageId) {
                    if (!isSnowflake(messageId)) return void 0;
                    if (idIndex === null) {
                        idIndex = /* @__PURE__ */ new Map();
                        for (var record of records.values())if (!idIndex.has(record.messageId)) idIndex.set(record.messageId, record);
                    }
                    return idIndex.get(messageId);
                },
                list () {
                    return [
                        ...records.values()
                    ].sort(function(a, b) {
                        return b.updatedAtMs - a.updatedAtMs;
                    });
                },
                async save (record) {
                    if (readOnly) {
                        events.onError("Overrides are read-only for this storage file.");
                        return false;
                    }
                    var normalised = normaliseRecord(record);
                    if (!normalised) {
                        events.onError("Refused to save an invalid timestamp override.");
                        return false;
                    }
                    var key = overrideKey(normalised.channelId, normalised.messageId);
                    return enqueueChange(function() {
                        var existing = records.get(key);
                        if (!existing && records.size >= MaxOverrides) {
                            events.onError(`Cannot store more than ${MaxOverrides} overrides. Remove some first.`);
                            return {
                                changed: false,
                                value: false
                            };
                        }
                        var now = Date.now();
                        records.set(key, {
                            ...normalised,
                            createdAtMs: existing?.createdAtMs ?? now,
                            updatedAtMs: now
                        });
                        return {
                            changed: true,
                            value: true
                        };
                    });
                },
                async remove (channelId, messageId) {
                    var key = overrideKey(channelId, messageId);
                    return enqueueChange(function() {
                        var existing = records.get(key);
                        if (!existing) return {
                            changed: false,
                            value: false
                        };
                        records.delete(key);
                        return {
                            changed: true,
                            value: true
                        };
                    });
                },
                async removeAll () {
                    return enqueueChange(function() {
                        if (records.size === 0) return {
                            changed: false,
                            value: false
                        };
                        var removed = records.size;
                        records.clear();
                        return {
                            changed: true,
                            value: removed
                        };
                    }).then(function(result) {
                        if (result > 0) {
                            events.log(`Removed ${result} stored override(s).`);
                            return true;
                        }
                        return false;
                    });
                },
                subscribe (listener) {
                    listeners.add(listener);
                    return function() {
                        listeners.delete(listener);
                    };
                },
                flush () {
                    return writeChain;
                }
            };
        }
        // plugins/local-timestamp-editor/js/ui/settings.tsx
        var import_actions3 = __lazy(function() {
            return revenge.discord.actions;
        });
        var import_design3 = __lazy(function() {
            return revenge.discord.design;
        });
        var import_react_native_clipboard = __lazy(function() {
            return revenge.externals.ReactNativeClipboard;
        });
        var import_react3 = __lazy(function() {
            return revenge.react.React;
        });
        var import_jsx_runtime3 = __lazy(function() {
            return revenge.react.ReactJSXRuntime;
        });
        var MaxListedOverrides = 50;
        function SettingsComponent({ api }) {
            var context = pluginContext();
            if (!context) return null;
            return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(SettingsPanel, {
                api,
                context
            });
        }
        function confirm(key, title, content, confirmText, onConfirm) {
            import_actions3.AlertActionCreators.openAlert(key, /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.AlertModal, {
                title,
                content,
                actions: /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_jsx_runtime3.Fragment, {
                    children: [
                        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.AlertActionButton, {
                            text: "Cancel",
                            variant: "secondary",
                            onPress: function onPress() {
                                return import_actions3.AlertActionCreators.dismissAlert(key);
                            }
                        }),
                        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.AlertActionButton, {
                            text: confirmText,
                            variant: "destructive",
                            onPress: function onPress() {
                                import_actions3.AlertActionCreators.dismissAlert(key);
                                onConfirm();
                            }
                        })
                    ]
                })
            }));
        }
        function SettingsPanel({ api, context }) {
            var stored = api.jsonStorage.use();
            var settings = normaliseSettings(stored);
            var [, setRevision] = (0, import_react3.useState)(0);
            (0, import_react3.useEffect)(function() {
                return context.store.subscribe(function() {
                    return setRevision(function(value) {
                        return value + 1;
                    });
                });
            }, [
                context
            ]);
            var overrides = context.store.list();
            var patternError = settings.preset === "custom" ? validatePattern(settings.pattern) : void 0;
            var diagnostics = context.store.diagnostics();
            async function removeAll() {
                var removed = await context.store.removeAll();
                context.toast(removed ? "All overrides removed." : overrides.length ? "Overrides could not be removed. Check the plugin error log." : "There were no overrides to remove.", removed ? "success" : overrides.length ? "critical" : "default");
            }
            function exportOverrides() {
                try {
                    import_react_native_clipboard.Clipboard.setString(JSON.stringify({
                        schemaVersion: SchemaVersion,
                        exportedAtMs: Date.now(),
                        overrides: context.store.list()
                    }, void 0, 2));
                    context.toast("Overrides copied as JSON.", "success");
                } catch (error) {
                    context.error("Failed to copy the overrides", error);
                    context.toast("The overrides could not be copied.", "critical");
                }
            }
            return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_jsx_runtime3.Fragment, {
                children: [
                    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRadioGroup, {
                        title: "Display format",
                        description: "How an overridden timestamp is written.",
                        value: settings.preset,
                        onChange: function onChange(value) {
                            return api.jsonStorage.set({
                                preset: value
                            });
                        },
                        children: FormatPresets.map(function(preset) {
                            return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRadioRow, {
                                label: PresetLabels[preset],
                                value: preset
                            }, preset);
                        })
                    }),
                    settings.preset === "custom" ? /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_design3.Design.TableRowGroup, {
                        title: "Custom pattern",
                        children: [
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TextInput, {
                                label: "Pattern",
                                value: settings.pattern,
                                onChange: function onChange(pattern) {
                                    return api.jsonStorage.set({
                                        pattern
                                    });
                                },
                                errorMessage: patternError,
                                status: patternError ? "error" : void 0
                            }),
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRow, {
                                label: SupportedTokens.join(" "),
                                subLabel: "Tokens are replaced with the matching part of the timestamp. Anything else must be a non-letter character."
                            })
                        ]
                    }) : null,
                    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_design3.Design.TableRowGroup, {
                        title: "Locale",
                        children: [
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TextInput, {
                                label: "Locale",
                                placeholder: "Device locale",
                                value: settings.locale,
                                onChange: function onChange(locale) {
                                    return api.jsonStorage.set({
                                        locale
                                    });
                                },
                                errorMessage: localeError(settings.locale),
                                status: localeError(settings.locale) ? "error" : void 0
                            }),
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRow, {
                                label: "Leave empty to use the device locale.",
                                subLabel: "Examples: en-US, en-GB, de-DE, fr-FR, ja-JP."
                            })
                        ]
                    }),
                    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_design3.Design.TableRowGroup, {
                        title: "Behaviour",
                        description: "Applied the next time the affected message is drawn.",
                        children: [
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableSwitchRow, {
                                label: "Keep the saved wall clock",
                                subLabel: "Show exactly the date and time you chose even if the device time zone changes. When off, the saved instant follows the device time zone, like Discord's own timestamps.",
                                value: settings.keepSavedWallClock,
                                onValueChange: function onValueChange(value) {
                                    return api.jsonStorage.set({
                                        keepSavedWallClock: value
                                    });
                                }
                            }),
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableSwitchRow, {
                                label: "Move messages",
                                subLabel: "Sort the chat list by the dates you chose, so an overridden message sits above the messages it now belongs with. The list is redrawn the next time you open the channel.",
                                value: settings.moveMessages,
                                onValueChange: function onValueChange(value) {
                                    return api.jsonStorage.set({
                                        moveMessages: value
                                    });
                                }
                            }),
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableSwitchRow, {
                                label: "Apply to message rows",
                                subLabel: "Replace the timestamp on the generated message row.",
                                value: settings.applyToMessageRows,
                                onValueChange: function onValueChange(value) {
                                    return api.jsonStorage.set({
                                        applyToMessageRows: value
                                    });
                                }
                            }),
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableSwitchRow, {
                                label: "Apply to rendered message props",
                                subLabel: "Fallback for surfaces outside the message list. Turn this off if another plugin or a Discord surface reacts badly to it.",
                                value: settings.applyToPropsRenderingMessages,
                                onValueChange: function onValueChange(value) {
                                    return api.jsonStorage.set({
                                        applyToPropsRenderingMessages: value
                                    });
                                }
                            })
                        ]
                    }),
                    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_design3.Design.TableRowGroup, {
                        title: "Overrides",
                        description: overrides.length ? `${overrides.length} message(s) show a custom date and time.` : "No message currently shows a custom date and time.",
                        children: [
                            overrides.slice(0, MaxListedOverrides).map(function(record) {
                                return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRow, {
                                    label: displayText(record, settings),
                                    subLabel: `Original ${describeOriginal(record, settings)} \xB7 ${displayZoneLabel(record, settings)}`,
                                    labelLineClamp: 2,
                                    subLabelLineClamp: 2,
                                    arrow: true,
                                    onPress: function onPress() {
                                        return openTimestampEditor({
                                            channelId: record.channelId,
                                            messageId: record.messageId,
                                            originalTimestamp: record.originalTimestamp
                                        });
                                    }
                                }, `${record.channelId}:${record.messageId}`);
                            }),
                            overrides.length > MaxListedOverrides ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRow, {
                                label: `${overrides.length - MaxListedOverrides} more override(s)`,
                                subLabel: `Only the ${MaxListedOverrides} most recently changed overrides are listed.`
                            }) : null,
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRow, {
                                label: "Copy overrides as JSON",
                                subLabel: "Copies the stored overrides to the clipboard for your own backup.",
                                onPress: exportOverrides,
                                disabled: !overrides.length
                            }),
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRow, {
                                label: "Remove all overrides",
                                subLabel: "Restores the original timestamps for every overridden message.",
                                variant: "danger",
                                disabled: !overrides.length || context.store.readOnly,
                                onPress: function onPress() {
                                    return confirm("local-timestamp-editor:remove-all", "Remove all overrides?", `${overrides.length} message(s) will go back to showing Discord's original timestamp. This cannot be undone.`, "Remove all", function() {
                                        return void removeAll();
                                    });
                                }
                            })
                        ]
                    }),
                    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_design3.Design.TableRowGroup, {
                        title: "Status",
                        children: [
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRow, {
                                label: "Message row hook",
                                subLabel: context.display.rowPatched ? "Active" : "Not found in this Discord build. The rendered props fallback is used instead."
                            }),
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRow, {
                                label: "Rendered props hooks",
                                subLabel: `${context.display.propsHooks} of 3 active (jsx, jsxs, createElement).`
                            }),
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRow, {
                                label: "Overrides applied",
                                subLabel: `${context.stats.rowOverrides} on message rows, ${context.stats.propsOverrides} on rendered props, ${context.stats.listReorders} list move(s).`
                            }),
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRow, {
                                label: "Message menu",
                                subLabel: `${menuDiag.hookFound ? "Hook installed" : "Hook not installed yet"}; opened ${menuDiag.opened} time(s), added ${menuDiag.added} time(s).${menuDiag.note ? " Last: " + menuDiag.note + "." : ""}`
                            }),
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRow, {
                                label: "Storage",
                                subLabel: `Schema ${SchemaVersion}, ${diagnostics.size} record(s)${diagnostics.dropped ? `, ${diagnostics.dropped} ignored` : ""}${diagnostics.loadFailed ? ", storage read failed (read-only)" : ""}${diagnostics.writeFailures ? `, ${diagnostics.writeFailures} failed write(s)` : ""}.`
                            }),
                            context.stats.lastFailure ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.TableRow, {
                                label: "Last problem",
                                subLabel: context.stats.lastFailure,
                                variant: "danger"
                            }) : null,
                            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_design3.Design.Stack, {
                                spacing: 4,
                                style: {
                                    paddingHorizontal: 16,
                                    paddingVertical: 8
                                },
                                children: [
                                    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.Text, {
                                        color: "text-muted",
                                        variant: "text-xs/medium",
                                        children: `Plugin version ${context.version}.`
                                    }),
                                    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_design3.Design.Text, {
                                        color: "text-muted",
                                        variant: "text-xs/medium",
                                        children: `A message that does not update immediately is drawn again when you scroll it out of view and back, or when you reopen the channel.`
                                    })
                                ]
                            })
                        ]
                    })
                ]
            });
        }
        // plugins/local-timestamp-editor/js/index.tsx
        var ToastKey = "local-timestamp-editor:toast";
        var index_default = plugin({
            jsonStorage: {
                load: true,
                default: DefaultSettings
            },
            async start (api) {
                var { cleanup, jsonStorage, plugin: plugin2 } = api;
                var logger = new import_logger.Logger("LocalTimestampEditor");
                var overrides = (0, import_json_storage.getJsonStorage)((0, import_json_storage.pluginStoragePathFor)(plugin2.manifest.id, "overrides.json"), {
                    load: true,
                    default: {
                        schemaVersion: SchemaVersion,
                        overrides: {}
                    }
                });
                var store = createOverrideStore(overrides, {
                    log: function log(message) {
                        return logger.log(message);
                    },
                    onError: function onError(message, detail) {
                        logger.error(message, detail);
                        plugin2.reportError(detail ?? message);
                    }
                });
                var stats = createRenderStats();
                var currentSettings = function currentSettings() {
                    return normaliseSettings(jsonStorage.cache);
                };
                var display = bindDisplayOverrides({
                    source: store,
                    stats,
                    settings: currentSettings,
                    rowStrategyEnabled: function rowStrategyEnabled() {
                        return currentSettings().applyToMessageRows;
                    },
                    propsStrategyEnabled: function propsStrategyEnabled() {
                        return currentSettings().applyToPropsRenderingMessages;
                    },
                    reorderEnabled: function reorderEnabled() {
                        return currentSettings().moveMessages;
                    },
                    onError: function onError(message, error) {
                        logger.error(message, error);
                        plugin2.reportError(error ?? message);
                    }
                });
                var context = {
                    store,
                    storage: jsonStorage,
                    stats,
                    display,
                    version: (0, import_utils.formatVersion)(plugin2.manifest.version),
                    log: function log(message) {
                        return logger.log(message);
                    },
                    error: function error(message, detail) {
                        logger.error(message, detail);
                        plugin2.reportError(detail ?? message);
                    },
                    toast: function toast(text, variant) {
                        try {
                            import_actions4.ToastActionCreators.open(ToastKey, {
                                text,
                                variant
                            });
                        } catch (error) {
                            logger.error("Could not show a toast", error);
                        }
                    }
                };
                cleanup(function() {
                    return setPluginContext(void 0);
                }, function() {
                    return display.release();
                }, bindMessageMenu({
                    onError: function onError(message, error) {
                        logger.error(message, error);
                        plugin2.reportError(error ?? message);
                    }
                }));
                setPluginContext(context);
                await store.load();
                var keyOf = function keyOf(record) {
                    return `${record.channelId}:${record.messageId}`;
                };
                var known = new Map(store.list().map(function(record) {
                    return [
                        keyOf(record),
                        record
                    ];
                }));
                cleanup(store.subscribe(function() {
                    try {
                        var next = new Map(store.list().map(function(record) {
                            return [
                                keyOf(record),
                                record
                            ];
                        }));
                        for (var [key, record] of next){
                            var before = known.get(key);
                            if (before !== record) refreshMessage(record.channelId, record.messageId);
                        }
                        for (var [key1, record1] of known)if (!next.has(key1)) refreshMessage(record1.channelId, record1.messageId);
                        known = next;
                    } catch (error) {
                        logger.error("Could not refresh messages after a change", error);
                    }
                }));
                if (plugin2.startedLate) logger.log("Started after the initial startup sequence; the message menu is available now and overrides take effect on the next render.");
                logger.log(`Loaded with ${store.size} override(s); message row hook ${display.rowPatched ? "active" : "not found yet"}, ${display.propsHooks} of 3 prop hooks active.`);
            },
            stop () {
                setPluginContext(void 0);
            },
            SettingsComponent
        });
        return {
            default: index_default
        };
    }();
    return __legacyInstance(__core.default);
})();
