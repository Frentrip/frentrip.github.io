#!/usr/bin/env node
// Renders each blog post's social preview card, blog/<slug>/og.png: 1200x630,
// the post's category and title over the brand background. Link previews
// (og:image, twitter:image) and the post's structured data use it;
// scripts/build-blog.mjs refuses to build until every card exists and matches
// its post.
//
// Not part of the build and not a repo dependency: the renderer,
// @resvg/resvg-js, is loaded from the folder you run this in (README.md says
// how). Node 20.15 or later (for zlib.crc32).
//
// Each card carries an iTXt chunk, keyword "Frentrip card", holding
// {"title","category"} as JSON: what it was drawn for. build-blog.mjs compares
// that with blog/posts.json, so a changed title or category cannot ship with
// an old card. A change to this file's drawing is not detected: after one,
// run this script again, which redraws every card.
//
// Text uses the fonts found on the machine, like frentrip3's og-image.svg,
// and lines are broken by measuring them, so a title always fits. If it
// cannot fit at the smallest size, the script stops rather than clip it.

import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';

const { Resvg } = createRequire(join(process.cwd(), 'noop.js'))('@resvg/resvg-js');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STAMP_KEYWORD = 'Frentrip card';
const WIDTH = 1200;
const HEIGHT = 630;
const MARGIN = 72;
const FONT = `Inter, 'Segoe UI', Helvetica, Arial, sans-serif`;
const INK = '#1E3A5F';
const MUTED = '#4A5568';
const CORAL = '#D9434A';

// The title block sits between these baselines' limits, clear of the edges
// that some apps crop. Larger sizes first; the first that fits wins.
const TITLE_TOP = 262;
const TITLE_BOTTOM = 520;
const TITLE_SIZES = [68, 60, 54, 48];
const LINE_HEIGHT = 1.18;

// The app icon tile, copied from frentrip3
// apps/mobile/assets/icon-source/icon-tile.svg (drawn by render.mjs there).
// When the app icon changes, copy the new one here and run this script again.
const TILE_DEFS = `<linearGradient id="sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="100">
      <stop offset="0" stop-color="#FF5E62"/>
      <stop offset="0.68" stop-color="#FFB347"/>
    </linearGradient>
    <linearGradient id="sea" gradientUnits="userSpaceOnUse" x1="0" y1="68" x2="0" y2="100">
      <stop offset="0" stop-color="#FFD98A"/>
      <stop offset="0.65" stop-color="#13B5C9"/>
    </linearGradient>
    <clipPath id="above-horizon"><rect x="-100" y="-100" width="300" height="168"/></clipPath>
    <clipPath id="tile"><rect width="100" height="100" rx="22.4"/></clipPath>`;
const TILE_BODY = `<g clip-path="url(#tile)">
  <rect x="0" y="0" width="100" height="69" fill="url(#sky)"/>
  <circle cx="50" cy="50" r="24" fill="#FFF1A8" clip-path="url(#above-horizon)"/>
  <rect x="0" y="68" width="100" height="32" fill="url(#sea)"/>
  <path d="M10 26 Q34 10 62 13" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-dasharray="0.01 7"/>
  <path d="M0 -14 C2 -14 3 -12 3 -9 L3 -3 L14 4 L14 7 L3 3 L3 9 L7 12 L7 14 L0 12 L-7 14 L-7 12 L-3 9 L-3 3 L-14 7 L-14 4 L-3 -3 L-3 -9 C-3 -12 -2 -14 0 -14 Z" fill="#FFFFFF" transform="translate(73 14) rotate(85) scale(0.68)"/>
  </g>`;

