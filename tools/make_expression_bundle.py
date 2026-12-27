#!/usr/bin/env python3
# Turns the 1.2.6 ES-module bundle into a Revenge plugin script (an IIFE expression with lazy platform access).
import sys, re, json, os
src_dir, out_dir = sys.argv[1], sys.argv[2]
s = open(f"{src_dir}/index.js", encoding="utf-8").read()

def must(cond, msg):
    if not cond: raise SystemExit("PATCH ASSERTION FAILED: " + msg)

# 1) Revenge evaluates the script during PREINIT, where revenge.discord.* throw: nothing may touch them at top level.
shims = {}
for m in re.finditer(r'var (require_\w+) = __commonJS\(\{\s*"[^"]*"\(exports, module\) \{\s*module\.exports = (revenge[\w.]*);\s*\}\s*\}\);', s):
    shims[m.group(1)] = m.group(2)
must(len(shims) == 12, f"expected 12 shims, found {len(shims)}")
count = 0
def to_lazy(m):
    global count
    name, req = m.group(1), m.group(2)
    must(req in shims, "unknown shim " + req)
    count += 1
    return f"var {name} = __lazy(() => {shims[req]});"
s = re.sub(r'var (import_\w+) = __toESM\((require_\w+)\(\), 1\);', to_lazy, s)
must(count == 23, f"expected 23 imports rewritten, got {count}")
must("__toESM(require_" not in s, "a top-level __toESM(require_) is left")
helper = '''var __lazy = (resolve) => new Proxy({}, {
  get: (_, key) => {
    const target = resolve();
    return key === "default" ? target : target?.[key];
  },
  has: (_, key) => key === "default" || key in Object(resolve())
});
'''
anchor = "var __copyProps"
must(s.count(anchor) == 1, "anchor for helper")
s = s.replace(anchor, helper + anchor)
mapping = {}
def drop_destructure(m):
    holder = m.group(2)
    for part in m.group(1).split(","):
        part = part.strip()
        if not part: continue
        orig, _, local = part.partition(":")
        orig = orig.strip(); local = (local or orig).strip()
        mapping[local] = f"{holder}.Design.{orig}"
    return ""
s = re.sub(r'var\s*\{([^}]*)\}\s*=\s*(import_design\d*)\.Design;\n', drop_destructure, s)
must(len(mapping) == 19, f"expected 19 destructured names, got {len(mapping)}")
for local in sorted(mapping, key=len, reverse=True):
    s = re.sub(r'(?<![\w$.])' + re.escape(local) + r'(?![\w$])', mapping[local], s)
must(not re.search(r'var\s*\{[^}]*\}\s*=\s*import_', s), "a top-level destructure of an import remains")

# 2) Revenge runs `return <script>`: the file must be a single EXPRESSION yielding { default: options }.
tail = "export {\n  index_default as default\n};"
must(s.rstrip().endswith(tail), "unexpected export tail")
s = s.rstrip()[: -len(tail)].rstrip() + "\n  return { default: index_default };\n"
must(not re.search(r'^(import|export)\s', s, re.M), "stray import/export")
s = '(function () {\n"use strict";\n' + s + '})()\n'
os.makedirs(out_dir, exist_ok=True)
open(f"{out_dir}/index.js", "w", encoding="utf-8").write(s)
m = json.load(open(f"{src_dir}/manifest.json")); m["version"] = os.environ.get("PLUGIN_VERSION", "1.2.7")
open(f"{out_dir}/manifest.json", "w").write(json.dumps(m, indent=2))
print("patched ok; lazy imports:", count, "| lazified design names:", len(mapping))
