# Modern Closet design system

Minimal, high-street fashion retail: lots of white, near-black type, thin lines and our own product photos doing the
work. The layout and shopping flow follow the structure of H&M's Indian site, studied on 7 Dec 2026 (measured for
layout only; nothing copied):

- Home: https://www2.hm.com/en_in/index.html
- Listing: https://www2.hm.com/en_in/men/shop-by-product/jackets-and-coats.html
- Product: https://www2.hm.com/en_in/productpage.1372676001.html

Hard limits: no H&M (or any other brand's) logo, name, photos, wording, icons, code or CSS, and no screenshots of their
pages in this repository. Our red is our own shade and is used only for sales. Everything you see is Modern Closet's
own logo, products, photos and text.

Screenshots: `redesign-before/` (the old puffer landing page and shop, live site, 6 Dec 2026) and `redesign-after/`
(this design), each at 390 px and 1440 px for home, shop, product and bag. `before/` and `after/` are an earlier,
unrelated home-page comparison.

## Tokens (`src/styles.css`)

| Token | Value | Use |
| --- | --- | --- |
| `--bone` | `#ffffff` | page background |
| `--ink` | `#1d1d1b` | text, solid buttons, active states |
| `--mute` | `#5f5f5c` | secondary text (6.4:1 on white) |
| `--paper` / `--sand` | `#f4f4f2` | quiet surfaces: footer, summary box, image placeholders |
| `--line` | `#e5e5e3` | the standard 1px border |
| `--stone` | `#d6d6d3` | stronger borders (size buttons, filter buttons) |
| `--sale` | `#c0262d` | our own red: sale prices, "% off", Sale labels. Nothing else (never logo, header, buttons). 5.6:1 on white |
| `--accent` | `#1d1d1b` | neutral now (= ink); the name is kept because many modules use it |
| `--radius` | `2px` | every corner (0–2 px; no pills, no "app" rounding) |
| `--gutter` | `clamp(16px, 3vw, 40px)` | page side padding |
| `--header-h` | `64px` | header height; sticky bars sit under it |

No shadows anywhere. Borders are 1px. Product photos sit on white (`--bone`) inside `--paper` frames.

## Type

- **Inter** (`--sans`) for everything, small and clean: 14px body, 13px cards, menus (uppercase) and rows, 18px
  product name, 20–22px section and listing titles.
- **Bodoni Moda** (`--serif`, weight 700) only for the home hero heading and wide editorial block titles.
- Small labels: 12px, 600, uppercase, 0.08em tracking (`.eyebrow`, footer column headings).

## Components

- **Buttons:** `.btn` outlined 1px ink (fills on hover); `.btn--solid` solid near-black for the main action
  (Add to bag, Checkout, Apply). Square, 48px min height. Editorial CTAs are `.text-link`: underlined text, never a
  button ("Shop now", "View all").
- **Header** (`Nav.tsx` + `components/header/`): announcement bar above; logo left; up to 5 categories that have
  products (from the database) + "Shop all"; icons right (search, account, wishlist, bag with count). Desktop
  mega-menu on hover/focus with bold column headings, Escape closes. Below 900px a menu button opens a full-screen
  drill-down with Back buttons. Sticky; hides while scrolling down, returns on scroll up.
- **Home:** one product photo across the full width with a large heading and "Shop now" on it (photo then text on
  phones) → New arrivals row, edge to edge (swipe on phones) → editorial category blocks, edge to edge (2–3 in one
  row, or alternating wide/pair) → category strips.
- **Listing:** 4 / 3 / 2 columns (desktop / tablet / phone), edge to edge with no gaps, tall 2:3 frames, second photo
  on hover, small name, ₹ price (sale price red, MRP struck through), red "Sale" label, swatches, wishlist heart on the
  photo. Sticky bar: Filter, Size, Colour, Price, result count, Sort. Filters open as a side drawer on desktop and a
  bottom sheet on phones.
- **Product:** desktop gallery from the screen edge (first photo large, the rest two per row), sticky info column right
  (18px name, price, swatches, square size buttons with sold-out sizes crossed out, size guide, 56px black Add to bag,
  Buy now, wishlist, pincode check, accordions). Phones: swipeable full-width gallery and a sticky Add to bag bar.
- **Bag:** clean list with thumbnails; summary in a `--paper` box on the right (below on phones).
- **Footer:** newsletter block on top (every page), then Shop / Help / Policies / About columns, Instagram, "We
  accept" UPI · Cards · Netbanking · Wallets (text, no card-network logos), seller address, copyright.

## Accessibility rules that come with the look

- Text contrast AA or better (the accent is never used for small body text on a grey background).
- Focus is always visible (2px ink outline). Red is never the only signal: sale prices also show the struck-through
  MRP and "% off". Touch targets ≥ 44px on coarse pointers.
- Panels (menu, filters, bag) are modal dialogs: focus trapped, Escape closes, focus returns, inert when closed.
- Hover-opened content (mega-menu) is also reachable by keyboard and dismissible with Escape.
- Every product photo has alt text from the catalogue; decorative duplicates use `alt=""`.
