# 05 - Design system (Datadog theme)

## Logo
Use the **official Datadog logo** (the "Bits" mark + wordmark). Place assets in `apps/web-frontend/public/assets/`:
- `datadog-logo.svg` (full color, for light backgrounds, header)
- `datadog-logo-white.svg` (for dark/purple backgrounds)
- `favicon.svg` (Bits mark only)

Obtain files from Datadog's brand assets (internal brand portal or https://www.datadoghq.com/about/resources/). **Agents must not draw or approximate the logo.** If the files are missing, render a text placeholder "Datadog" and add a TODO; do not fabricate the mark. Follow brand clear-space rules; do not recolor or distort.

## Color tokens
Approximate Datadog palette; verify against official brand guidelines and adjust tokens in one place only (`src/theme/tokens.css`).
```css
:root {
  --dd-purple-900: #2D1648;   /* deep header/footer */
  --dd-purple-700: #4B1E85;
  --dd-purple: #632CA6;       /* primary brand */
  --dd-purple-500: #774AA4;   /* secondary / hover */
  --dd-purple-100: #EDE6F6;   /* tint backgrounds */
  --dd-green: #2EB67D;        /* success, enrolled badges */
  --dd-orange: #FF9F1C;       /* warnings */
  --dd-red: #E5484D;          /* errors */
  --dd-ink: #1B1530;          /* body text */
  --dd-muted: #6B6580;        /* secondary text */
  --dd-border: #DAD5E4;
  --dd-surface: #FFFFFF;
  --dd-bg: #F6F4FA;
}
```

## Typography and shape
- Font stack: `"Inter", "Helvetica Neue", Arial, sans-serif` (self-host or system fallback, no external CDN required).
- 8px spacing grid; card radius 12px; buttons radius 8px; subtle shadow `0 1px 3px rgba(45,22,72,.12)`.
- Primary button: purple background, white text; secondary: white with purple border. Focus ring 2px `--dd-purple-500`.

## Layout (modeled on a payer portal)
- **Header:** logo left; nav: Home, Find Care, ID Card, Wellness; right: Sign in / Register or member name menu.
- **Home (logged out):** hero with Find a provider search, Register/Sign in cards.
- **Home (logged in):** greeting, ID card preview tile, wellness tile, quick find-care tiles (Doctor, Dentist, Vision, Pharmacy).
- **Find Care:** tabs Doctors, Dentists, Vision, Pharmacies; search form (ZIP, radius, name, specialty); result list with distance and "accepting new patients" badge.
- **ID Card:** card styled in purple gradient; front/back flip; "Print" button (print stylesheet).
- **Chat widget:** purple floating button bottom-right opens a 380x560 panel; streaming tokens, typing indicator, tool-call status chips ("Searching providers..."); visible on every page. Signed-out visitors see a sign-in prompt in the panel (chat itself needs a session because its tools read member data).
- **Illustrations:** original flat SVGs in `apps/web-frontend/public/assets/illustrations/` (hero, dashboard banner, auth, chat avatar, one per care type and wellness category). They are decorative (`alt=""`) and use the theme palette.
- **Footer:** "Demo application. Synthetic data only. Not a real health plan."

## Accessibility
WCAG AA contrast, keyboard navigable, ARIA live region for streaming chat, form errors tied to inputs.
