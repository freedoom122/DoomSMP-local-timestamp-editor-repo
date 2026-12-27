#!/usr/bin/env python3
# Composes the legacy (Vendetta-style) plugin script: compatibility layer + tested core.
import sys
core_path, facade_path, out_path, version = sys.argv[1:5]
core = open(core_path, encoding="utf-8").read().strip().rstrip(";").strip()
facade = open(facade_path, encoding="utf-8").read().replace("__VERSION__", version)
assert core.startswith("(function") and core.endswith("})()"), "core must be an IIFE expression"
script = ('(function () {\n"use strict";\n' + facade + '\nvar __core = ' + core + ';\n'
          'return __legacyInstance(__core.default);\n})()\n')
open(out_path, "w", encoding="utf-8").write(script)
print("composed", len(script), "bytes")
