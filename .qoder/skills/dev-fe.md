# dev-fe

## Project Context
- **Frontend Stack**: ReactJS with MUI (Material-UI) components
- **Routing**: BrowserRouter with Tomcat deployment
- **API Pattern**: Axios-based with `pubApi` for public endpoints, `api` for admin endpoints
- **Context Path**: Configured via environment variables

---

## Table UI Patterns

### 1. UUID Display as Copy Button

**Rule**: Request UUIDs in tables must be displayed as a compact button showing the **last 4 characters**, not as a hyperlink or full text.

**Behavior**:
- Button displays `uuid.slice(-4)` (last 4 characters)
- On click, copies the **full UUID** to clipboard
- Shows "Copied!" feedback for 2 seconds after successful copy
- Event propagation is stopped to prevent interference with row-level actions

**Implementation**:
```jsx
<TableCell>
  {entry.requestUUID ? (
    <Button
      size="small"
      variant="outlined"
      onClick={(e) => {
        e.stopPropagation();
        handleCopyText(`uuid-${entry.requestUUID}`, entry.requestUUID);
      }}
      sx={{ minWidth: 60, fontSize: "0.7rem" }}
    >
      {copiedKey === `uuid-${entry.requestUUID}`
        ? "Copied!"
        : entry.requestUUID.slice(-4)}
    </Button>
  ) : (
    "\u2014"
  )}
</TableCell>
```

**Required State**:
```jsx
const [copiedKey, setCopiedKey] = useState("");
```

**Copy Handler**:
```jsx
const handleCopyText = (key, text) => {
  if (!text) return;
  const markCopied = () => {
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 2000);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard
      .writeText(text)
      .then(markCopied)
      .catch(() => fallbackCopy(text, markCopied));
  } else {
    fallbackCopy(text, markCopied);
  }
};

const fallbackCopy = (text, onDone) => {
  const textArea = document.createElement("textarea");
  textArea.value = text;
  textArea.style.position = "fixed";
  textArea.style.opacity = "0";
  document.body.appendChild(textArea);
  textArea.select();
  try {
    document.execCommand("copy");
    onDone();
  } catch (e) {
    console.error("Copy failed", e);
  } finally {
    document.body.removeChild(textArea);
  }
};
```

---

### 2. Row-Level Navigation

**Rule**: Clicking anywhere on a table row navigates to the environment's public link. The row should have pointer cursor when clickable.

**Implementation**:
```jsx
<TableRow
  key={env.requestUUID || idx}
  hover
  onClick={() => {
    if (env.publicLink) {
      navigate(env.publicLink);
    }
  }}
  sx={{ cursor: env.publicLink ? "pointer" : "default" }}
>
  {/* cells */}
</TableRow>
```

---

### 3. Event Propagation for Interactive Cells

**Rule**: Cells containing interactive elements (buttons, links) must stop event propagation to prevent triggering row-level navigation.

**Pattern**:
```jsx
<TableCell
  onClick={(e) => {
    e.stopPropagation();
    // handle cell-specific action
  }}
>
  {/* interactive content */}
</TableCell>
```

**For MUI Link components**:
```jsx
<Link
  href={url}
  target="_blank"
  rel="noopener noreferrer"
  underline="hover"
  onClick={(e) => e.stopPropagation()}
>
  Link Text
</Link>
```

---

### 4. Link Copy Button Pattern

**Rule**: Public links in tables should display as a "Link" hyperlink with an adjacent "Copy" button.

**Implementation**:
```jsx
<TableCell>
  {env.publicLink ? (
    <Stack direction="row" spacing={1} alignItems="center">
      <Link
        href={addHostToHref(env.publicLink)}
        target="_blank"
        rel="noopener noreferrer"
        underline="hover"
        title={`Open ${addHostToHref(env.publicLink)}`}
        onClick={(e) => e.stopPropagation()}
      >
        Link
      </Link>
      <Button
        size="small"
        variant="outlined"
        onClick={(e) => {
          e.stopPropagation();
          handleCopyLink(`pub-${env.requestUUID || idx}`, env.publicLink);
        }}
        sx={{ minWidth: 60, fontSize: "0.7rem" }}
      >
        {copiedKey === `pub-${env.requestUUID || idx}` ? "Copied!" : "Copy"}
      </Button>
    </Stack>
  ) : (
    "\u2014"
  )}
</TableCell>
```

