#!/usr/bin/env node
/**
 * assemble.cjs — build the standalone www/ tree for the VOCAB + Focus
 * Study app from a live-site snapshot tree.
 *
 *   node tools/assemble.cjs --site <path-to-snapshot-tree> [--out <dir>]
 *
 * The snapshot tree mirrors the site layout (vocab/, study/, shared/,
 * plus the cross-room data files study reads as material). The app
 * repo does not own the site content; this script copies the decided
 * file set (see ../bundle/bundle-files.json once generated, and
 * ../../BUNDLE.md for the inclusion/exclusion rationale), then:
 *   1. writes the app launcher (www/index.html, draft design),
 *   2. copies native/native-shell.js into www/ and loads it from the
 *      <head> of every bundled room page,
 *   3. applies tools/standalone-transform.cjs (cross-room page links
 *      cut or rewritten to the launcher / sibling room).
 *
 * Excluded on purpose: the 3,854 cross-room photo files referenced by
 * study/data-img.js (~500 MB estimated). The study renderer hides
 * figures whose image fails to load, and native-shell.js rewrites
 * failed same-origin media to the live origin when online. The photos
 * are registered as OTA asset candidates (playbook pattern 1).
 */
const fs = require('fs');
const path = require('path');
const { applyStandaloneTransform } = require('./standalone-transform.cjs');

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : dflt;
}
const siteDir = arg('site', null);
if (!siteDir) { console.error('error: --site <snapshot-tree> is required'); process.exit(1); }
const siteRoot = path.resolve(siteDir);
const outDir = path.resolve(arg('out', path.join(__dirname, '..', 'www')));

const INCLUDE_DIRS = ['vocab', 'study', 'shared'];
const INCLUDE_FILES = [
  'comics/studies-data.js', 'games/data-study.js', 'law/law-data.js',
  'math/data-study.js', 'netcult/data.js', 'papers/academy-data.js',
  'apple-touch-icon.png',
  // study's economics discipline fetches this page at runtime and
  // parses window.__ATLAS_DATA__ out of it (ja/en path). It is bundled
  // as a DATA source only — never navigated to.
  'free-atlas/index.html',
];
// free-atlas per-language data actually present in the snapshot
// (ja/en are 404 on the live site — see AUDIT.md V9).

function copyRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  let n = 0;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dest, e.name);
    if (e.isDirectory()) { fs.mkdirSync(d, { recursive: true }); n += copyRecursive(s, d); }
    else if (e.isFile()) { fs.copyFileSync(s, d); n++; }
  }
  return n;
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
let copied = 0;
for (const d of INCLUDE_DIRS) copied += copyRecursive(path.join(siteRoot, d), path.join(outDir, d));
if (fs.existsSync(path.join(siteRoot, 'free-atlas'))) copied += copyRecursive(path.join(siteRoot, 'free-atlas'), path.join(outDir, 'free-atlas'));
for (const f of INCLUDE_FILES) {
  const s = path.join(siteRoot, f);
  if (!fs.existsSync(s)) { console.error('error: snapshot is missing ' + f); process.exit(1); }
  fs.mkdirSync(path.dirname(path.join(outDir, f)), { recursive: true });
  fs.copyFileSync(s, path.join(outDir, f)); copied++;
}

// 1. Launcher (DRAFT design — see DECISIONS.md item 5).
const launcher = `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>VOCAB＋集中学習</title>
<script src="native-shell.js"></script>
<style>
  :root { color-scheme: light dark; }
  body { margin:0; font-family: -apple-system, "Hiragino Sans", sans-serif; background:#F5F1E8; color:#22252A;
         min-height:100vh; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:20px; padding:24px; box-sizing:border-box; }
  @media (prefers-color-scheme: dark) { body { background:#17181C; color:#EDEDEA; } .tile { background:#232529; color:#EDEDEA; } }
  h1 { font-size:22px; margin:0; letter-spacing:.04em; }
  p.sub { margin:0; opacity:.65; font-size:13px; }
  .tiles { display:flex; flex-direction:column; gap:14px; width:100%; max-width:420px; }
  .tile { display:block; text-decoration:none; background:#FFFFFF; color:#22252A; border-radius:16px; padding:22px 20px;
          box-shadow:0 2px 10px rgba(0,0,0,.08); }
  .tile b { font-size:19px; display:block; margin-bottom:6px; }
  .tile span { font-size:13px; opacity:.7; line-height:1.5; display:block; }
</style>
</head>
<body>
  <h1>VOCAB＋集中学習</h1>
  <p class="sub">STUDIO の2つの学習室を1つのアプリに。</p>
  <div class="tiles">
    <a class="tile" href="vocab/index.html"><b>VOCAB</b><span>16,026語・48ジャンルの単語帳。頻度順の並びと語源・意味の補助つき。</span></a>
    <a class="tile" href="study/index.html"><b>集中学習</b><span>22学問の集中学習。診断→分割学習→Final Test、間隔反復（SRS）つき。</span></a>
  </div>
</body>
</html>
`;
fs.writeFileSync(path.join(outDir, 'index.html'), launcher);

// 2. native-shell into www root + <head> injection for room pages.
fs.copyFileSync(path.join(__dirname, '..', 'native', 'native-shell.js'), path.join(outDir, 'native-shell.js'));
function injectShell(htmlFile, srcPath) {
  let html = fs.readFileSync(htmlFile, 'utf8');
  if (html.includes('native-shell.js')) return false;
  html = html.replace(/<head([^>]*)>/i, '<head$1>\n<script src="' + srcPath + '"></script>');
  fs.writeFileSync(htmlFile, html);
  return true;
}
let injected = 0;
for (const room of ['vocab', 'study']) {
  const p = path.join(outDir, room, 'index.html');
  if (fs.existsSync(p) && injectShell(p, '../native-shell.js')) injected++;
}

// 3. Standalone transform (link cutting / rewriting + verification scan).
const report = applyStandaloneTransform(outDir);

let bytes = 0, files = 0;
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { files++; bytes += fs.statSync(p).size; } } })(outDir);
console.log(JSON.stringify({ copied, injected, files, bytes, transform: report }, null, 1));
