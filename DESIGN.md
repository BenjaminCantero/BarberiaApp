---
name: Turno
description: "Contemporary barber booking template; navy structure, coral actions, clear appointments."
colors:
  accent: "#c94b32"
  accent-hover: "#b13c27"
  accent-soft: "#fff0eb"
  page: "#f2f5fa"
  surface: "#fff"
  surface-2: "#edf2f8"
  surface-3: "#e0e7f0"
  line: "#dee5ee"
  line-2: "#c4cfdd"
  ink: "#173553"
  muted: "#596a7e"
  faint: "#64758a"
  on-ink: "#fff"
  rail: "#173553"
  danger: "#b33135"
  ink-green: "#236746"
  ink-blue: "#315ca5"
  ink-amber: "#83550b"
  tint-green: "#eaf5ee"
  tint-blue: "#edf3ff"
  tint-amber: "#fff3d9"
  tint-red: "#fbecee"
  dark-page: "#101e2d"
  dark-surface: "#192b3e"
  dark-surface-2: "#21364c"
  dark-surface-3: "#30465d"
  dark-line: "#304459"
  dark-line-2: "#496078"
  dark-ink: "#edf3fa"
  dark-muted: "#b6c5d7"
  dark-faint: "#a7b9ce"
  dark-on-ink: "#112638"
  dark-rail: "#132c44"
  dark-accent: "#ee8e75"
  dark-accent-hover: "#ffa48c"
  dark-accent-soft: "#41353a"
  dark-danger: "#ffb3b6"
  dark-ink-green: "#a0deba"
  dark-ink-blue: "#b0cffc"
  dark-ink-amber: "#f3d086"
  dark-tint-green: "#1c4139"
  dark-tint-blue: "#203c5c"
  dark-tint-amber: "#413825"
  dark-tint-red: "#4b2b38"
  navy-detail: "#ccdaea"
  navy-line: "#4b6681"
  navy-control-line: "#69839c"
  navy-soft: "#294b6a"
  meter-1: "#2f8963"
  meter-2: "#507cba"
  meter-3: "#d19b39"
  meter-4: "#c5cedb"
  dark-meter-1: "#73c69a"
  dark-meter-2: "#90b5ec"
  dark-meter-3: "#ddb76c"
  dark-meter-4: "#4b6077"
typography:
  display:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "clamp(48px, 5.8vw, 82px)"
    fontWeight: 500
    lineHeight: 0.99
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "32px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  title:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "20px"
    fontWeight: 650
    lineHeight: 1.3
    letterSpacing: "-0.025em"
  body:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "14px"
    lineHeight: 1.5
  label:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    letterSpacing: "0em"
  date:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "38px"
    fontWeight: 550
    lineHeight: 1.3
    letterSpacing: "-0.03em"
  pass-date:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "68px"
    fontWeight: 550
    lineHeight: 1.1
  pass-time:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "46px"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "-0.035em"
rounded:
  control: "8px"
  panel: "12px"
  card: "14px"
  lead: "16px"
  hero: "18px"
  pill: "999px"
  pass-date: "9px"
spacing:
  compact: "8px"
  control: "12px"
  small: "16px"
  medium: "20px"
  large: "24px"
  section: "32px"
  public-section: "64px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-ink}"
    rounded: "{rounded.control}"
    padding: "12px 22px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
    textColor: "{colors.on-ink}"
  button-secondary:
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "12px 22px"
  input:
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "12px 16px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
  appointment-pass:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.surface}"
    rounded: "{rounded.lead}"
    padding: "28px 32px 26px"
  appointment-pass-date:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-ink}"
    rounded: "{rounded.pass-date}"
    typography: "{typography.pass-date}"
---
# Design System: Turno

## Overview

**Creative North Star: "Club de barrio contemporáneo"**

Turno is a replaceable example identity for a barber booking template. Deep navy gives the interface structure, coral identifies priority actions, and cool neutral surfaces keep appointments and business data readable. The same visual world covers the public homepage and catalog, authentication, account, and all three role dashboards.

