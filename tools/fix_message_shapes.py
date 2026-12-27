#!/usr/bin/env python3
# Make the plugin work with Discord's real message objects: Message.timestamp is a Date/moment-like object (not an
# ISO string) and RowManager.generate builds the row from its INPUT message.
import sys, os
src, out = sys.argv[1], sys.argv[2]
s = open(f"{src}/index.js", encoding="utf-8").read()
def rep(old, new, count=1):
    global s
    assert s.count(old) == count, (s.count(old), old[:100])
    s = s.replace(old, new)

# 1) timestamp helpers (type preserving)
rep('''function isIsoTimestamp(value) {
  return typeof value === "string" && value.length <= 40 && IsoTimestampPattern.test(value);
}
''', '''function isIsoTimestamp(value) {
  return typeof value === "string" && value.length <= 40 && IsoTimestampPattern.test(value);
}
function readInstantMs(value) {
  try {
    if (value === null || value === void 0) return void 0;
    let ms;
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
  const ms = Math.floor(Number(id) / 4194304) + 14200704e5;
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
      const current = original.valueOf();
      if (typeof current === "number" && Number.isFinite(current)) {
        const moved = original.clone().add(ms - current, "milliseconds");
        if (moved && moved.valueOf() === ms) return moved;
      }
    }
    if (original instanceof Date) return new Date(ms);
    if (typeof original === "number") return ms;
    if (typeof original === "string") return toIsoString(ms);
  } catch (error) {
  }
  return void 0;
}
function withTimestamp(message, timestamp) {
  const descriptors = Object.getOwnPropertyDescriptors(message);
  descriptors.timestamp = { value: timestamp, writable: true, enumerable: true, configurable: true };
  return Object.create(Object.getPrototypeOf(message), descriptors);
}
var messageCopies = /* @__PURE__ */ new WeakMap();
function copyWithInstant(message, instant, converted) {
  const hit = messageCopies.get(message);
  if (hit && hit.instant === instant) return hit.copy;
  const copy = withTimestamp(message, converted);
  messageCopies.set(message, { instant, copy });
  return copy;
}
var pendingRefresh = /* @__PURE__ */ new Set();
var guildByChannel = /* @__PURE__ */ new Map();
var menuDiag = { hookFound: false, opened: 0, added: 0, note: "" };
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
    const dispatcher = revenge.discord.common.flux?.Dispatcher;
    if (!dispatcher || typeof dispatcher.dispatch !== "function") return false;
    if (pendingRefresh.size > 500) pendingRefresh.clear();
    pendingRefresh.add(messageId);
    dispatcher.dispatch({
      type: "MESSAGE_UPDATE",
      guildId: guildByChannel.get(channelId),
      message: { id: messageId, channel_id: channelId }
    });
    return true;
  } catch (error) {
    return false;
  }
}
function markRefreshed(row) {
  if (pendingRefresh.size === 0 || !isRecord(row) || row.type !== MessageRowType) return;
  const id = isRecord(row.message) ? row.message.id : void 0;
  if (typeof id === "string" && pendingRefresh.delete(id)) row.changeType = 2;
}
function swapInputMessage(input, source, stats, settings) {
  if (!source.hasAny() || !isRecord(input)) return void 0;
  const message = input.message;
  if (!isRecord(message) || !isSnowflake(message.id)) return void 0;
  const channelId = channelIdOf(message, input.channelId ?? input.channel_id);
  const record = findRecord(source, channelId, message.id);
  if (!record) return void 0;
  const instant = effectiveTimestampMs(record, settings);
  if (readInstantMs(message.timestamp) === instant) return void 0;
  const converted = convertTimestamp(message.timestamp, instant);
  if (converted === void 0) {
    stats.skipped++;
    return void 0;
  }
  input.message = copyWithInstant(message, instant, converted);
  stats.rowOverrides++;
  return message;
}
function overrideObjectMessage(args, props, nested, source, stats, settings) {
  const original = nested.timestamp;
  if (original === null || typeof original !== "object") {
    if (typeof original === "string") stats.skipped++;
    return args;
  }
  const channelId = channelIdOf(nested, props.channelId ?? props.channel_id);
  const record = findRecord(source, channelId, nested.id);
  if (!record) return args;
  const instant = effectiveTimestampMs(record, settings);
  if (readInstantMs(original) === instant) return args;
  const converted = convertTimestamp(original, instant);
  if (converted === void 0) {
    stats.skipped++;
    return args;
  }
  try {
    args[1] = { ...props, message: copyWithInstant(nested, instant, converted) };
    stats.propsOverrides++;
  } catch (error) {
    noteFailure(stats, error);
  }
  return args;
}
''')