---

### 5. Status Chip Pattern

**Rule**: Status indicators use MUI Chip with color coding based on boolean state.

**Implementation**:
```jsx
<TableCell>
  <Chip
    label={env.envStatus ? "Active" : "Inactive"}
    size="small"
    color={env.envStatus ? "success" : "default"}
    onClick={() => {}}
    clickable={false}
  />
</TableCell>
```

**Note**: MUI v7 Chip requires explicit `onClick` handler to prevent undefined call errors.

---

## URL Helper Pattern

**Rule**: Relative links must be prefixed with `window.location.origin` for proper href resolution.

```jsx
const frontendOrigin = window.location.origin;

const addHostToHref = (link) => {
  if (!link) return "";
  return /^https?:\/\//i.test(link) ? link : `${frontendOrigin}${link}`;
};
```

---

## Empty Value Display

**Rule**: Use em-dash (`"\u2014"`) for empty/null values in table cells, not empty strings or "N/A".

---

## Streaming Download Pattern (Two-Step)

For large file exports, use a two-step streaming pattern to avoid memory issues and timeouts.

### Pattern Overview

1. **POST** export parameters → receive a single-use download token
2. **GET** stream endpoint with token → browser streams the file directly

### Implementation

```jsx
import { pubApi, config } from "../api";

const handleExportAll = async () => {
  try {
    // Step 1: Get download token
    const tokenResponse = await pubApi.post("/api/v1/seller/exportAllToken", {
      sellerName: username,
    });
    const downloadToken = tokenResponse.data?.downloadToken;
    if (!downloadToken) {
      console.error("No download token received");
      return;
    }

    // Step 2: Trigger streaming download via anchor click
    const streamUrl = `${config.baseURL}/publiclink/api/v1/seller/stream/exportAll/${downloadToken}`;
    
    const a = document.createElement("a");
    a.href = streamUrl;
    a.download = ""; // Let server determine filename from Content-Disposition
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (err) {
    console.error("Export all failed", err);
  }
};
```

### Key Points

- **Token is single-use**: Backend removes it from cache after first retrieval
- **Native download handling**: Using anchor click lets browser handle download natively
- **Server determines filename**: Via `Content-Disposition` header
- **No blob buffering**: File streams directly from server to browser download manager
- **Import `config`**: Access `config.baseURL` for constructing the stream URL

### When to Use

- Large exports (>1000 rows or multiple sheets)
- Exports that may take >30 seconds
- When memory usage is a concern
- When you want native browser download UI

### When NOT to Use

- Small JSON downloads (<100 rows)
- When you need to process the response before saving
- When you need custom error handling on the download itself

---

## i18n Translation Workflow

**Stack**: `react-i18next` + `i18next` + `i18next-browser-languagedetector`

**Translation files**:
- `src/i18n/locales/en/translation.json` — English
- `src/i18n/locales/vi/translation.json` — Vietnamese

**Config**: `src/i18n/index.js` — initializes i18next with language detection and React integration

### Adding a New Component with Translations

1. **Import the hook**:
```jsx
import { useTranslation } from "react-i18next";
```

2. **Initialize in component**:
```jsx
const MyPage = () => {
  const { t } = useTranslation();
  // ...
};
```

3. **Replace hardcoded strings with `t()` calls**:
```jsx
// Before
<Typography>Sale Environments</Typography>
<TextField label="Search by Product Name" />
<Button>Export All</Button>

// After
<Typography>{t("sellerHome.saleEnvironments")}</Typography>
<TextField label={t("sellerHome.searchByProduct")} />
<Button>{t("sellerHome.exportAll")}</Button>
```