function escapeXml(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function titleText(line, y, size) {
  return `<text x="${MARGIN}" y="${y}" font-family="${FONT}" font-weight="700" font-size="${size}" fill="${INK}">${escapeXml(line)}</text>`;
}

// The rendered width of one line of title text, in pixels. Each measurement
// loads the system fonts (about a second), so the script takes a few minutes.
const widths = new Map();
function measure(line, size) {
  const key = `${size} ${line}`;
  if (!widths.has(key)) widths.set(key, measureNow(line, size));
  return widths.get(key);
}

function measureNow(line, size) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH * 4} ${HEIGHT}">${titleText(line, 200, size)}</svg>`;
  const box = new Resvg(svg).getBBox();
  if (!box) throw new Error(`render-og: no font could draw "${line}"`);
  return box.x + box.width - MARGIN;
}

// Greedy word wrap at each size until one fits the title block.
function layoutTitle(title) {
  const words = title.split(/\s+/);
  for (const size of TITLE_SIZES) {
    const step = Math.round(size * LINE_HEIGHT);
    const maxLines = Math.floor((TITLE_BOTTOM - TITLE_TOP) / step) + 1;
    const lines = [];
    let ok = true;
    for (const word of words) {
      const candidate = lines.length ? `${lines.at(-1)} ${word}` : word;
      if (lines.length && measure(candidate, size) <= WIDTH - 2 * MARGIN) {
        lines[lines.length - 1] = candidate;
      } else if (measure(word, size) > WIDTH - 2 * MARGIN) {
        ok = false;
        break;
      } else {
        lines.push(word);
      }
    }
    if (ok && lines.length <= maxLines) return { size, step, lines };
  }
  throw new Error(`render-og: "${title}" does not fit on a card even at ${TITLE_SIZES.at(-1)}px; shorten it or change TITLE_SIZES`);
}

function cardSvg(post) {
  const { size, step, lines } = layoutTitle(post.title);
  // Centre the title block vertically in its area.
  const blockHeight = (lines.length - 1) * step;
  const first = Math.round(TITLE_TOP + (TITLE_BOTTOM - TITLE_TOP - blockHeight) / 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    ${TILE_DEFS}
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="#FFF9F6"/>
  <g transform="translate(${MARGIN} 60) scale(0.84)">${TILE_BODY}</g>
  <text x="172" y="120" font-family="${FONT}" font-weight="700" font-size="50" fill="${INK}">Frentrip</text>
  <text x="${MARGIN}" y="${first - size - 18}" font-family="${FONT}" font-weight="700" font-size="26" letter-spacing="2" fill="${CORAL}">${escapeXml(post.category.toUpperCase())}</text>
  ${lines.map((line, i) => titleText(line, first + i * step, size)).join('\n  ')}
  <text x="${MARGIN}" y="572" font-family="${FONT}" font-size="30" fill="${MUTED}">frentrip.com/blog</text>
</svg>
`;
}

// An uncompressed iTXt chunk, inserted just before IEND.
function stamp(png, text) {
  const data = Buffer.concat([
    Buffer.from(STAMP_KEYWORD, 'latin1'),
    Buffer.from([0, 0, 0, 0, 0]), // keyword end, not compressed, method, empty language, empty translated keyword
    Buffer.from(text, 'utf8'),
  ]);
  const type = Buffer.from('iTXt', 'latin1');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([type, data])));
  const iend = png.length - 12;
  if (png.toString('latin1', iend + 4, iend + 8) !== 'IEND') throw new Error('render-og: resvg output does not end in IEND');
  return Buffer.concat([png.subarray(0, iend), length, type, data, crc, png.subarray(iend)]);
}

const { posts } = JSON.parse(readFileSync(join(ROOT, 'blog/posts.json'), 'utf8'));
const only = process.argv.slice(2);
for (const post of posts) {
  if (only.length && !only.includes(post.slug)) continue;
  const svg = cardSvg(post);
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: WIDTH } }).render().asPng();
  const out = join(ROOT, 'blog', post.slug, 'og.png');
  writeFileSync(out, stamp(png, JSON.stringify({ title: post.title, category: post.category })));
  console.log(`render-og: blog/${post.slug}/og.png`);
}
