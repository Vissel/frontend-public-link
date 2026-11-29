import { alpha, createTheme } from "@mui/material/styles";

// ── Mobile guardrails ────────────────────────────────────────────────────────
// iOS Safari and Android Chrome report a coarse pointer; the width query uses
// the same 600px cut as the theme's own `sm` breakpoint. Nothing in here
// changes the desktop layout: every rule is scoped to one of these two queries.
const COARSE = "@media (pointer: coarse)";
const NARROW = "@media (max-width: 599.95px)";
// A touch device of any width - a tablet still hides half the screen behind
// its keyboard, so the keyboard-aware rules apply to it too.
const TOUCH_OR_NARROW = "@media (pointer: coarse), (max-width: 599.95px)";
// Smallest comfortable touch target: 44px per the Apple HIG, 40px for the
// dense controls that live inside table rows.
const TAP_TARGET = 44;
const TAP_TARGET_DENSE = 40;

const theme = createTheme({
  spacing: 8,
  shape: {
    borderRadius: 16,
  },
  palette: {
    primary: {
      main: "#0f4c81",
      light: "#4e7aa6",
      dark: "#0b3558",
    },
    secondary: {
      main: "#ef6c36",
      light: "#f39167",
      dark: "#bb4e20",
    },
    success: {
      main: "#2e7d32",
    },
    warning: {
      main: "#c77700",
    },
    background: {
      default: "#f4f7fb",
      paper: "#ffffff",
    },
    text: {
      primary: "#17324d",
      secondary: "#5b6b7f",
    },
  },
  typography: {
    fontFamily: '"Public Sans", "Segoe UI", "Helvetica Neue", Arial, sans-serif',
    h1: {
      fontSize: "clamp(2rem, 3vw, 2.75rem)",
      fontWeight: 700,
      lineHeight: 1.15,
    },
    h2: {
      fontSize: "clamp(1.75rem, 2.5vw, 2.25rem)",
      fontWeight: 700,
      lineHeight: 1.2,
    },
    h3: {
      fontSize: "clamp(1.5rem, 2vw, 1.875rem)",
      fontWeight: 700,
      lineHeight: 1.25,
    },
    h4: {
      fontSize: "1.25rem",
      fontWeight: 700,
    },
    h5: {
      fontSize: "1.1rem",
      fontWeight: 700,
    },
    subtitle1: {
      fontWeight: 600,
    },
    button: {
      fontWeight: 600,
      textTransform: "none",
    },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        html: {
          minHeight: "100dvh",
          // Rotating the device must not re-flow the page at a different size.
          WebkitTextSizeAdjust: "100%",
          // Removes the 300ms tap delay and double-tap zoom on controls while
          // keeping pinch zoom, which stays an accessibility requirement.
          touchAction: "manipulation",
          // The ripple is the touch feedback; the grey flash on top of it is
          // noise on both iOS Safari and Android Chrome.
          WebkitTapHighlightColor: "transparent",
        },
        body: {
          minHeight: "100dvh",
          background:
            "linear-gradient(180deg, #eef4fb 0%, #f7f9fc 38%, #f4f7fb 100%)",
        },
        "#root": {
          minHeight: "100dvh",
        },
      },
    },
    MuiAppBar: {
      styleOverrides: {
        root: {
          backgroundImage: "none",
          // Notch / Dynamic Island clearance; 0 in a normal browser tab.
          paddingTop: "env(safe-area-inset-top)",
        },
      },
    },
    MuiButton: {
      defaultProps: {
        disableElevation: true,
      },
      styleOverrides: {
        root: {
          borderRadius: 999,
          paddingInline: 20,
          // Fingers are less precise than a pointer: no text selection or
          // long-press callout on a control that only ever performs an action.
          userSelect: "none",
          WebkitTouchCallout: "none",
          [COARSE]: {
            minHeight: TAP_TARGET,
          },
        },
        sizeSmall: {
          [COARSE]: {
            minHeight: TAP_TARGET_DENSE,
          },
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          WebkitTouchCallout: "none",
          [COARSE]: {
            minWidth: TAP_TARGET,
            minHeight: TAP_TARGET,
          },
        },
        sizeSmall: {
          [COARSE]: {
            minWidth: TAP_TARGET_DENSE,
            minHeight: TAP_TARGET_DENSE,
          },
        },
      },
    },
    MuiInputBase: {
      styleOverrides: {
        root: {
          // iOS Safari zooms the whole page in when a focused control renders
          // text below 16px, and the zoom never comes back on blur.
          [NARROW]: {
            fontSize: 16,
          },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: "none",
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        container: {
          // A vertically centred dialog hides its own action row behind the
          // on-screen keyboard, because 100vh/100dvh do not shrink for it. The
          // padding reserves exactly the band the visitor can see (published by
          // useVisualViewport), and the paper's own max-height resolves against
          // it, so the buttons stay reachable while typing.
          [TOUCH_OR_NARROW]: {
            paddingTop: "calc(var(--vot, 0px) + 12px)",
            paddingBottom: "calc(var(--vkb, 0px) + 12px)",
            // Only with a keyboard up: a centred dialog is easier to reach, so
            // it keeps its place until something actually covers it.
            "html[data-keyboard='open'] &": {
              alignItems: "flex-start",
            },
            // A full-screen sheet stays edge to edge, but still stops above the
            // keyboard.
            "&:has(.MuiDialog-paperFullScreen)": {
              paddingTop: "var(--vot, 0px)",
              paddingBottom: "var(--vkb, 0px)",
              paddingLeft: 0,
              paddingRight: 0,
            },
          },
        },
        paper: {
          [TOUCH_OR_NARROW]: {
            // The container padding above is the inset now.
            margin: 0,
            width: "100%",
          },
        },
      },
    },
    MuiDialogContent: {
      styleOverrides: {
        root: {
          // Scrolling inside a dialog must not drag the page along with it.
          overscrollBehavior: "contain",
          WebkitOverflowScrolling: "touch",
        },
      },
    },
    MuiChip: {
      // MUI 7 invokes onClick unconditionally when a chip is tapped
      // (Chip.js: `handlers.onClick?.(event); onClick(event)`), so a purely
      // decorative chip without a handler throws "onClick is not a function" -
      // and on a phone the first thing a visitor does is tap a status chip.
      // A no-op default disarms all of them; a chip that passes its own onClick
      // overrides it, and every existing clickable chip already declares
      // `clickable` explicitly, so nothing changes visually.
      defaultProps: {
        clickable: false,
        onClick: () => { },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        head: {
          backgroundColor: alpha("#0f4c81", 0.08),
          fontWeight: 700,
        },
        // Data tables are read on a phone by swiping sideways; tighter cells
        // keep one more column on screen per swipe.
        root: {
          [NARROW]: {
            padding: "12px 8px",
          },
        },
        sizeSmall: {
          [NARROW]: {
            padding: "6px 8px",
          },
        },
      },
    },
    MuiTableContainer: {
      styleOverrides: {
        root: {
          overscrollBehaviorX: "contain",
        },
      },
    },
    MuiTextField: {
      defaultProps: {
        fullWidth: true,
        variant: "outlined",
      },
    },
  },
});

export default theme;
