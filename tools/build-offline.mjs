#!/usr/bin/env node
// Builds ONE self-contained HTML file (inline CSS, one classic <script>, no modules, no external
// resources) from the editable source in docs/, and writes the same bytes to two places:
//   index.html                    the entry point: GitHub Pages (branch, folder "/ (root)") and double-click
//   offline/printer-postman.html  the same file, kept at its old path for the launcher script
// It works when double-clicked / opened as file:///..., where browsers refuse <script type="module">.
// docs/ stays the source (and still works over http); run this after editing anything in docs/.
//
//   node tools/build-offline.mjs            write both files
//   node tools/build-offline.mjs --check    exit 1 if either file is not up to date
//
// Dependency-free (Node 18+). Output is deterministic: no dates, no random ids, sorted by dependency.
//
// How the bundling works (the docs/js sources are plain ES modules in a tiny, regular style):
//   - static `import {a, b as c} from './x.js'` / `import * as ns from` / `import './x.js'` are resolved
//     relative to the importing file and become destructuring of the other module's export object;
//   - `export const|function|async function|class|let|var NAME` and `export {a, b as c}` are collected
//     and returned from the module's function;
//   - dynamic `import('./x.js')` with a string literal becomes Promise.resolve().then(() => <module>);
//     the target is bundled too;
//   - modules run once, in dependency order, each in its own strict-mode function scope, so names never clash;
//   - anything the bundler does not understand (export default, `export let`, import cycles, leftover
//     import/export lines) is a build error rather than a silent mis-bundle.
// Exported bindings are const/function only (checked), so copying them at import time keeps ES semantics.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs');
const OUTS = [path.join(ROOT, 'index.html'), path.join(ROOT, 'offline', 'printer-postman.html')];
const fail = m => { console.error('build-offline: ' + m); process.exit(2); };

