import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PROJECT_ROOT = path.resolve(__dirname, '..');

export const MODULE_ORDER = [
  "src/core/store.js",
  "src/core/registry.js",
  "src/modules/shortcut-blocker.js",
  "src/modules/block-promoted.js",
  "src/modules/block-short-video.js",
  "src/ui/panel.js",
  "src/main.js",
];

function toPosix(p) { return p.split(path.sep).join('/'); }

function transformModule(id, source) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  const exported = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const lineNo = idx + 1;

    if (/^import\b/.test(line)) {
      const m = line.match(/^import\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?\s*$/);
      if (!m) throw new Error('Unsupported import syntax in ' + id + ':' + lineNo + ': ' + line);
      const spec = m[2];
      if (!spec.startsWith('./') && !spec.startsWith('../')) {
        throw new Error('Only relative module imports are allowed in ' + id + ': ' + spec);
      }
      const resolved = toPosix(path.posix.normalize(path.posix.join(path.posix.dirname(id), spec)));
      const bindings = m[1].split(',').map(s => s.trim()).filter(Boolean).map(part => {
        const asMatch = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
        return asMatch ? (asMatch[1] + ': ' + asMatch[2]) : part;
      });
      out.push('const { ' + bindings.join(', ') + ' } = __require(' + JSON.stringify(resolved) + ');');
      continue;
    }

    if (/^export\b/.test(line)) {
      const decl = line.match(/^export\s+(?:async\s+function|function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/);
      if (decl) {
        exported.push(decl[1]);
        out.push(line.replace(/^export\s+/, ''));
        continue;
      }
      const named = line.match(/^export\s*\{([^}]+)\};?\s*$/);
      if (named) {
        named[1].split(',').map(s => s.trim()).filter(Boolean).forEach(n => exported.push(n));
        continue;
      }
      throw new Error('Unsupported export syntax in ' + id + ':' + lineNo + ': ' + line);
    }

    out.push(line);
  }

  const uniq = Array.from(new Set(exported));
  const assign = 'Object.assign(__exports, {' + uniq.map(n => JSON.stringify(n) + ': ' + n).join(', ') + '});';
  return { body: out.join('\n'), assign, exports: uniq };
}

export function build(options = {}) {
  const rootDir = options.rootDir || PROJECT_ROOT;
  const metadata = fs.readFileSync(path.join(rootDir, 'src/metadata.txt'), 'utf8').replace(/\r\n/g, '\n').trim();
  const chunks = [];
  chunks.push(metadata);
  chunks.push('');
  chunks.push('/** 本文件由 scripts/build.mjs 自动生成，请勿直接手改；源码位于 src/ 目录。 */');
  chunks.push('(function () {');
  chunks.push('  "use strict";');
  chunks.push('  const __defs = Object.create(null);');
  chunks.push('  const __cache = Object.create(null);');
  chunks.push('  function __define(id, factory) { __defs[id] = factory; }');
  chunks.push('  function __require(id) {');
  chunks.push('    if (!(id in __cache)) {');
  chunks.push('      if (!(id in __defs)) throw new Error("Bundle module missing: " + id);');
  chunks.push('      const exports = {};');
  chunks.push('      __cache[id] = exports;');
  chunks.push('      __defs[id](exports, __require);');
  chunks.push('    }');
  chunks.push('    return __cache[id];');
  chunks.push('  }');
  chunks.push('');

  for (const id of MODULE_ORDER) {
    const abs = path.join(rootDir, id);
    const src = fs.readFileSync(abs, 'utf8');
    const mod = transformModule(id, src);
    chunks.push('  __define(' + JSON.stringify(id) + ', function (__exports, __require) {');
    chunks.push(mod.body.split('\n').map(l => l ? '    ' + l : '').join('\n'));
    chunks.push('    ' + mod.assign);
    chunks.push('  });');
    chunks.push('');
  }

  chunks.push('  __require(' + JSON.stringify('src/main.js') + ');');
  chunks.push('})();');
  chunks.push('');

  const code = chunks.join('\n');
  const outPath = path.join(rootDir, 'bili-toolkit.user.js');
  if (options.write !== false) fs.writeFileSync(outPath, code, 'utf8');
  return { code, outPath, bytes: Buffer.byteLength(code, 'utf8') };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const r = build();
  console.log('Built ' + r.outPath + ' (' + r.bytes + ' bytes)');
}