4. **Add keys to BOTH translation files** (en and vi) with the same key structure.

### Updating Existing Code

1. Find the hardcoded string in the component
2. Pick a key under the existing namespace (e.g. `sellerHome`, `publink`)
3. Replace with `t()` — if the component already has `const { t } = useTranslation()`, just use it; otherwise add the import + hook
4. Add the new key to **both** `en/translation.json` and `vi/translation.json`

### Key Naming Convention

| Pattern | Example | Use For |
|---|---|---|
| `namespace.key` | `sellerHome.title` | Simple labels |
| `namespace.errors.key` | `sellerHome.errors.loadFailed` | Error messages |
| `namespace.success.key` | `publink.success.orderPlaced` | Success messages |
| `common.key` | `common.loading`, `common.copy` | Shared across pages |

### Interpolation (Dynamic Values)

```jsx
// Component
t("notification.success.sent", { count: 5 })
t("sellerForm.success.generated", { name: "John" })

// In translation JSON:
"sent": "Notification sent to {{count}} successfully."
"generated": "Generated seller environment for {{name}}."
```

### Checklist

1. Add `import { useTranslation } from "react-i18next"`
2. Add `const { t } = useTranslation()` inside the component
3. Replace strings with `t("namespace.key")`
4. Add key to **both** `en/translation.json` and `vi/translation.json`
5. Run `npm run build` to verify no missing keys cause errors

### Existing Translation Namespaces

`adminHome`, `apiError`, `bank`, `chat`, `common`, `countdown`, `environmentDetail`, `error`, `footer`, `header`, `login`, `morePlan`, `notification`, `notificationBell`, `productForm`, `publish`, `publink`, `redirect`, `register`, `saleUrl`, `selfAccount`, `sellerForm`, `sellerHome`

Keep the en and vi key sets **exactly equal** — verify by flattening both files and diffing the key lists.

---

## Date / Time Picker Format

**Rule**: every date and datetime input must use the **MUI X pickers** (`DatePicker`, `DateTimePicker` from `@mui/x-date-pickers`) and display **dd/mm/yyyy**. Native `<TextField type="date">` / `type="datetime-local"` are forbidden: their day/month order comes from the visitor's browser settings and cannot be overridden from the page (the `lang="en-GB"` pin did not work in all browsers and was removed).

### Setup (already in place)

- `src/components/PickerProvider.js` wraps the app in `index.js`; its `LocalizationProvider` uses `AdapterDayjs`, `dateFormats={{ date: "DD/MM/YYYY", dateTime: "DD/MM/YYYY HH:mm", time: "HH:mm" }}`, and `adapterLocale` from the i18n language (`vi` / `en`).
- Dependencies: `@mui/x-date-pickers@^7` (pinned to v7 so CRA/Jest keep resolving CommonJS) + `dayjs`.

### Field pattern

State stays the wire string; convert at the field boundary:

```jsx
// yyyy-MM-dd string state (date only)
<DatePicker
    label={t("...")}
    value={dateStr ? dayjs(dateStr) : null}
    onChange={(d) => setDate(d ? d.format("YYYY-MM-DD") : "")}
    slotProps={{ textField: { size: "small" } }}
/>

// yyyy-MM-ddTHH:mm string state (datetime), 24-hour, with an upper bound
<DateTimePicker
    label={t("...")}
    ampm={false}
    value={value ? dayjs(value) : null}
    onChange={(d) => setValue(d ? d.format("YYYY-MM-DDTHH:mm") : "")}
    maxDateTime={limit ? dayjs(toInputValue(limit)) : undefined}
    slotProps={{ textField: { fullWidth: true, size: "small" } }}
/>
```

### Key points