DM Sans, standard controls and restrained borders make the system familiar. Its signature pairs a navy appointment pass, accent date block and large time; the daily agenda uses a time column and the admin workspace puts actionable counts before financial summaries. The public tools photograph expresses the craft without claiming to depict a real shop.

**Key Characteristics:**

- Navy structure and coral priority actions in both themes.
- One sans-serif family with clear size and weight hierarchy.
- Flat operational surfaces, soft corners, prominent appointment passes and timelines.
- Responsive role navigation and complete loading, error and empty states.

## Colors

The normative frontmatter records light tokens and their `dark-` counterparts; runtime CSS keeps the same semantic variable names in both themes.

### Primary

- **Coral:** accent, hover and soft tokens mark booking, priority actions, selected dates and the revenue line. Dark mode uses lighter coral with dark on-accent text.
- **Deep navy:** ink and rail establish structure. The rail remains navy in both themes; active navigation is white with navy text.

### Neutral

- **Cool page and white surface:** page surrounds cards; surface, surface-2 and surface-3 distinguish panels, date tiles and filters.
- **Ink, muted and faint:** separate primary text, explanatory copy and quieter metadata. Dark mode uses light text over blue-black surfaces.
- **Line and stronger line:** boundaries and controls. Focus and interactive boundaries remain explicit; a low-contrast divider is not a substitute for a control border.

### Semantic states

Green denotes completed/success, blue confirmed, amber pending and red cancelled/error. Pair each ink with its corresponding tinted background and visible status wording. These are functional colors, not additional brand accents. Chart meters use the palette's dedicated meter variables.

**The Shared Palette Rule.** Public and operational surfaces share the semantic palette from turno-public.css. Navy passes scope readable white text, pale details and stronger borders locally; their date tile still uses the theme-aware accent/on-ink pair.

**The Readable History Rule.** Past appointments keep full opacity and readable text; status labels communicate completion.

Contrast checks on the reviewed controls recorded light muted text at 5.54:1 and secondary text at 4.72:1; dark equivalents were 8.21:1 and 7.19:1. Preserve those tested theme pairings rather than applying opacity to parent cards.

## Typography

**Display and Body Font:** self-hosted variable DM Sans (`/brand/dm-sans-var.woff2`, weights 100–1000); system sans fallbacks. No separate display or mono family.

### Hierarchy

- **Display:** the frontmatter display role belongs to the public hero; it resolves to 54px at the public mobile breakpoint. Public section headings are 32px, 600 weight, tightening to 28px on mobile.
- **Headline:** workspace greetings use the headline role, reducing to 30px at 1250px and 28px at 780px. Public/auth headings retain their local responsive size.
- **Title:** workspace section titles use the title role; appointment service headings use 20px/1.4 and reduce to 18px on mobile.
- **Body:** workspace body follows the frontmatter body role. Public hero copy uses 15px/1.85, 42ch maximum, reducing to 14px on mobile; workspace descriptions stay within 65ch.
- **Label:** sentence case, compact and clear. Navigation is 12–13px; status chips are 10px with semibold weight. Do not turn these into decorative headings.
- **Date:** use the frontmatter date role for the day numeral; reduce to 34px on mobile. Dates, times, prices and metrics use tabular numerals where present.
- **Pass:** next-appointment day and time use the pass-date and pass-time roles, reducing to 56px and 38px on mobile. The service title is 28px/550, reducing to 25px. These are signature emphasis roles, not replacements for regular card text.
- **Wordmark:** lowercase configured wordmark with a coral full stop; 36px, 800 weight and tight tracking, reducing to 32px in the mobile workspace.

**The Single Family Rule.** Use DM Sans for headings, prices, dates and interface text. The legacy serif variable resolves to DM Sans.

## Layout

At the 1440px review width, the workspace has an 80px sticky top bar, a 232px navy rail and a flexible main column. Main content is capped at 1376px with 42px 44px 56px padding. Below 1250px the rail is 210px and main padding is 34px 28px 48px; above 1650px horizontal padding grows to 60px.

