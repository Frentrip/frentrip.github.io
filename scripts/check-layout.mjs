// Checks every page at 320 CSS pixels wide, with the browser's text size at its
// default (16px) and doubled (32px), as someone who needs large text sees it:
//
// - the text follows the browser's size;
// - the page never scrolls sideways (a wide table scrolls inside itself);
// - a button's words stay whole;
// - Tab reaches every link, in order, each on screen with a visible outline;
// - a table that scrolls can be scrolled with the keyboard.
//
//   node scripts/check-layout.mjs
//
// It does not see text cut off inside its own box, or a fixed text size anywhere
// but on the page's main text (`body`): look for those yourself.
//
// On Linux it uses one font, DejaVu Sans, so the result does not change with the
// fonts installed. It is wide, so a page that fits in it fits in most.
//
// Exit 1: a page fails. Exit 2: it could not check. Needs Node 22+, Chrome or
// Chromium (its path in CHROME, if it is not found) and, on Linux, DejaVu Sans
// (fonts-dejavu-core on Debian and Ubuntu), but no packages. It serves this
// checkout itself and visits nothing else.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WIDTH = 320;
const TEXT_SIZES = [16, 32];

// Every page in the sitemap, which build-blog.mjs keeps complete, and the 404
// page at an address several levels deep, as GitHub Pages serves it.
const PAGES = [
  ...readFileSync(join(ROOT, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g),
].map((m) => new URL(m[1]).pathname);
PAGES.push('/no/such/page/');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const server = createServer((req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path.endsWith('/')) path += 'index.html';
  let file = join(ROOT, path);
  const found = existsSync(file) && statSync(file).isFile();
  if (!found) file = join(ROOT, '404.html');
  res.writeHead(found ? 200 : 404, { 'content-type': TYPES[extname(file)] ?? 'text/plain' });
  res.end(readFileSync(file));
});

// --- Chrome, over its debugging port ---------------------------------------

const CANDIDATES = [
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];

const LINUX = process.platform === 'linux';

/** Fontconfig settings that hide every font but DejaVu Sans. */
const ONE_FONT = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>
  <selectfont>
    <acceptfont>
      <pattern><patelt name="family"><string>DejaVu Sans</string></patelt></pattern>
    </acceptfont>
    <rejectfont>
      <pattern><patelt name="scalable"><bool>true</bool></patelt></pattern>
      <pattern><patelt name="scalable"><bool>false</bool></patelt></pattern>
    </rejectfont>
  </selectfont>
</fontconfig>`;

async function startChrome(profile) {
  const path = process.env.CHROME || CANDIDATES.find((c) => existsSync(c));
  if (!path) throw new Error('No Chrome found. Set CHROME to its path.');
  if (!existsSync(path)) throw new Error(`No Chrome at ${path}, the path in CHROME.`);
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`];
  args.push('--no-first-run', '--disable-background-networking', '--disable-component-update');
  // Chrome refuses its sandbox to root, which is what a container often runs as.
  if (process.getuid?.() === 0) args.push('--no-sandbox');
  const env = { ...process.env };
  if (LINUX) {
    env.FONTCONFIG_FILE = join(profile, 'fonts.conf');
    writeFileSync(env.FONTCONFIG_FILE, ONE_FONT);
  }
  const chrome = spawn(path, [...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], env });
  let timer;
  const address = await new Promise((resolve, reject) => {
    let log = '';
    timer = setTimeout(() => reject(new Error(`Chrome did not start.\n${log}`)), 30000);
    chrome.stderr.on('data', (data) => {
      log += data;
      const found = /DevTools listening on (ws:\S+)/.exec(log);
      if (found) resolve(found[1]);
    });
    chrome.on('error', reject);
    chrome.on('exit', () => reject(new Error(`Chrome stopped.\n${log}`)));
  })
    .catch((error) => {
      chrome.kill('SIGKILL');
      throw error;
    })
    .finally(() => clearTimeout(timer));
  return { chrome, address };
}

async function connect(address) {
  const socket = new WebSocket(address);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('Could not connect to Chrome.'));
  });
  let last = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    const call = waiting.get(id);
    if (!call) return;
    waiting.delete(id);
    if (error) call.reject(new Error(error.message));
    else call.resolve(result);
  };
  socket.onclose = () => {
    for (const call of waiting.values()) call.reject(new Error('Chrome went away.'));
  };
  return (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      // Nothing answers on a closed connection.
      if (socket.readyState !== WebSocket.OPEN) return reject(new Error('Chrome went away.'));
      const id = ++last;
      waiting.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
}

// --- The checks ------------------------------------------------------------

/** Runs in the page: the links that are drawn, in order. Tab must meet each. */
const LINKS = `[...document.querySelectorAll('a[href]')].filter((a) => a.getClientRects().length)`;