- Wire/backend formats stay `yyyy-MM-dd` / `yyyy-MM-ddTHH:mm`; only the display is DD/MM/YYYY — never change payload formats.
- `type="time"` TextFields may stay native (no date order involved).
- Tests rendering components with pickers must wrap them in `PickerProvider`, otherwise MUI X throws "Can not find the date and time pickers localization context" (see `YogaSection.test.js`).
- Converted sites: `SetupPage` (plan active date), `YogaSection` (range from/to, copy-target date), `BadmintonSection` (grid date), `SaleWindowEditDialog` + `SaleWindowFields` (sale window datetimes).

---

## Mobile UX (iOS Safari & Android Chrome)

**Rule**: every UI change must hold up on a phone. The systemic mobile problems in this app were: the on-screen keyboard covering inputs, sub-44px tap targets, iOS zooming on focus, hover-only affordances, and clipped/swiped layout. All five have shared infrastructure — reuse it, never re-invent it per component.

### 1. Visual keyboard: never trust `vh`

When the soft keyboard opens, Safari and Chrome shrink only the **visual** viewport. `100vh`/`100dvh`, layout-viewport maths and `position: fixed` all keep pointing at space behind the keyboard, so the input you are typing into can end up hidden.

`src/hooks/useVisualViewport.js` is mounted **once** in `src/App.js` and publishes CSS custom properties on `<html>` (plus `html[data-keyboard="open"]` while a keyboard is up):

| Variable | Meaning |
|---|---|
| `--vvh` | visible viewport height (what the user can actually see) |
| `--vkb` | keyboard height (`innerHeight - viewport.height - viewport.offsetTop`), `0` when closed or pinch-zoomed |
| `--vot` | visible offset top |

Use them in `sx`:

```jsx
// full-height panel that shrinks instead of being covered
height: "calc(var(--vvh, 100dvh) - 240px)"

// floating bubble/panel: ride above the keyboard and the home indicator
bottom: "calc(12px + env(safe-area-inset-bottom, 0px) + var(--vkb, 0px))"

// popover list: never taller than what is visible
maxHeight: "min(420px, calc(var(--vvh, 100dvh) - 96px))"
```

Always give the `var()` a fallback (`var(--vvh, 100dvh)`) so the CSS still resolves if the hook has not run (SSR/tests/old browsers). Do not add a second resize/scroll listener for this.

### 2. Viewport and safe areas

`public/index.html` sets `width=device-width, initial-scale=1, viewport-fit=cover` (plus `theme-color`, `apple-mobile-web-app-*`, `format-detection telephone=no`). **Never** add `user-scalable=no` or `maximum-scale=1` — blocking pinch zoom is a WCAG failure.

Any chrome that touches a screen edge must reserve the inset:

```jsx
paddingTop: "env(safe-area-inset-top)"                  // AppBar (theme.js)
paddingBottom: "calc(12px + env(safe-area-inset-bottom, 0px))"   // footer, floating widgets
right: "calc(12px + env(safe-area-inset-right, 0px))"
```

### 3. Tap targets and touch behaviour (theme-level)

`src/theme.js` applies these for touch devices — do not override them downward:

```js
const COARSE = "@media (pointer: coarse)";
const NARROW = "@media (max-width: 599.95px)";
const TOUCH_OR_NARROW = "@media (pointer: coarse), (max-width: 599.95px)";
const TAP_TARGET = 44;        // Apple HIG
const TAP_TARGET_DENSE = 40;  // dense/table controls
// MuiButton + MuiIconButton: minHeight/minWidth 44 (40 for size="small") under COARSE,
// plus user-select/-webkit-touch-callout none (no long-press text selection).
// MuiCssBaseline html: touch-action manipulation (kills the 300ms double-tap delay, keeps pinch zoom),
// -webkit-text-size-adjust 100%, transparent tap highlight.
```

A custom hit area (icon step buttons, chevrons) must set its own `minWidth/minHeight` at the `xs` breakpoint, e.g. `minWidth: { xs: 44, sm: 34 }`.

