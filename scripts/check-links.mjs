// Checks that everything the site names on frentrip.com is in this checkout:
// the links, images, styles and share addresses of every page, the sitemap's
// addresses, and the `#part` of a link. Links to other sites are not visited.
//
//   node scripts/check-links.mjs
//
// Exit 1: something is missing. Node 18+, no packages.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SITE = 'https://frentrip.com';

/** Every checked-in file with this ending, as a path from the root. */
function filesEnding(ending, dir = ROOT) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return filesEnding(ending, path);
    return entry.name.endsWith(ending) ? [relative(ROOT, path).split(sep).join('/')] : [];
  });
}

const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const unescape = (text) =>
  text.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** These attributes, in any case, their value in either quotes or none. */
const attributes = (names) =>
  new RegExp(`\\s(${names})\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'gi');
const valueOf = (match) => unescape(match[2] ?? match[3] ?? match[4]);

const problems = [];
let checked = 0;

/** `base` is the address `file` is served at, which a relative path starts from. */
function check(file, address, base) {
  let url, target, part;
  try {
    url = new URL(address, base);
    target = decodeURIComponent(url.pathname).slice(1);
    part = decodeURIComponent(url.hash.slice(1));
  } catch {
    problems.push(`${file}: "${address}" is not an address`);
    return;
  }
  if (url.origin !== SITE) {
    // An old or mistyped spelling of our own address is not another site.
    if (/(^|\.)frentrip\.com$/.test(url.hostname) && url.hostname !== 'app.frentrip.com') {
      problems.push(`${file}: "${address}" should start with ${SITE}`);
    }
    return;
  }
  checked++;
  if (target === '' || target.endsWith('/')) target += 'index.html';
  const path = join(ROOT, target);
  if (existsSync(join(path, 'index.html'))) {
    problems.push(`${file}: "${address}" is a page: add the trailing slash`);
    return;
  }
  if (!existsSync(path) || !statSync(path).isFile()) {
    problems.push(`${file}: "${address}" does not exist`);
    return;
  }
  // `#top` is the top of any page.
  if (part && part.toLowerCase() !== 'top' && target.endsWith('.html') && !ids(target).has(part)) {
    problems.push(`${file}: "${address}" names no part of that page`);
  }
}

const idsOf = new Map();
function ids(file) {
  if (!idsOf.has(file)) {
    const found = [...read(file).matchAll(attributes('id'))];
    idsOf.set(file, new Set(found.map(valueOf)));
  }
  return idsOf.get(file);
}

function checkStyles(file, css, base) {
  for (const [, address] of css.matchAll(/url\(\s*["']?([^"')]+?)["']?\s*\)/g)) {
    check(file, address, base);
  }
}

for (const file of filesEnding('.html')) {
  // The 404 page is served at any mistyped address, however deep, so a relative
  // path in it breaks.
  const place = file === '404.html' ? 'no/such/page/' : file.replace(/(^|\/)index\.html$/, '$1');
  const base = `${SITE}/${place}`;
  const html = read(file).replace(/<!--[\s\S]*?-->/g, '');
  for (const match of html.matchAll(attributes('href|src|srcset|poster|content'))) {
    const name = match[1].toLowerCase();
    const value = valueOf(match);
    if (name === 'srcset') {
      for (const image of value.split(',')) check(file, image.trim().split(/\s+/)[0], base);
    } else if (name !== 'content') {
      check(file, value, base);
    } else if (/^https?:\/\/\S+$/.test(value)) {
      check(file, value, base);
    }
  }
  checkStyles(file, html, base);
  // Structured data, where every address is whole. A `#name` there is only a
  // label for the entry (its "@id"), not a part of the page.
  for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    for (const [, address] of json.matchAll(/"(https?:\/\/[^"\s#]+)(?:#[^"\s]*)?"/g)) check(file, address, base);
  }
}

for (const file of filesEnding('.css')) checkStyles(file, read(file), `${SITE}/${file}`);

for (const [, address] of read('sitemap.xml').matchAll(/<loc>([^<]*)<\/loc>/g)) {
  check('sitemap.xml', unescape(address), `${SITE}/`);
}
for (const [, address] of read('robots.txt').matchAll(/^Sitemap:\s*(\S+)/gim)) {
  check('robots.txt', address, `${SITE}/`);
}

if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log(`check-links: all ${checked} addresses on ${SITE} exist`);
