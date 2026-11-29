---
trigger: always_on
---
# UI/UX Standards (frontend-publiclink)

These rules are **mandatory** for every UI change in this repo. They combine the long-standing
React + MUI conventions with the mobile (iOS Safari / Android Chrome) guardrails introduced in
the mobile UX optimisation pass.

Detailed, copy-paste-ready code lives in the `dev-fe` skill
(`/Users/user/.qoder/skills/dev-fe/SKILL.md`, mirrored in `.qoder/skills/dev-fe.md`).
**Load that skill before building UI.** This rule is the short version that must never be violated.

## Stack & hard constraints
- React (CRA `react-scripts`) + MUI v7 + emotion `sx`. **No CSS files** — style via `sx` / theme overrides.
- **`@mui/icons-material` is NOT a dependency.** Icons are inline `<SvgIcon viewBox="0 0 24 24"><path d="…"/></SvgIcon>` components. Never add the icon package.
- Never add a runtime dependency for styling (`styled-components`, Tailwind, `react-responsive`).
- MUI v7 `Chip` calls `onClick` unconditionally → a `<Chip>` without `onClick` **throws on tap**.
  `src/theme.js` injects `clickable: false, onClick: () => {}` via `defaultProps`; rely on that, and pass
  a real `onClick` when a chip should be interactive.
- A "button" must be a MUI `<Button>`/`<IconButton>`. Never `<a role="button">` — testing-library queries
  by `role: "button"` miss it, and it is not keyboard-correct.

## i18n (every user-visible string)
- `const { t } = useTranslation()` + `t("namespace.key")`. **No hardcoded labels, tooltips, placeholders or messages.**
- Add every key to **both** `src/i18n/locales/en/translation.json` and `vi/translation.json`; the key sets must stay **exactly equal** (check with a flatten diff).
- Keys are camelCase under an existing namespace (`common`, `selfAccount`, `payment`, `publink`, …); add a sub-namespace for grouped messages (`publink.wallet.errors.timeout`). Interpolate with `{{count}}` / `{{name}}`.
- Vietnamese is the product language — write real Vietnamese, never transliteration or English leftovers.

## Date & time
- Use MUI X `DatePicker` / `DateTimePicker` (wrapped by `src/components/PickerProvider.js`), never native `<input type="date">` / `type="datetime-local"`.
- Display is **DD/MM/YYYY** (`HH:mm`, 24h). Wire/state formats stay `yyyy-MM-dd` and `yyyy-MM-ddTHH:mm` — convert at the field boundary with `dayjs`.
- Tests that render a picker must be wrapped in `PickerProvider`.

## Tables
- UUID cell: `<Button size="small" variant="outlined">` showing `uuid.slice(-4)`, copies the full value on click, "Copied!" for 2s, `e.stopPropagation()`.
- Any cell/row that is interactive must `e.stopPropagation()` when a row also has an `onClick` action.
- Empty/null cell value renders the em-dash `"\u2014"` (never `""`, `"N/A"`, `"null"`).
- Give wide tables a `minWidth` so they scroll horizontally instead of crushing columns.
- Row-level navigation only when the destination exists; `cursor: "pointer"` in that case.

## Mobile (iOS Safari / Android Chrome) — required on every UI change
1. **Never assume the layout viewport is visible.** The visual-keyboard primitives already exist — use them:
   - `useVisualViewport()` (`src/hooks/useVisualViewport.js`) is mounted once in `src/App.js` and publishes
     `--vvh` (visible height), `--vkb` (keyboard height), `--vot` (visible offset top) plus `html[data-keyboard="open"]`.
   - Sizing: `calc(var(--vvh, 100dvh) - Xpx)`. Floating UI: add `var(--vkb, 0px)` to the bottom offset.
   - Prefer `dvh` over `vh`. Do **not** add a second scroll listener, a resize hook, or `100vh` maths.
2. **Tap targets ≥ 44px** on touch (40px for dense controls). `theme.js` enforces this for `MuiButton` /
   `MuiIconButton` under `@media (pointer: coarse)`; custom hit areas must match.
3. **Prevent iOS zoom-on-focus:** any viewport < 600px renders `MuiInputBase` at 16px (theme). Never shrink
   form text below 16px.
4. **Input ergonomics on every field:** `autoComplete` (`current-password`, `new-password`, `name`, `email`, `tel`),
   `autoCapitalize="none"` + `autoCorrect="off"` + `spellCheck={false}` for usernames/emails/codes/URLs,
   `enterKeyHint` (`next` / `go` / `done` / `send`), `type="tel"`/`type="email"` or `inputMode` for numeric/contact fields.
5. **Safe areas:** chrome that touches a screen edge (AppBar, footer, floating widgets) must add
   `env(safe-area-inset-*)`; `viewport-fit=cover` is set in `public/index.html`.
6. **Dialogs and popovers:** constrained through container padding so they never sit under the keyboard or home
   indicator (theme handles it). Full-bleed = `fullScreen` at `<md`. Menus/popovers need a viewport-clamped
   `maxWidth` and `maxHeight`.
7. **Nested scrolling:** `overscrollBehavior: "contain"` on every scrollable region (dialog body, list, message pane, table)
   so a flick does not move the page behind it. `TableContainer` already has it.
8. **No hover-only affordance.** If hover reveals something, it must also work on tap (gate with
   `useMediaQuery("(pointer: coarse)")`) and have a keyboard path. Never disable pinch zoom; use
   `touch-action: manipulation` (theme sets it).
9. **Mobile-first layouts:** rows of controls take `flexWrap`/`direction={{ xs: "column", sm: "row" }}` and
   `useFlexGap`; `Tabs` get `variant="scrollable"` + `allowScrollButtonsMobile`; scrollable rows hide their scrollbar.
10. **QR codes are tap-to-enlarge**, never shareable via `Web Share` (iOS Safari does not support sharing images
    from a non-secure context); copy actions use the Clipboard API with the `execCommand("copy")` fallback.

## Verification (run before reporting a UI change done)
```bash
# targeted suite, then full suite — must stay green with ZERO skipped tests
npx jest --watchAll=false
npx eslint@8 src --ext .js            # 0 errors (project eslintConfig lives in package.json)
BUILD_PATH=/tmp/pl-build npx cross-env CI=true GENERATE_SOURCEMAP=false react-scripts build
```
- Locale parity: flatten both translation files and diff the key sets — they must be identical.
- `build/` **is** tracked: never let `npm run build` dirty it (use `BUILD_PATH` as above).
- Handler-crash regressions must be tested by **collecting window "error" events** — React 19 reports handler
  errors asynchronously, so `expect(() => fireEvent.click(...)).not.toThrow()` and `.toThrow()` are vacuous.
- `fireEvent.click` on a `type="submit"` button does not run `form.requestSubmit()`; assert on the state the
  handler changes instead of a submission side effect.
