/* Bundle the whole game into one offline HTML file. Run: node tools/build-single.cjs */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const OUT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'face-print-level-01.html');

function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function inlineJs(src) { return src.replace(/<\/script/gi, '<\\/script'); }

let html = read('index.html');
const css = read('css/sim.css');
const img = fs.readFileSync(path.join(ROOT, 'assets', 'archive-source.png')).toString('base64');
const dataUri = 'data:image/png;base64,' + img;

function replaceOnce(haystack, needle, replacement, label) {
  const at = haystack.indexOf(needle);
  if (at < 0) throw new Error('build-single: could not find ' + label);
  if (haystack.indexOf(needle, at + needle.length) >= 0) throw new Error('build-single: multiple matches for ' + label);
  return haystack.slice(0, at) + replacement + haystack.slice(at + needle.length);
}

html = replaceOnce(html, '<link rel="stylesheet" href="css/sim.css">', '<style>\n' + css + '\n</style>', 'stylesheet link');
html = replaceOnce(html, '<script>window.FACE_ARCHIVE_SRC = "assets/archive-source.png";</script>',
  '<script>window.FACE_ARCHIVE_SRC = "' + dataUri + '";</script>', 'archive source constant');
html = replaceOnce(html, '<img src="assets/archive-source.png"', '<img src="' + dataUri + '"', 'archive image tag');
html = html.split('src="assets/archive-source.png"').join('src="' + dataUri + '"');
const scripts = ['js/sim-core.js', 'js/art.js', 'js/app.js']
  .map((rel) => '<script>\n/* ---- ' + rel + ' ---- */\n' + inlineJs(read(rel)) + '\n</script>')
  .join('\n');
const oldScripts = '<script src="js/sim-core.js"></script>\n<script src="js/art.js"></script>\n<script src="js/app.js"></script>';
html = replaceOnce(html, oldScripts, scripts, 'script tags');

if (/<script[^>]+\bsrc=/.test(html) || /<link[^>]+\bhref=/.test(html) || /<img[^>]+\bsrc="(?!data:)/.test(html)) {
  const leftovers = (html.match(/<script[^>]+\bsrc=[^>]*>|<link[^>]+\bhref=[^>]*>|<img[^>]+\bsrc="(?!data:)[^>]*>/g) || []).slice(0, 6);
  throw new Error('build-single: an external local asset reference was left behind: ' + leftovers.join(' | ').slice(0, 600));
}
fs.writeFileSync(OUT, html, 'utf8');
console.log(JSON.stringify({ out: OUT, bytes: Buffer.byteLength(html), kb: Math.round(Buffer.byteLength(html) / 1024) }));
