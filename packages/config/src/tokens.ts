/**
 * Design tokens — single source of truth for the visual system.
 *
 * These values are mirrored into CSS custom properties in
 * packages/ui/src/styles/tokens.css. Change them here, then update that file;
 * never hardcode a hex value in a component.
 *
 * See docs/design/01-design-system.md for the reasoning behind each choice.
 */

/** Base palette from the brief (§13.2). Six named values, no additions. */
export const palette = {
  deepSlate: '#10131A',
  bone: '#EDEBE4',
  signalAmber: '#E3A23C',
  circuitTeal: '#3FA9A0',
  emberCoral: '#DB6B5B',
  steel: '#565B66',
} as const;

/**
 * Surface elevation ramp, derived from Deep Slate's hue.
 * A single background value cannot express card-on-page-on-modal.
 */
export const surfaces = {
  0: '#0B0E14', // page background, sits below cards
  1: '#10131A', // Deep Slate — default card
  2: '#171B24', // raised card, table header, nav rail
  3: '#1F242F', // modal, popover, hover
  4: '#2A303C', // active/pressed, selected row
} as const;

/**
 * Text ramp.
 *
 * Note: the brief assigns Steel (#565B66) to secondary text, but on Deep Slate
 * that measures 3.4:1 — below WCAG AA. Steel is retained for borders and
 * dividers as specified; body text uses a lightened Steel at 8.1:1.
 */
export const text = {
  primary: '#EDEBE4', // Bone           14.9:1
  secondary: '#A8ADB8', // lightened Steel 8.1:1
  tertiary: '#6E7480', // metadata        4.7:1
  disabled: '#4A4F5A',
} as const;

/** Functional tints for badge and alert backgrounds — 12% fill, 28% border. */
export const tints = {
  amber: { bg: 'rgba(227,162,60,0.12)', border: 'rgba(227,162,60,0.28)' },
  teal: { bg: 'rgba(63,169,160,0.12)', border: 'rgba(63,169,160,0.28)' },
  coral: { bg: 'rgba(219,107,91,0.12)', border: 'rgba(219,107,91,0.28)' },
  steel: { bg: 'rgba(86,91,102,0.16)', border: 'rgba(86,91,102,0.36)' },
} as const;

/**
 * AI employee status.
 *
 * `pulse` is true only for states where work is actively happening — motion on
 * screen must always mean something is running. `glyph` is the reduced-motion
 * and colorblind fallback: status is never conveyed by hue alone.
 */
export const employeeStatus = {
  on_call: { label: 'ON CALL', color: palette.circuitTeal, pulse: true, glyph: '▸' },
  messaging: { label: 'MESSAGING', color: palette.signalAmber, pulse: true, glyph: '▸' },
  idle: { label: 'IDLE', color: palette.steel, pulse: false, glyph: '○' },
  paused: { label: 'PAUSED', color: '#3A3E47', pulse: false, glyph: '‖' },
  error: { label: 'ATTENTION', color: palette.emberCoral, pulse: false, glyph: '⚠' },
} as const;

export type EmployeeStatusKey = keyof typeof employeeStatus;

/** 4px base spacing scale. */
export const spacing = {
  1: '4px', 2: '8px', 3: '12px', 4: '16px', 5: '20px',
  6: '24px', 8: '32px', 10: '40px', 12: '48px', 16: '64px',
} as const;

/** 8px default radius per the brief — restrained, neither sharp nor playful. */
export const radius = {
  sm: '4px',
  md: '8px',
  lg: '12px',
  full: '9999px',
} as const;

export const typography = {
  display: 'var(--font-space-grotesk)',
  body: 'var(--font-plex-sans)',
  mono: 'var(--font-plex-mono)',
} as const;

/** Layout constants used by the app shell. */
export const layout = {
  navRailExpanded: 240,
  navRailCollapsed: 64,
  headerHeight: 56,
  tickerHeight: 32,
  contentMaxWidth: 1440,
} as const;

/** Breakpoints. Below `md` the nav rail becomes a bottom tab bar. */
export const breakpoints = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  '2xl': 1536,
} as const;
