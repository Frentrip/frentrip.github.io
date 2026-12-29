# frentrip.github.io

Frentrip's public pages, served by GitHub Pages at https://frentrip.com (the
old frentrip.github.io addresses redirect there; `CNAME` holds the domain).

## The blog

`scripts/build-blog.mjs` (Node 18+, no dependencies) builds the blog from
`blog/posts.json`: every post at `blog/<slug>/index.html`, the listing at
`blog/index.html`, and `sitemap.xml`. Do not edit those files by hand outside
a post's text: the script rewrites everything else in them.

It also writes the home page's "From the blog" box (the three newest posts),
the lines between `<!-- latest posts: start -->` and
`<!-- latest posts: end -->` in `index.html`. Keep both marker lines exactly
as they are, unindented. The rest of `index.html` is hand-written, including
its structured data (`Organization`, `WebSite` and `MobileApplication`, in a
JSON-LD block in its head): keep its Organization's name and url the same as
`ORGANIZATION` in the script, which the blog pages use, and add the App Store
when the iPhone app ships.

- **A post's text** lives in its own page, between the
  `<!-- post body: start -->` and `<!-- post body: end -->` lines (keep both
  exactly as they are, unindented). Use `<h2>` for its headings; the page's
  `<h1>` is the title from `posts.json`.