/** Runs in the page: what has the focus. A link is named by its place in LINKS. */
const FOCUSED = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const style = getComputedStyle(el);
  return {
    link: ${LINKS}.indexOf(el),
    table: [...document.querySelectorAll('table')].indexOf(el),
    text: (el.textContent.trim() || el.getAttribute('aria-label') || '').slice(0, 40),
    outlined: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0,
    // Any line of it: with large text, a link can be taller than the screen.
    onScreen: [...el.getClientRects()].some(
      (box) => box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth,
    ),
  };
})()`;

/** Runs in the page: which tables are wider than their own box. */
const WIDE_TABLES = `[...document.querySelectorAll('table')]
  .flatMap((t, i) => (t.scrollWidth > t.clientWidth ? [i] : []))`;

/** Runs in the page: words split over two lines inside a button. */
const BROKEN_WORDS = `[...document.querySelectorAll('a')]
  .filter((a) => getComputedStyle(a).display === 'inline-block')
  .flatMap((a) => [...a.childNodes])
  .filter((node) => node.nodeType === Node.TEXT_NODE)
  .flatMap((node) => [...node.data.matchAll(/[^\\s-]+/g)].flatMap((word) => {
    const range = document.createRange();
    range.setStart(node, word.index);
    range.setEnd(node, word.index + word[0].length);
    return new Set([...range.getClientRects()].map((line) => line.top)).size > 1 ? [word[0]] : [];
  }))`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Without DejaVu Sans, Chrome would use another font, or none, and say nothing. */
async function checkFont(page) {
  const { result } = await page('Runtime.evaluate', {
    expression: `new FontFace('x', 'local("DejaVu Sans")').load().then(() => true, () => false)`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (!result.value) throw new Error('No DejaVu Sans font found. Install fonts-dejavu-core.');
}

async function checkPage(page, path, base, size) {
  const problems = [];
  const run = async (expression) => {
    const { result, exceptionDetails } = await page('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(`${path}: ${exceptionDetails.text}`);
    return result.value;
  };
  const press = async (key, code) => {
    const event = { key, code: key, windowsVirtualKeyCode: code };
    await page('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
    await page('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  };

  const { errorText } = await page('Page.navigate', { url: base + path });
  if (errorText) throw new Error(`${path}: ${errorText}`);
  await run(
    `new Promise((done) => {
      if (document.readyState === 'complete') done(); else addEventListener('load', () => done());
    })`,
  );
  if ((await run('location.pathname')) !== path) throw new Error(`${path}: did not open`);

  const text = await run('parseFloat(getComputedStyle(document.body).fontSize)');
  if (text !== size) problems.push(`has text fixed at ${text}px`);

  const width = await run('document.documentElement.scrollWidth');
  if (width > WIDTH) problems.push(`is ${width}px wide`);

  const broken = await run(BROKEN_WORDS);
  if (broken.length) problems.push(`breaks a button's words: ${broken.join(', ')}`);

  const links = await run(`${LINKS}.length`);
  const wide = new Set(await run(WIDE_TABLES));
  let next = 0;
  // Past every link and table once, with room to spare; Tab then leaves the page.
  for (let i = 0; i < links + wide.size + 5 && (next < links || wide.size); i++) {
    await press('Tab', 9);
    const at = await run(FOCUSED);
    if (!at) break;
    if (at.table >= 0 && wide.delete(at.table)) {
      await press('ArrowRight', 39);
      const scrolled = `document.activeElement.scrollLeft > 0`;
      let moved = false;
      for (let t = 0; t < 40 && !moved; t++) {
        moved = await run(scrolled);
        if (!moved) await sleep(50);
      }
      if (!moved) problems.push(`table ${at.table + 1} does not scroll with the arrow keys`);
    }
    if (at.link < 0) continue;
    if (at.link !== next) problems.push(`Tab reached "${at.text}" out of order`);
    next = at.link + 1;
    if (!at.outlined) problems.push(`"${at.text}" has no outline when focused`);
    if (!at.onScreen) problems.push(`"${at.text}" is off screen when focused`);
  }
  if (next < links) problems.push(`Tab reached ${next} of ${links} links`);
  for (const table of wide) problems.push(`Tab does not reach table ${table + 1}, which scrolls`);
  return problems;
}

const profile = mkdtempSync(join(tmpdir(), 'check-layout-'));
let chrome;
let send;
let failed = 0;
try {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const started = await startChrome(profile);
  chrome = started.chrome;
  send = await connect(started.address);
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  await page('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: 640,
    deviceScaleFactor: 1,
    mobile: false,
  });
  if (LINUX) await checkFont(page);
  for (const size of TEXT_SIZES) {
    // The browser's own setting, so a size fixed in px stays small and shows.
    await page('Page.setFontSizes', { fontSizes: { standard: size } });
    for (const path of PAGES) {
      for (const problem of await checkPage(page, path, base, size)) {
        console.error(`${path} at ${size}px text: ${problem}`);
        failed++;
      }
    }
  }
  if (!failed) console.log(`check-layout: all ${PAGES.length} pages fit at ${WIDTH}px`);
} catch (error) {
  console.error(`check-layout: ${error.message}`);
  process.exitCode = 2;
} finally {
  // Still running: one that has already stopped sends no second 'exit'.
  if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
    const gone = new Promise((resolve) => chrome.once('exit', resolve));
    // Asked to close, Chrome stops its helpers first, which still write here.
    const timer = setTimeout(() => chrome.kill('SIGKILL'), 5000);
    send?.('Browser.close').catch(() => undefined);
    await gone;
    clearTimeout(timer);
  }
  server.close();
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // A leftover folder in the temp directory does not change the result.
  }
}
if (failed && !process.exitCode) process.exitCode = 1;
