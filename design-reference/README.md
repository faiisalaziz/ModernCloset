# Modern Closet design system

Minimal, high-street fashion retail: lots of white, near-black type, thin lines and our own product photos doing the
work. The structure follows how large clothing retailers lay out a store (slim header with a category mega-menu,
edge-to-edge product grid, sticky filter bar, gallery + sticky info column), but every name, colour, photo and word is
Modern Closet's own. Never copy another brand's logo, colours, imagery, copy or pixel-exact layout.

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
| `--accent` | `#b8501a` | our own ember: sale price, "% off", focus ring. Nothing else. 5.1:1 on white |
| `--radius` | `2px` | every corner (0–2 px; no pills, no "app" rounding) |
| `--gutter` | `clamp(16px, 3vw, 40px)` | page side padding |
| `--header-h` | `64px` | header height; sticky bars sit under it |

No shadows anywhere. Borders are 1px. Product photos sit on white (`--bone`) inside `--paper` frames.

## Type

- **Inter** (`--sans`) for everything: 15px body, 13–14px for labels, menus and cards.
- **Bodoni Moda** (`--serif`, weight 700) only for large headings: home hero, editorial blocks, section titles
  ("New arrivals"), listing and product titles, newsletter.
- Small labels: 12px, 600, uppercase, 0.08em tracking (`.eyebrow`, footer column headings).

## Components

- **Buttons:** `.btn` outlined 1px ink (fills on hover); `.btn--solid` solid near-black for the main action
  (Add to bag, Checkout, Apply). Square, 48px min height. Editorial CTAs are `.text-link`: underlined text, never a
  button ("Shop now", "View all").
- **Header** (`Nav.tsx` + `components/header/`): announcement bar above; logo left; up to 5 categories that have
  products (from the database) + "Shop all"; icons right (search, account, wishlist, bag with count). Desktop
  mega-menu on hover/focus with bold column headings, Escape closes. Below 900px a menu button opens a full-screen
  drill-down with Back buttons. Sticky; hides while scrolling down, returns on scroll up.
- **Home:** hero (large Bodoni heading + one "Shop now" beside two product photos; photo first on phones) →
  New arrivals row (swipe on phones) → editorial category blocks (2–3 in one row, or alternating wide/pair) →
  category strips → newsletter.
- **Listing:** 4 / 3 / 2 columns (desktop / tablet / phone), tall 3:4 photos, 4px (2px on phones) gaps, second photo
  on hover, name, ₹ price (sale price in accent, MRP struck through), swatches, wishlist heart on the photo. Sticky bar:
  Filter, Size, Colour, Price, result count, Sort. Filters open as a side drawer on desktop and a bottom sheet on phones.
- **Product:** desktop two-column photo stack left, sticky info column right (name, price, swatches, square size
  buttons with sold-out sizes crossed out, size guide, full-width black Add to bag, Buy now, wishlist, pincode check,
  accordions). Phones: swipeable full-width gallery and a sticky Add to bag bar.
- **Bag:** clean list with thumbnails; summary in a `--paper` box on the right (below on phones).
- **Footer:** Shop / Help / Policies / About columns, Instagram, "We accept" UPI · Cards · Netbanking · Wallets (text,
  no card-network logos), seller address, copyright.

## Accessibility rules that come with the look

- Text contrast AA or better (the accent is never used for small body text on a grey background).
- Focus is always visible (2px outline; accent on buttons). Touch targets ≥ 44px on coarse pointers.
- Panels (menu, filters, bag) are modal dialogs: focus trapped, Escape closes, focus returns, inert when closed.
- Hover-opened content (mega-menu) is also reachable by keyboard and dismissible with Escape.
- Every product photo has alt text from the catalogue; decorative duplicates use `alt=""`.