/* ---------- module graph ---------- */
const mods = new Map(); // id (docs-relative posix path) -> {id, deps:Set, code, exports:[]}
const idOf = abs => path.relative(DOCS, abs).split(path.sep).join('/');
const resolveSpec = (fromId, spec) => {
  if (!/^\.\.?\//.test(spec)) fail(`${fromId}: only relative imports are supported (got '${spec}')`);
  const abs = path.resolve(DOCS, path.dirname(fromId), spec);
  if (!abs.startsWith(DOCS + path.sep)) fail(`${fromId}: import '${spec}' leaves docs/`);
  if (!fs.existsSync(abs)) fail(`${fromId}: cannot find '${spec}'`);
  return idOf(abs);
};
const names = list => list.split(',').map(s => s.trim()).filter(Boolean).map(s => {
  const m = s.match(/^([\w$]+)(?:\s+as\s+([\w$]+))?$/); if (!m) fail('bad specifier list: ' + list);
  return [m[1], m[2] || m[1]];
});
const varOf = id => '__m_' + id.replace(/[^\w]/g, '_');

function load(id) {
  if (mods.has(id)) return mods.get(id);
  let src = fs.readFileSync(path.join(DOCS, id), 'utf8');
  const mod = {id, deps: new Set(), code: '', exports: []};
  mods.set(id, mod);
  // static imports (always at the start of a line in these sources)
  src = src.replace(/^import\s+(?:([\s\S]*?)\s+from\s+)?(['"])([^'"]+)\2\s*;?[ \t]*$/gm, (all, clause, q, spec) => {
    const dep = resolveSpec(id, spec); mod.deps.add(dep); load(dep);
    if (!clause) return '/* import ' + spec + ' */';
    const v = varOf(dep); let m;
    if ((m = clause.match(/^\{([\s\S]*)\}$/))) for (const [a] of names(m[1])) (mod.wants ||= []).push([a, dep]);
    if ((m = clause.match(/^\*\s+as\s+([\w$]+)$/))) return `const ${m[1]}=${v};`;
    if ((m = clause.match(/^\{([\s\S]*)\}$/))) return 'const {' + names(m[1]).map(([a, b]) => a === b ? a : `${a}:${b}`).join(',') + `}=${v};`;
    return fail(`${id}: unsupported import clause '${clause}'`);
  });
  // exports
  src = src.replace(/^export\s+(const|let|var|function\*?|async\s+function|class)\s+([\w$]+)/gm, (all, kind, name) => {
    if (kind === 'let' || kind === 'var') fail(`${id}: 'export ${kind} ${name}' is a live binding the bundler cannot preserve; use const`);
    mod.exports.push([name, name]); return all.slice('export '.length);
  });
  src = src.replace(/^export\s*\{([^}]*)\}\s*;?[ \t]*$/gm, (all, list) => { for (const [a, b] of names(list)) mod.exports.push([a, b]); return ''; });
  if (/^export\s+default\b/m.test(src)) fail(`${id}: export default is not supported`);
  // dynamic import('./x.js')
  src = src.replace(/\bimport\(\s*(['"])([^'"]+)\1\s*\)/g, (all, q, spec) => {
    const dep = resolveSpec(id, spec); mod.deps.add(dep); load(dep); return `Promise.resolve().then(()=>${varOf(dep)})`;
  });
  if (/^\s*import\s*[{*'"\w]/m.test(src.replace(/\/\/.*$/gm, '')) && /^import\s/m.test(src)) fail(`${id}: an import statement was not understood`);
  if (/^export\s/m.test(src)) fail(`${id}: an export statement was not understood`);
  if (/\bimport\.meta\b/.test(src)) fail(`${id}: import.meta is not available in a classic script`);
  mod.code = src;
  return mod;
}

/* Multi-name exports such as `export const A={...},B={...};` : find the extra declarators with a tiny scanner. */
function extraDeclarators(src, firstName) {
  // find the statement that starts `const firstName` at a line start, then scan to its end at depth 0
  const m = new RegExp('^const\\s+' + firstName.replace(/\$/g, '\\$') + '\\b', 'm').exec(src); if (!m) return [];
  const out = []; let i = m.index + 'const'.length, depth = 0, str = null, esc = false, expectName = true, tpl = [];
  for (; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (str) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === str) str = null; else if (str === '`' && c === '$' && n === '{') { tpl.push(depth); depth++; i++; str = null; } continue; }
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { i = src.indexOf('*/', i + 2) + 1; continue; }
    if (c === '"' || c === "'" || c === '`') { str = c; continue; }
    if (c === '/' && /[=(,:;!&|?{}\[]\s*$/.test(src.slice(Math.max(0, i - 3), i)) && !/[*\/]/.test(n || '')) { // regex literal
      i++; let cls = false; for (; i < src.length; i++) { if (src[i] === '\\') i++; else if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false; else if (src[i] === '/' && !cls) break; } continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { depth--; if (c === '}' && tpl.length && depth === tpl[tpl.length - 1]) { tpl.pop(); str = '`'; } }
    else if (c === ';' && depth === 0) break;
    else if (c === '\n' && depth === 0 && /[;)\]}'"`\w$]\s*$/.test(src.slice(Math.max(0, i - 40), i)) && !/[,=({\[+\-*/&|?:]\s*$/.test(src.slice(Math.max(0, i - 40), i))) { /* ASI end: sources end statements with ; */ break; }
    else if (c === ',' && depth === 0) { const mm = /^\s*([\w$]+)\s*=/.exec(src.slice(i + 1)); if (mm) out.push(mm[1]); }
  }
  return out;
}

/* ---------- order (dependencies first), cycle check ---------- */
function order(entry) {
  const done = new Set(), stack = [], list = [];
  (function visit(id) {
    if (done.has(id)) return;
    if (stack.includes(id)) fail('import cycle: ' + [...stack, id].join(' -> '));
    stack.push(id);
    for (const d of [...mods.get(id).deps].sort()) visit(d);
    stack.pop(); done.add(id); list.push(id);
  })(entry);
  return list;
}

/* ---------- page ---------- */
const tpl = fs.readFileSync(path.join(DOCS, 'index.html'), 'utf8');
const links = [...tpl.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"\s*>\s*\n?/g)];
const scripts = [...tpl.matchAll(/<script\s+type="module"\s+src="([^"]+)"\s*><\/script>/g)];
if (scripts.length !== 1) fail('docs/index.html must have exactly one <script type="module" src=...>');
const entry = idOf(path.resolve(DOCS, scripts[0][1]));
load(entry);
for (const m of mods.values()) for (const [first] of m.exports.slice()) { /* extras for multi-declarator exports */
  for (const x of extraDeclarators(m.code, first)) if (!m.exports.some(e => e[0] === x)) m.exports.push([x, x]);
}
const sorted = order(entry);
for (const m of mods.values()) for (const [name, dep] of m.wants || []) // every imported name must be exported by its module
  if (!mods.get(dep).exports.some(e => e[1] === name)) fail(`${m.id}: '${name}' is not exported by ${dep} (or the bundler could not see it)`);

let js = '"use strict";\n/* Generated by tools/build-offline.mjs from docs/js. Do not edit; edit docs/ and rebuild. */\n';
for (const id of sorted) {
  const m = mods.get(id);
  js += `\n/* ---- ${id} ---- */\nconst ${varOf(id)}=(()=>{"use strict";\n${m.code.replace(/\s+$/, '')}\nreturn {${m.exports.map(([a, b]) => a === b ? a : `${b}:${a}`).join(',')}};\n})();\n`;
}
js = js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

let css = '';
for (const l of links) css += `/* ${l[1]} */\n` + fs.readFileSync(path.join(DOCS, l[1]), 'utf8').replace(/\s+$/, '') + '\n';
css = css.replace(/<\/style/gi, '<\\/style');

const hash = 'sha256-' + crypto.createHash('sha256').update(js, 'utf8').digest('base64');
// The session helper (docs/js/session.js) runs inline inside a sandboxed srcdoc frame, which inherits this policy:
// its exact text must be allowed by hash too.
const helper = /\/\*HELPER-START\*\/\s*const HELPER_JS=`([^`]*)`;\s*\/\*HELPER-END\*\//.exec(js);
if (/HELPER-START/.test(js) && !helper) fail('could not read the HELPER_JS block of docs/js/session.js');
if (helper && /[\\$]|<\/script/i.test(helper[1].replace(/\$\{/g, '$&'))) fail('HELPER_JS must not contain backslashes, dollar signs or a closing script tag');
const helperHash = helper ? " 'sha256-" + crypto.createHash('sha256').update(helper[1], 'utf8').digest('base64') + "'" : '';
const csp = `default-src 'none'; script-src '${hash}'${helperHash}; style-src 'unsafe-inline'; img-src data:; connect-src http: https:; base-uri 'none'; form-action 'none'; object-src 'none'`;

let html = tpl;
html = html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, `<meta http-equiv="Content-Security-Policy" content="${csp}">`);
if (!html.includes(csp)) fail('could not find the CSP <meta> in docs/index.html');
html = html.replace(links[0][0], `<style>\n${css}</style>\n`);
for (const l of links.slice(1)) html = html.replace(l[0], '');
html = html.replace(scripts[0][0], () => `<script>${js}</script>`);
html = html.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n<!-- Printer Postman, single-file build (index.html = offline/printer-postman.html). Generated by tools/build-offline.mjs from docs/. Open it from disk (file://) or serve it as the site root. -->');
if (/<script[^>]*\ssrc=|<link[^>]*\shref=(?!"data:)/.test(html)) fail('the output still references an external file');

const rel = f => path.relative(ROOT, f);
if (process.argv.includes('--check')) {
  const stale = OUTS.filter(f => !fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== html);
  if (stale.length) { console.error('build-offline: out of date: ' + stale.map(rel).join(', ') + '. Run: node tools/build-offline.mjs'); process.exit(1); }
  console.log(OUTS.map(rel).join(' and ') + ' are up to date (' + sorted.length + ' modules).'); process.exit(0);
}
for (const f of OUTS) { fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, html); }
console.log(`wrote ${OUTS.map(rel).join(' and ')}: ${html.length} bytes each, ${sorted.length} modules, script ${hash}`);
