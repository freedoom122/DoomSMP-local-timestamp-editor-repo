// Same options as revenge-plugin-cli's hermes-swc plugin
const swc = require('@swc/core'); const fs = require('fs');
const [,, inp, outp] = process.argv;
const code = fs.readFileSync(inp, 'utf8');
const r = swc.transformSync(code, {
  filename: 'index.js', isModule: false, sourceMaps: false,
  jsc: { parser: { syntax: 'ecmascript' }, transform: { react: { runtime: 'automatic' } } },
  env: {
    targets: 'fully supports es6',
    include: ['transform-arrow-functions','transform-async-generator-functions','transform-block-scoping','transform-classes','transform-duplicate-named-capturing-groups-regex','transform-named-capturing-groups-regex'],
    exclude: ['transform-async-to-generator','transform-exponentiation-operator','transform-logical-assignment-operators','transform-nullish-coalescing-operator','transform-numeric-separator','transform-object-rest-spread','transform-optional-catch-binding','transform-optional-chaining','transform-parameters','transform-template-literals'],
  },
});
fs.writeFileSync(outp, r.code);