# 2) JSX props strategy understands Date/moment timestamps
rep('''    if (!isIsoTimestamp(nested.timestamp)) {
      if (typeof nested.timestamp === "string") stats.skipped++;
      return args;
    }
    const channelId = channelIdOf(nested, props.channelId ?? props.channel_id);''', '''    if (!isIsoTimestamp(nested.timestamp)) return overrideObjectMessage(args, props, nested, source, stats, settings);
    const channelId = channelIdOf(nested, props.channelId ?? props.channel_id);''')

# 3) list placement no longer needs ISO strings or a known channel id
rep('''  const channelId = channelIdOf(message, item.channelId);
  if (!isSnowflake(channelId)) return void 0;
  const record = source.lookup(channelId, message.id);
  const instant = record ? effectiveTimestampMs(record, settings) : isIsoTimestamp(message.timestamp) ? Date.parse(message.timestamp) : Number.NaN;
  if (!Number.isFinite(instant)) return void 0;
  return { index, channelId, instant, overridden: record !== void 0 };''', '''  const channelId = channelIdOf(message, item.channelId);
  const record = findRecord(source, channelId, message.id);
  const instant = record ? effectiveTimestampMs(record, settings) : messageInstantMs(message) ?? Number.NaN;
  if (!Number.isFinite(instant)) return void 0;
  return { index, channelId: isSnowflake(channelId) ? channelId : "", instant, overridden: record !== void 0 };''')

# 4) row hook: swap the INPUT message (type preserved), build the row, restore; fall back to the original on error
rep('''        () => (0, import_patcher.after)(prototype, "generate", (_args, row) => {
          if (options.rowStrategyEnabled()) {
            try {
              applyRowOverride(row, options.source, options.stats, options.settings());
            } catch (error) {
              options.onError(
                "Failed to apply a timestamp override to a message row",
                error
              );
            }
          }
          return row;
        })''', '''        () => (0, import_patcher.instead)(prototype, "generate", function(args, original, self) {
          const input = args[0];
          let restore;
          try {
            if (options.rowStrategyEnabled())
              restore = swapInputMessage(input, options.source, options.stats, options.settings());
          } catch (error) {
            restore = void 0;
            options.onError("Failed to apply a timestamp override before building a message row", error);
          }
          const receiver = self !== void 0 ? self : this;
          let row;
          try {
            row = Reflect.apply(original, receiver, args);
          } catch (error) {
            if (restore === void 0) throw error;
            input.message = restore;
            restore = void 0;
            options.onError("Discord could not build a row with the new timestamp, so the original is shown", error);
            row = Reflect.apply(original, receiver, args);
          } finally {
            if (restore !== void 0) {
              try {
                input.message = restore;
              } catch (error) {
              }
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
        })''')

# 5) store: lookup by message id (snowflakes are globally unique)
rep('''  let writeChain = Promise.resolve();
  function snapshot() {''', '''  let writeChain = Promise.resolve();
  let idIndex = null;
  function snapshot() {''')
rep('''  function notify() {
    for (const listener of listeners) {''', '''  function notify() {
    idIndex = null;
    for (const listener of listeners) {''')
rep('''        records.clear();
        for (const [key, record] of previous) records.set(key, record);''', '''        records.clear();
        for (const [key, record] of previous) records.set(key, record);
        idIndex = null;''')
rep('''    for (const [key, record] of Object.entries(result.document.overrides))
      records.set(key, record);''', '''    for (const [key, record] of Object.entries(result.document.overrides))
      records.set(key, record);
    idIndex = null;''')
rep('''    lookup(channelId, messageId) {
      if (!isSnowflake(channelId) || !isSnowflake(messageId)) return void 0;
      return records.get(overrideKey(channelId, messageId));
    },''', '''    lookup(channelId, messageId) {
      if (!isSnowflake(channelId) || !isSnowflake(messageId)) return void 0;
      return records.get(overrideKey(channelId, messageId));
    },
    lookupById(messageId) {
      if (!isSnowflake(messageId)) return void 0;
      if (idIndex === null) {
        idIndex = /* @__PURE__ */ new Map();
        for (const record of records.values())
          if (!idIndex.has(record.messageId)) idIndex.set(record.messageId, record);
      }
      return idIndex.get(messageId);
    },''')