- **Its title, meta title, description, category, keywords and dates** live in
  `blog/posts.json`, newest first. Dates are ISO with an offset
  (`2026-12-01T09:00:00+00:00`); set `datePublished` to the day it goes live,
  and move `dateModified` when the text changes, since the sitemap and the
  structured data report it. The first seven posts (#32) were deliberately
  given spread-out dates rather than their go-live day (owner, 2026-12-01).
  A post's social preview card shows its title and category: after changing
  either, redraw its card (below) before building.
- **To add a post**: add its entry to `posts.json`, create
  `blog/<slug>/index.html` holding just the two marker lines with the text
  between them, draw its card (below), run `node scripts/build-blog.mjs`, and
  commit every file the two scripts change, `og.png` included.
- **To check** that the committed files match the script, run
  `node scripts/build-blog.mjs --check` ("Checks", below, runs it on every PR).

The posts so far come from the "SEO Blogs" folder in Google Drive; each doc's
"SEO information" table gives the slug, meta title, description and keywords.

Post URLs (`/blog/<slug>/`, with the trailing slash) are indexed by search
engines once published. Keep them when the site moves (frentrip3's roadmap
plans an `apps/marketing` site): a static host cannot redirect.

`robots.txt` is hand-written and points crawlers at `sitemap.xml`.

### Social preview images

Each post has its own link-preview card, `blog/<slug>/og.png` (1200x630: the
post's category and title over the brand background, with the app icon). The
post's `og:image`, `twitter:image` and structured data `image` point at it,
with `?v=` and a hash of the file, so apps that cache previews fetch a
redrawn card. Every other page keeps the generic `assets/og-image.png`.

`scripts/render-og.mjs` draws the cards with resvg (@resvg/resvg-js 2.6.2,
Node 20.15+). It is not a dependency of this repo: install it in a scratch
folder and run the script from there. It takes a few minutes for every
post, or name the slugs to draw only those:

```sh
mkdir -p /tmp/og-render && cd /tmp/og-render
npm init -y && npm install @resvg/resvg-js@2.6.2
node <repo>/scripts/render-og.mjs [slug ...]
```

Each card records the title and category it was drawn for, and
`build-blog.mjs` refuses to build (exit 2, writing nothing) when a post's card
is missing, the wrong size, or drawn for another title or category. It cannot
tell when the drawing in `render-og.mjs` changed: after changing that, draw
every card again. Text uses the fonts found on the machine (Inter, else
Segoe UI, Helvetica or Arial), and each title is wrapped by measuring it, so
it always fits; one too long to fit at the smallest size stops the script.
Draw every card on the same machine: fonts differ between machines, so a
card redrawn elsewhere can look unlike the rest, and the build cannot tell.
The category line is not measured, so keep categories short (the longest
today, 34 characters, fits easily; about 50 would run past the margin).

## Checks

`.github/workflows/checks.yml` runs these on every PR, and on `main`. They need
no packages, so run them yourself first:

```sh
node scripts/build-blog.mjs --check   # the generated blog files are up to date
node scripts/check-links.mjs          # every link, image, share and sitemap address on frentrip.com exists
node scripts/check-layout.mjs         # "Small screens and large text", below
```

Nothing here visits another site, so a dead link to one is not found. GitHub
Pages publishes `main` whatever the checks say: only the branch rule on `main`
that requires "Site checks" stops a PR that fails them.

## 404 page

`404.html` is hand-written. GitHub Pages serves it, with a 404 status, for any
address that does not exist, at whatever depth (`/nope/deeper/`). So every
local path in it (links, images, the stylesheet, any `url()` in its styles)
must be root-absolute: start with `/`. A relative path would resolve against
the mistyped address and break.

It carries `<meta name="robots" content="noindex">` and has no canonical link
or share tags. It is deliberately absent from `sitemap.xml` and from
`OTHER_PAGES` in `scripts/build-blog.mjs`: do not add it. Its head, header and
footer follow the blog's (`scripts/build-blog.mjs`); keep them in step by hand.

## Home's rules

`home-rules/index.html` (https://frentrip.com/home-rules/) is hand-written. It
says in plain words how the app's Home picks posts, and every sentence on it is
a public promise. The rules come from frentrip3's
`docs/decisions/0023-home-tab.md`, section 2, and, for wrap-ups and blog
entries, `docs/decisions/0034-wrap-ups.md`, D14: when they change, change this
page and publish it before the app change ships. The blog post
`blog/social-media-that-doesnt-suck/` repeats some of them, so check it too.
Do not add a promise about ads or payment: the owner chose to say nothing
about money there (2026-12-26). Its header and footer follow the blog's
(`scripts/build-blog.mjs`); keep them in step by hand.

## Small screens and large text

Every page must fit a 320px wide screen with the browser's text size doubled,
without scrolling sideways, and work with the keyboard. So sizes are in `rem`,
long words may break, and only a table scrolls, inside itself. After changing a
style or adding a page, run:

```sh
node scripts/check-layout.mjs
```

It opens every page in Chrome (about half a minute) and needs Node 22 or later
and no packages. If it does not find Chrome or Chromium, give its path in `CHROME`.
On Linux it measures with DejaVu Sans, a wide font, whatever else is installed
(`fonts-dejavu-core` on Debian and Ubuntu). It does not see text cut off inside
its own box, or a fixed text size anywhere but on `body`: look for those yourself.

## Colours

Every page uses the app's default theme, light and dark, from
`assets/tokens.css`: one `--color-<name>` variable per semantic colour in
frentrip3's `packages/ui/src/tokens.ts` (`--color-canvas`, `--color-content`,
`--color-muted`, `--color-border`, `--color-brand` and so on). Every page links
it before its own `<style>` (the blog's through `scripts/build-blog.mjs`), and
the styles use only those variables, never a colour of their own. The one
exception is `#123e41` on the home page, the world map image's own teal, shown
only while the image loads.

`assets/tokens.css` is generated. Do not edit it here. Nothing copies a change
across, so after a default-theme colour changes in frentrip3, regenerate it from
a frentrip3 checkout and open a PR here:

```sh
pnpm --filter @frentrip/ui tokens --site <this checkout>/assets/tokens.css
```

Add `--check` to that command to see whether this repo is current: it fails when
the file differs. A relative path is taken from where you run pnpm.

## Icons

`favicon.ico` (16, 32 and 48 px), `assets/favicon.svg` and
`assets/apple-touch-icon.png` (180 px) are the app's icon, from frentrip3's
`apps/mobile/assets/icon-source/` (`icon-small.svg` for the first two, `icon.svg`
for the last), rendered with the resvg version that folder's README names. Every
page links all three in its head (the blog's through `scripts/build-blog.mjs`).
When the app icon changes there, render and copy new versions here. The blog's
preview cards also draw the icon, from a copy of that folder's `icon-tile.svg`
in `scripts/render-og.mjs`: update the copy there and draw every card again
("Social preview images").

## Store badge

`assets/google-play-badge.png` is Google's official English "Get it on Google
Play" badge, downloaded unmodified from
https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png.
Google's badge guidelines forbid changing it: do not crop its transparent
padding (the required clear space), recolour it or add a border. To update it,
download it again. Any page that shows it also carries the line "Google Play
and the Google Play logo are trademarks of Google LLC." An App Store badge
waits for the iPhone release.

## Generated pages

Three pages are generated from markdown in Frentrip/frentrip3. Change the text
there, then regenerate the page here. Do not edit the text here.

| Page                                                               | Source in frentrip3              |
| ------------------------------------------------------------------ | -------------------------------- |
| `privacy/index.html` (https://frentrip.com/privacy/)               | `docs/legal/privacy-policy.md`   |
| `delete-account/index.html` (https://frentrip.com/delete-account/) | `docs/legal/account-deletion.md` |
| `terms/index.html` (https://frentrip.com/terms/)                   | `docs/legal/terms-of-use.md`     |

In each page, everything between the `<main>` and `</main>` lines is generated
with pandoc 3.1.3:

```sh
pandoc -f gfm -t html5 --wrap=none <source.md>
```

Use exactly that version: another may render the same markdown differently. The
rest of each file (head, styles, and the footer after `</main>`) is hand-written.
All three pages share the same head (including the icon links), styles and
footer; only `<title>`, the
`description` meta, the `canonical` link (the page's own URL, with the trailing
slash), and the `og:title`, `og:description` and `og:url` share tags differ. Keep them in step when you change one.

To regenerate a page, with frentrip3 checked out beside this repo, replace the
lines between `<main>` and `</main>` with pandoc's output, for example:

```sh
page=delete-account/index.html
src=../frentrip3/docs/legal/account-deletion.md
open=$(grep -nx '<main>' "$page" | cut -d: -f1)
close=$(grep -nx '</main>' "$page" | cut -d: -f1)
{ sed -n "1,${open}p" "$page"
  pandoc -f gfm -t html5 --wrap=none "$src"
  sed -n "${close},\$p" "$page"; } > "$page.new" && mv "$page.new" "$page"
```

### Checked by frentrip3

frentrip3's `Legal pages` workflow (`.github/workflows/legal-pages.yml`)
re-renders the three sources with pandoc 3.1.3 and compares the result with
this repo's `main`. It compares only the generated part, between the `<main>`
and `</main>` lines; the head, styles and footer are not checked. Keep those
two marker lines exactly as they are (no indent): without them the check cannot
run.

It runs on merges to frentrip3 `main` that change one of the three sources (or
the check), weekly, and on demand. A merge here does not start it, so after
merging a regenerated page, run it again in frentrip3 (Actions → Legal pages →
Run workflow) to confirm it is green. It never runs on PRs or blocks a merge.

To check by hand, from a frentrip3 checkout beside this repo:

```sh
node scripts/check-legal-pages.mjs ../frentrip.github.io
```

It needs pandoc 3.1.3 on the PATH (or its path in `PANDOC`), and exits 0 when
all three pages match, 1 when one differs, and 2 when it cannot check.
