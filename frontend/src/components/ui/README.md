# Design system

The colours, type and components that Point Blank's pages are built from. The tokens are in [`index.css`](../../index.css), and the components are in this folder. We drew the icons and built the components ourselves, without a UI or icon library.

## Colours

Each token is a Tailwind colour: `--color-ink` gives `text-ink`, `bg-ink`, `border-ink` and so on. `html[data-theme="light"]` overrides the same tokens, so a component works in both themes without `dark:` variants. Use a token instead of a hex value.

| Token | Dark | Light | Purpose |
| --- | --- | --- | --- |
| `canvas` | `#0d0c0b` | `#f7f6f3` | Page background |
| `surface` | `#161412` | `#ffffff` | Cards, inputs and the theme toggle |
| `surface-2` | `#1d1a17` | `#f1efea` | Second surface level, not used yet |
| `line` | `#2b2724` | `#e2ded7` | Borders and dividers |
| `line-strong` | `#3d3833` | `#cbc5bb` | Borders on hover and focus, `info` alerts |
| `ink` | `#ece9e3` | `#1b1917` | Main text |
| `muted` | `#a8a29a` | `#625d57` | Secondary text and field labels |
| `faint` | `#78726b` | `#8d877f` | Hints, placeholders and the footer |
| `live` | `#d3543f` | `#b23b28` | Accent: primary button, logo dot, filled HP, error borders, focus outline |
| `live-bright` | `#e26550` | `#9a3020` | Primary button on hover |
| `live-soft` | `#eb8d7c` | `#9d3b2a` | Error text, inline code on the legal pages |
| `brass` | `#c8a06a` | `#8a6a2f` | Second accent, not used yet |
| `blank` | `#9aa1a8` | `#6b7278` | Blank shells, not used yet |
| `warn` | `#e0b25c` | `#8a6a2f` | Connecting, opponent disconnected |
| `ok` | `#6fcf9d` | `#1f7a4d` | Success text |
| `hp-track` | `rgb(255 255 255 / 0.14)` | `rgb(27 23 19 / 0.14)` | Empty part of the HP bar |
| `overlay` | `#191817` | `#2a2521` | Popup backdrop, background of a terminated match |

The victory and defeat screens use Tailwind's own green and red.

The theme follows the system setting until someone uses `ThemeToggle`. The choice is then kept in `localStorage`.

## Typography

| Token | Value | Use |
| --- | --- | --- |
| `font-sans` | Inter, then system sans-serif fonts | All text, set on `body` |
| `font-mono` | System monospace fonts | Scores, room names, IDs, inline code |
| `font-display` | Same as `font-sans` | `PageHeader` title |
| `text-display` | 2rem, line height 1.15, letter spacing -0.025em | `PageHeader` title, at most once per page |

No font file is loaded: Inter only shows when it is installed on the device. Text is mostly `text-sm`, and `text-xs` for hints and details.

## Radii and shadow

| Token | Value | Use |
| --- | --- | --- |
| `rounded-control` | 0.5rem | Buttons, inputs, alerts |
| `rounded-card` | 0.75rem | `Card`, `EmptyState` |
| `shadow-raised` | `0 1px 2px rgb(0 0 0 / 0.35)` | Not used yet |

## Icons

```tsx
<Icon name="arrow-left" />
<Icon name="error" className="mt-0.5 size-4 shrink-0" />
```

| Name | Used in |
| --- | --- |
| `sun`, `moon` | `ThemeToggle` |
| `error`, `success`, `info` | `Alert`, one per variant |
| `arrow-left` | "Back to Point Blank" on Privacy and Terms |
| `online`, `in-game`, `offline` | `PresenceDot` |

- Icons are drawn on a 24 × 24 grid with a 1.8 stroke, round caps and no fill except for the presence indicators. The stroke is `currentColor`, so an icon has the colour of the text around it in both themes.
- The default size is `size-4`. `className` replaces it, so include a size.
- Icons are always `aria-hidden`. A button that shows only an icon needs an `aria-label`.
- To add one, add its path to `paths` in [`Icon.tsx`](./Icon.tsx). The `name` type follows from it.

`Spinner` has its own SVG because it is animated.

## Components

| Component | Purpose | Main props | Used in |
| --- | --- | --- | --- |
| `Alert` | Message box with an icon. `error` has the role `alert`, the others `status` | `variant`: `error`, `success`, `info` (default) | Login, Register, Lobby |
| `Button`, `ButtonLink` | Button, and a router link that looks like one | `variant`: `primary` (default), `secondary`, `ghost`, `contrast`; `size`: `sm`, `md` (default); `full` | `Button`: Login, Register, Lobby, AppShell, GameHud, MatchResult. `ButtonLink`: Lobby, AppShell, Privacy, Terms |
| `Card`, `CardHeader` | Bordered surface, and a title row for it | `Card`: `padded` (default `true`). `CardHeader`: `title`, `description`, `action` | `Card`: Lobby. `CardHeader`: not used yet |
| `EmptyState` | Placeholder for a list without entries | `title`, `description`, `action` | Not used yet |
| `FormField` | Input with a label, and an error or a hint linked to it | `label`, `error`, `hint`, and every `<input>` prop | Login, Register, Lobby |
| `Icon` | Decorative icon | `name` | ThemeToggle, Alert, Privacy, Terms |
| `PresenceDot` | Green dot, amber dot or red ring with a screen reader label | `status`, optional `showLabel` for visible text | Profile, friends, chat |
| `LoadingScreen` | Spinner with a visible label, role `status` | `label` (default "Loading…") | ProtectedRoute |
| `Logo` | The "pointblank." wordmark | none | Landing, Login, Register, AppShell, Header |
| `PageHeader` | Page title (`h1`) with an optional description and action | `title`, `description`, `action` | Privacy, Terms |
| `Spinner` | Loading animation, still when reduced motion is on. The label is for screen readers only | `label` (default "Loading"; pass `""` if the text is already visible) | LoadingScreen |
| `ThemeToggle` | Switches between dark and light | none | Landing, Login, Register, Privacy, Terms, NotFound, AppShell, Header |

`Alert`, `Button`, `ButtonLink`, `Card`, `FormField`, `Icon`, `Logo`, `Spinner` and `ThemeToggle` also take a `className`. Only `Icon` and `Spinner` replace their default with it, the others add it to their own classes.