### 4. No zoom-on-focus + keyboard ergonomics

iOS zooms in on focus when an input renders below 16px, so the theme pins `MuiInputBase` to `fontSize: 16` under `NARROW`. Never set a smaller `fontSize` on a form control at `xs`.

Every field also needs autofill + keyboard hints (`autoComplete` must be set on the element that renders the actual input — a MUI `<Autocomplete>` wrapper does not forward it):

```jsx
<TextField label="Username"
    autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
    slotProps={{ htmlInput: { enterKeyHint: "next" } }} />
<TextField type="password" autoComplete="current-password"
    slotProps={{ htmlInput: { enterKeyHint: "go" } }} />        {/* sign-in submit */}
<TextField type="tel" inputMode="tel" autoComplete="tel"
    slotProps={{ htmlInput: { enterKeyHint: "done" } }} />      {/* last field */}
<TextField multiline enterKeyHint="send" /* or inputProps={{ enterKeyHint: "send" }} */ />
```

`enterKeyHint` values: `next` (mid form) / `go` (jump to a destination or submit) / `done` (last field) / `send` (composer) / `search`.

### 5. Dialogs, menus, overflow

- The theme pads `MuiDialog` container by `--vot`/`--vkb` on touch and lets the dialog rail top-align while a keyboard is open, so action rows stay above the keyboard. Keep `fullWidth`; add `fullScreen` at `<md` only for content-heavy dialogs (PublinkPage "Create order" is the reference).
- Set `MuiDialogContent { overscrollBehavior: "contain" }` (theme) so scrolling inside a dialog cannot drag the page behind it.
- Menus/popovers need viewport clamps: `maxWidth: "calc(100vw - 24px)"`, and for panels `minWidth: { xs: "min(320px, calc(100vw - 24px))", sm: 320 }`.
- A horizontally scrollable row must not wrap into vertical crush: `flexWrap: "nowrap"`, `overflowX: "auto"`, `-webkit-overflow-scrolling: touch`, scrollbar hidden, `scrollbarWidth: "none"` (Header nav row is the reference).

### 6. Hover, chips, rows

- Never rely on hover alone. Gate with `const isTouch = useMediaQuery("(pointer: coarse)")` and provide the tap path (AccountMenu opens on hover only when `!isTouch`) plus `disableTouchListener` on the Tooltip.
- MUI v7 `Chip` executes `onClick(event)` unconditionally → decorative chips crash on tap. Fixed centrally in `theme.js` via `MuiChip.defaultProps = { clickable: false, onClick: () => {} }`; all 44 interactive chips already pass `clickable`, so behaviour is unchanged. New chips must pass a real `onClick` when they are interactive.
- Control rows take `flexWrap`/`useFlexGap` and `direction={{ xs: "column", sm: "row" }}`; `Tabs` take `variant="scrollable"` + `allowScrollButtonsMobile`; QR/asset images take `maxWidth: "100%"`.

### 7. QR codes & sharing

A payment QR is unreadable at 128–200px on a phone — make it tap-to-enlarge into a dialog and add the "screenshot it, then scan from your gallery" hint (`payment.qrMobileHint`). Do **not** use `navigator.share` for images: iOS Safari does not support sharing image files from a non-secure context. Copy actions must use the Clipboard API with the `execCommand("copy")` fallback — the shared helper is `copyText(text, onCopied)` in `src/util/clipboard.js` (the per-component `handleCopyText` + `copiedKey` state shown in §1 of Table UI Patterns is what drives the "Copied!" label).

### 8. Mobile regression tests

`src/hooks/useVisualViewport.test.js` (drives a stubbed `window.visualViewport`, asserts the CSS vars and the `data-keyboard` flag) and `src/theme.test.js` (taps a decorative chip with and without the provider theme) are the reference for testing touch behaviour. Remember the React 19 caveat: handler errors arrive asynchronously, so collect `window` `"error"` events instead of using `expect(...).toThrow()`.