At 780px and below, the rail becomes horizontally scrolling navigation below a 70px top bar. Account access remains as an avatar alongside theme and sign-out controls; the wordmark descriptor and desktop site link hide. At the 390px review width, main padding is 28px 20px 40px, headings/actions wrap, appointment controls have at least 44px height, and filters scroll within their own row. At 380px and below main side padding is 16px. Wide admin tables scroll inside their container rather than widening the page.

The client lead uses a 1.8:1 grid with a 24px gap; it stacks below 1080px. Admin grids also collapse at 1080px. Reuse the shell across client, barber, admin and account; role content changes without changing its navigation grammar.

Public content uses a 1240px container with 40px side padding. The full-width navy hero aligns to a 1240px inner area, pairing copy/service choices and unframed media in 1.1:1 columns with a 70px gap. Its side padding is at least 40px, reducing to 30px at 1050px and 24px at 700px. Hero media uses a .91 aspect ratio on desktop and 1.6 on mobile. At 1050px spacing tightens and team cards reduce from three columns to two. At 700px public sections stack, side padding becomes 20px, section spacing reduces from 64px to 40px and team cards use one column. Authentication uses a contained split form/art surface on desktop and prioritizes the form on mobile.

Spacing follows the observed frontmatter values; operational cards typically use 20–30px internal padding, public sections have more breathing room. Do not apply the homepage composition to every screen.

## Elevation & Depth

Operational depth comes mainly from cool tonal layers and thin borders. Workspace panels and appointment hover states have no shadow or transform. Selected filters use a small shadow (`0 2px 5px var(--shadow)`); authentication alone uses a broad ambient shadow (`0 18px 60px var(--shadow)`). The shadow color is theme dependent. There are no hard offset shadows or glass navigation treatments.

Motion is brief feedback: controls transition color/border in 150–200ms; theme changes transition colors in 250ms. Gallery hover can scale photography slightly (1.025). Loading placeholders pulse; reduced-motion disables workspace animation/transitions and existing global decorative motion.

## Shapes

Soft rectangular controls use the control radius; cards use panel/card radii, lead panels use the lead radius, and authentication uses the hero radius from the frontmatter. Public hero media is square-cornered and unframed; the pass date tile uses its own smaller radius. Borders are generally 1px. Portraits and initial avatars are circular; status chips are pills. The date block is a compact rounded rectangle, not an ornamental badge.

## Components

### Buttons

Standard text controls with optional inline SVG icons. Primary uses coral with on-accent text, a 1px matching border and the frontmatter padding; public primary actions are at least 46px tall. Workspace primary actions use 13px/650; secondary uses a transparent surface and stronger neutral border, with a soft hover fill. In navy promotional panels and the appointment pass, supporting actions can be white with navy text. The public navy hero uses peach with navy text for its booking action in both themes. Disabled shared buttons reduce opacity and stop pointer interaction. Focus is coral: a visible 2px outline publicly, 3px with 3px offset in the workspace.

### Inputs / Fields

Neutral input surface, readable ink and placeholders, stronger neutral border, control radius and frontmatter padding. Public fields are at least 48px tall; workspace fields are at least 46px. Focus changes border and outline to coral. Keep real labels, native date/time/select behavior and theme-aware color-scheme. Errors use semantic red and explicit explanatory text.

### Cards / Containers

Flat surface panels with a thin line border. Team cards change border to coral on hover; appointment cards use the stronger neutral line, without lifting. Empty states preserve useful copy and an available next action; loading and errors keep the same panel geometry and accessible status/alert semantics.

### Chips and Filters

Workspace status pills use semantic text/tint pairs, no border and explicit wording. They are informational, not primary actions. Segmented visit filters sit on surface-3, with a surface-colored selected item and small shadow; selection is exposed through `aria-pressed`. Agenda view selection uses a navy fill with white text.

### Navigation

Desktop rail items have 48px minimum height, 9px corners, pale blue text and a translucent white hover fill. Active items are white with navy text. Mobile navigation keeps this active treatment in a horizontally scrolling row with 44px targets. Preserve labeled SVG icons, current-page semantics, accessible theme/sign-out labels and the focus-revealed skip link.

