#!/usr/bin/env node
/**
 * standalone-transform.cjs — make the bundled VOCAB + Focus Study pages
 * work as a standalone app. Runs on the assembled www/ tree (app-side
 * copies only; the live website is never modified).
 *
 * Modelled on the MEDICINE app's standalone-transform.cjs.
 *
 * What it does, per HTML page under vocab/ and study/:
 *  1. Portal returns (href="../") are rewritten to the app launcher
 *     (href="../index.html").
 *  2. Links to rooms that are NOT in the bundle are cut:
 *     ../fillers/ (vocab footer) and ../netcult/ (study) anchors are
 *     removed entirely.
 *  3. The sibling-room link vocab -> ../study/ is kept (study IS in the
 *     bundle) but rewritten to ../study/index.html so it resolves in
 *     the WebView's file context.
 *  4. study's link to ../free-atlas/index.html (the FREE ATLAS room
 *     page) is cut; the free-atlas *data* files stay bundled, only the
 *     page link goes.
 *  5. The STUDIO PWA install script (../shared/app-install.js) is
 *     dropped from bundled pages — an installed app must not prompt
 *     to "install" itself. The app-side native-shell.js is loaded
 *     instead (injected by assemble.cjs).
 *
 * Data references are NOT touched: study's material data files
 * (../comics/studies-data.js etc.) are bundled, and data-img.js image
 * URLs pointing at other rooms' photos stay as-is — those photos are
 * excluded from the bundle on purpose (see BUNDLE.md) and the study
 * renderer hides figures whose image fails to load.
 *
 * After transforming, the tree is scanned: any surviving page link to
 * a non-bundled room fails the build loudly.
 *
 * Usage: node tools/standalone-transform.cjs --www <www-dir>
 * Export: applyStandaloneTransform(wwwDir) -> report object.
 */
const fs = require('fs');
const path = require('path');

const NON_BUNDLED_ROOMS = ['fillers', 'netcult', 'anime', 'brain', 'film', 'comics', 'sound', 'hands', 'art', 'games', 'law', 'math', 'papers', 'medicine-guide', 'cocktails', 'cosmos', 'earth', 'travel', 'tobacco', 'manner', 'civ', 'free-atlas'];

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile()) out.push(p);
  }
  return out;
}

function transformHtml(html) {
  const changes = [];
  // 2. Cut anchors to non-bundled rooms.
  // netcult: remove the whole anchor (nothing else references it).
  html = html.replace(/<a\b[^>]*href="\.\.\/netcult\/"[^>]*>[\s\S]*?<\/a>/g, () => {
    changes.push('cut-link-netcult'); return '';
  });
  // fillers: vocab/app.js writes textContent into spans inside these
  // anchors ($('footFillers') / $('bandFillersText')), so the elements
  // must stay in the DOM — hide the anchor and neutralize its href
  // instead of removing it.
  html = html.replace(/<a\b([^>]*?)href="\.\.\/fillers\/"([^>]*)>/g, (m, pre, post) => {
    changes.push('hide-link-fillers');
    return '<a' + pre + 'href="#" data-cut="fillers" style="display:none" aria-hidden="true"' + post + '>';
  });
  // 4. study -> free-atlas room page link: cut the anchor.
  html = html.replace(/<a\b[^>]*href="\.\.\/free-atlas\/index\.html"[^>]*>[\s\S]*?<\/a>/g, () => {
    changes.push('cut-link-free-atlas'); return '';
  });
  // 3. Sibling room kept: ../study/ -> ../study/index.html
  html = html.replace(/href="\.\.\/study\/"/g, () => { changes.push('sibling-study'); return 'href="../study/index.html"'; });
  // 1. Portal returns -> app launcher.
  html = html.replace(/href="\.\.\/"/g, () => { changes.push('portal-to-launcher'); return 'href="../index.html"'; });
  // 5. Drop the STUDIO PWA install prompt script.
  html = html.replace(/<script[^>]*src="\.\.\/shared\/app-install\.js"[^>]*>\s*<\/script>\s*/g, () => {
    changes.push('drop-app-install'); return '';
  });
  // 5b. vocab/index.html calls LayerAppInstall.mount({}) unguarded
  // (study guards its own call). With the script dropped, guard the
  // call the same way study does so the page does not throw.
  html = html.replace(/<script>LayerAppInstall\.mount\(\{\}\);<\/script>/g, () => {
    changes.push('guard-app-install-call');
    return '<script>if(window.LayerAppInstall) LayerAppInstall.mount({});</script>';
  });
  return { html, changes };
}

function applyStandaloneTransform(wwwDir) {
  const report = { pages: [] };
  for (const room of ['vocab', 'study']) {
    const dir = path.join(wwwDir, room);
    if (!fs.existsSync(dir)) throw new Error(room + ' not found in ' + wwwDir);
    for (const file of walk(dir, []).filter(f => /\.html?$/i.test(f))) {
      const before = fs.readFileSync(file, 'utf8');
      const { html, changes } = transformHtml(before);
      if (changes.length) {
        fs.writeFileSync(file, html);
        report.pages.push({ file: path.relative(wwwDir, file), changes });
      }
    }
  }
  // JS-side link generation: vocab/app.js builds a source link to
  // ../netcult/#<id> for the 2 records carrying an `nc` cross-reference.
  // The netcult room is not in the bundle, so the generated href is
  // neutralized to an in-page '#'. (The cross-reference data itself is
  // kept; only the dead-end navigation goes.)
  const appJs = path.join(wwwDir, 'vocab', 'app.js');
  if (fs.existsSync(appJs)) {
    const js = fs.readFileSync(appJs, 'utf8');
    if (js.includes('../netcult/#')) {
      fs.writeFileSync(appJs, js.replace(/\.\.\/netcult\/#/g, '#'));
      report.pages.push({ file: 'vocab/app.js', changes: ['neutralize-netcult-srclink'] });
    }
  }
  // Verification scan: page links (href) to non-bundled rooms must not survive.
  const offenders = [];
  const re = new RegExp('href="\\.\\./(' + NON_BUNDLED_ROOMS.join('|') + ')/', 'g');
  // Scan scope: the app's own pages only. free-atlas/index.html is
  // bundled as a data source (study parses __ATLAS_DATA__ out of it)
  // and is never rendered as a page, so its own room links are inert.
  const scanFiles = [path.join(wwwDir, 'index.html'),
    ...walk(path.join(wwwDir, 'vocab'), []), ...walk(path.join(wwwDir, 'study'), [])];
  for (const file of scanFiles) {
    if (!/\.(html?|js)$/i.test(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    let m; re.lastIndex = 0;
    while ((m = re.exec(text))) offenders.push(path.relative(wwwDir, file) + ' -> ../' + m[1] + '/');
  }
  report.offenders = offenders;
  if (offenders.length) throw new Error('standalone transform verification failed:\n' + offenders.join('\n'));
  return report;
}

if (require.main === module) {
  const i = process.argv.indexOf('--www');
  const wwwDir = i >= 0 ? process.argv[i + 1] : path.join(__dirname, '..', 'www');
  const report = applyStandaloneTransform(path.resolve(wwwDir));
  console.log(JSON.stringify(report, null, 1));
}
module.exports = { applyStandaloneTransform };