# 6) redraw the visible message after an edit / restore / remove-all
rep('''    setPluginContext(context);
    await store.load();''', '''    setPluginContext(context);
    await store.load();
    const keyOf = (record) => `${record.channelId}:${record.messageId}`;
    let known = new Map(store.list().map((record) => [keyOf(record), record]));
    cleanup(
      store.subscribe(() => {
        try {
          const next = new Map(store.list().map((record) => [keyOf(record), record]));
          for (const [key, record] of next) {
            const before = known.get(key);
            if (before !== record) refreshMessage(record.channelId, record.messageId);
          }
          for (const [key, record] of known)
            if (!next.has(key)) refreshMessage(record.channelId, record.messageId);
          known = next;
        } catch (error) {
          logger.error("Could not refresh messages after a change", error);
        }
      })
    );''')

# 7) long-press menu: accept Date/moment timestamps and report what it is doing
rep('''function timestampActions(props) {
  const context = pluginContext();
  const message = props.message;
  if (!context || !context.store.loaded || !isRecord(message)) return void 0;
  const channelId = channelIdOf(message, props.channelId ?? props.channel_id ?? props.channel?.id);
  if (!isSnowflake(message.id) || !isSnowflake(channelId)) return void 0;
  if (typeof message.timestamp !== "string") return void 0;
  const id = message.id;''', '''function timestampActions(props) {
  menuDiag.opened++;
  const context = pluginContext();
  const message = props?.message;
  if (!context || !context.store.loaded) {
    noteMenu("the plugin was still loading");
    return void 0;
  }
  if (!isRecord(message)) {
    noteMenu("the menu had no message");
    return void 0;
  }
  const channelId = channelIdOf(message, props.channelId ?? props.channel_id ?? props.channel?.id);
  if (!isSnowflake(message.id) || !isSnowflake(channelId)) {
    noteMenu("could not read the message or channel id");
    return void 0;
  }
  const originalMs = messageInstantMs(message);
  if (originalMs === void 0) {
    noteMenu(`could not read the message time (timestamp is ${describeType(message.timestamp)})`);
    return void 0;
  }
  const guildId = props.channel?.guild_id ?? props.channel?.guildId ?? props.guildId;
  if (typeof guildId === "string" && guildId) guildByChannel.set(channelId, guildId);
  const id = message.id;''')
rep('''  const { authorName, content } = previewOf(message);''', '''  const { authorName, content } = previewOf(message);
  menuDiag.added++;
  noteMenu("Edit timestamp was added to the menu");''')
rep('''            originalTimestamp: record?.originalTimestamp ?? message.timestamp,''', '''            originalTimestamp: record?.originalTimestamp ?? toIsoString(originalMs),''')

# 8) sheet hook bookkeeping + tolerant sheet lookup
rep('''              if (group) tree = appendToActionSheet(tree, group);''', '''              if (group) {
                const next = appendToActionSheet(tree, group);
                if (next === tree) noteMenu("the menu layout was not recognised, so nothing could be added");
                tree = next;
              }''')
rep('''        if (typeof unpatch === "function") unpatches.push(unpatch);
      },
      { returnNamespace: true }''', '''        if (typeof unpatch === "function") unpatches.push(unpatch);
        menuDiag.hookFound = true;
      },
      { returnNamespace: true }''')
rep('''  const candidate = element;
  if (candidate.type === import_design2.Design.ActionSheet) return candidate;''', '''  const candidate = element;
  const sheetType = import_design2.Design.ActionSheet;
  if (sheetType != null && candidate.type === sheetType || isNamedActionSheet(candidate.type)) return candidate;''')
rep('''function findActionSheet(element) {''', '''function isNamedActionSheet(type) {
  try {
    return (typeof type === "function" || typeof type === "object" && type !== null) && (type.displayName === "ActionSheet" || type.name === "ActionSheet");
  } catch (error) {
    return false;
  }
}
function findActionSheet(element) {''')

# 9) settings diagnostics
rep('''      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
        import_design3.Design.TableRow,
        {
          label: "Storage",''', '''      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
        import_design3.Design.TableRow,
        {
          label: "Message menu",
          subLabel: `${menuDiag.hookFound ? "Hook installed" : "Hook not installed yet"}; opened ${menuDiag.opened} time(s), added ${menuDiag.added} time(s).${menuDiag.note ? " Last: " + menuDiag.note + "." : ""}`
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
        import_design3.Design.TableRow,
        {
          label: "Storage",''')
os.makedirs(out, exist_ok=True)
open(f"{out}/index.js", "w", encoding="utf-8").write(s)
print("fix applied")