### Appointment Date Block

The day numeral remains the visual anchor beside service, person and time details. Desktop tile width is 86px with 112px minimum height; mobile width is 74px with 100px minimum height. Use surface-2 behind muted weekday/month and strong ink for the day. Keep reprogramming, cancellation and review actions beside the existing appointment content.

### Appointment Pass and Return Visit

The next-appointment variant uses a navy lead surface, white service/time, pale supporting text and dashed separators. Desktop padding is 28px 32px 26px; the accent date tile is 118px wide and at least 167px high. At 780px and below, pass padding becomes 24px and the tile is 92px wide and at least 150px high. Theme-aware on-ink text keeps the coral/peach tile readable in both themes. Keep the actual appointment controls and status wording. The adjacent soft-neutral return panel offers the latest completed service with its barber, preserving service selection in the booking link; without a completed visit it points to the team.

### Daily Timeline and History

A navy band identifies the next, in-progress or overdue appointment by time and client, with an anchor to its active timeline entry. The time column is 84px with a 24px gap on desktop, reducing to 52px/18px on mobile. A thin vertical rule connects entries; the next entry has a surface panel while other entries remain flat. Completed and cancelled visits remain readable inside native details/summary, with a count and disclosure chevron. Collapsing history changes its priority, never its opacity.

### Studio Desk

Actionable task counts precede the admin economic overview. Two side-by-side tasks use a 42px coral count, clear action wording and thin dividers; mobile stacks them with 36px counts. Pending appointments open the agenda already filtered to pending; portfolio review opens its management section. Counts remain real data and unavailable review counts render a dash.

### Public Service Picker and Work Booking

Inside the navy hero, native service radios share a fieldset/legend, real service names, duration and tabular CLP price. Rows are at least 65px high (62px mobile), separated by muted navy lines; selection highlights the service name in peach. The schedule action preserves the selected service when opening its provider. With no available service, the action leads to the team. Where author booking is enabled, approved portfolio work has a separate surface-colored author booking link below its caption, preserving the image lightbox interaction.

### Brand and Imagery

Brand name, wordmark, descriptor and optional contacts come from `frontend/src/config/brand.ts`; blank contacts remain hidden. Browser title/favicon use the Turno identity in `frontend/index.html` and role-specific titles in the workspace. The generated unbranded tools still life (`frontend/public/brand/turno-tools.webp`) is conceptual editorial imagery, with its exact generation prompt in the adjacent `.webp.json`. Portfolio imagery comes from approved work, retains its color and uses soft framing; never restore the former business's photo fallback.

## Do's and Don'ts

### Do:

- **Do** use semantic CSS variables so both themes remain coherent.
- **Do** preserve the prominent date, tabular times and CLP amounts.
- **Do** retain booking context in service and return-visit links, and keep completed history accessible.
- **Do** retain visible focus, text status labels and reduced-motion behavior.
- **Do** use configured brand/contact data and approved portfolio work.
- **Do** check role shells at 1440px and 390px, including horizontal navigation and local table scrolling.

### Don't:

- **Don't** reintroduce the former business identity, dragon artwork, manga ornament or serif display styling.
- **Don't** add decorative eyebrows or automatic entrance animation.
- **Don't** dim completed appointments or rely on status color alone.
- **Don't** present the generated tools still life as a real shop photograph or invent services, contacts or metrics.

<!-- Evidence: frontend/src/styles/turno-public.css; frontend/src/styles/dashboard.css; shared controls/font loading in frontend/src/index.css; DashboardLayout.tsx; BrandMark.tsx; brand.ts; Home.tsx; three role dashboards; /tmp/turno-distinct-review/matrix.json and extra-matrix.json, barber-history-full.png and home-portfolio.png (1440/390, light/dark; gallery image in the local review is an explicitly labeled fixture, not a published portfolio claim). Approved replacement of the previous identity; legacy superseded CSS is not normative. -->
