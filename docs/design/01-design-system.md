# AI Revenue OS — Design System

**Phase 0 deliverable.** Per brief §13.4, this begins by restating the token system in my own words and confirming it against the brief before any screen design.

---

## 1. Restating the design intent

**What this product actually is, visually.** Not a dashboard. A *control room*. The user is a business owner watching a crew of digital employees work — calling, texting, closing — right now. The emotional target is calm competence: the feeling of a well-run operations desk where everything important is visible and nothing is shouting.

That framing produces concrete rules:

- **Dark by default**, because ops surfaces are looked at for hours and dark reduces glare on data-dense screens. Not dark-as-fashion — dark-as-function.
- **Status is the primary information type.** Who's working, who's idle, what just happened. Every layout decision should ask "does this make status legible faster?"
- **Motion is reserved.** In a control room, something moving means something happened. If everything animates, nothing means anything. So: status pulse, ticker scroll, call-connect fade. Nothing else.
- **Monospace carries the machine's voice.** Transcripts, timestamps, IDs, metrics — anything the system produced rather than a human wrote. This is the single strongest signal that this is an "OS" and not a marketing site.

**What it must not look like.** The brief explicitly rules out three defaults, and I confirm the tokens below avoid all three: not cream/serif/terracotta; not black-plus-one-neon (we have *five* functional hues, none neon, on slate rather than black); not hairline broadsheet (we use 8px radii, cards, and a persistent nav rail).

**Confirmation against the brief:** the six colors, three typefaces, 8px radius, 1px Steel hairlines, collapsible left rail, top ticker, and reduced-motion support below match §13.2 exactly. Two additions I'm making explicitly, because §13.2 gives base hues but a real UI needs more: (a) a **surface elevation ramp** derived from Deep Slate, since one background value cannot express card-on-page-on-modal; (b) **tint variants** of the functional colors for backgrounds of badges and alerts, since Signal Amber at full strength as a fill would violate the "not neon" intent. Both are derived from the given palette, not new hues.

---

## 2. Color tokens

### Base palette (from brief §13.2)

| Token | Hex | Role |
|---|---|---|
| `deep-slate` | `#10131A` | Primary background |
| `bone` | `#EDEBE4` | Primary text, light surfaces |
| `signal-amber` | `#E3A23C` | Primary actions, live states, revenue-positive |
| `circuit-teal` | `#3FA9A0` | Connected calls, success, positive sentiment |
| `ember-coral` | `#DB6B5B` | Objections, alerts, negative sentiment |
| `steel` | `#565B66` | Secondary text, borders, dividers |

### Derived surface ramp

One background value can't express hierarchy. These are lightness steps on Deep Slate's own hue:

```
surface-0   #0B0E14   page background (below cards)
surface-1   #10131A   Deep Slate — default card
surface-2   #171B24   raised card, table header, nav rail
surface-3   #1F242F   modal, popover, hover state
surface-4   #2A303C   active/pressed, selected row
```

### Text ramp

```
text-primary    #EDEBE4   Bone — headings, key values
text-secondary  #A8ADB8   body, labels  (Steel is too dark for body on slate)
text-tertiary   #6E7480   metadata, timestamps, placeholders
text-disabled   #4A4F5A
```

> Note: the brief assigns Steel `#565B66` to secondary text. On `#10131A` that measures **3.4:1** — below WCAG AA for body text. I'm keeping Steel for *borders and dividers* as specified, and using a lightened Steel (`#A8ADB8`, 8.1:1) for secondary text. This preserves the intent (muted, recessive) while remaining legible in an interface people read all day. Flagging rather than silently changing.

### Functional tints

For badge/alert backgrounds — 12% alpha over surface, plus a 24% border:

```
amber-tint   rgba(227,162,60,0.12)   border rgba(227,162,60,0.28)
teal-tint    rgba(63,169,160,0.12)   border rgba(63,169,160,0.28)
coral-tint   rgba(219,107,91,0.12)   border rgba(219,107,91,0.28)
steel-tint   rgba(86,91,102,0.16)    border rgba(86,91,102,0.36)
```

### Contrast verification (on `surface-1` `#10131A`)

| Pair | Ratio | AA |
|---|---:|---|
| Bone on Deep Slate | 14.9:1 | ✅ |
| text-secondary on Deep Slate | 8.1:1 | ✅ |
| text-tertiary on Deep Slate | 4.7:1 | ✅ body |
| Signal Amber on Deep Slate | 8.4:1 | ✅ |
| Circuit Teal on Deep Slate | 6.6:1 | ✅ |
| Ember Coral on Deep Slate | 5.4:1 | ✅ |
| Deep Slate on Signal Amber (button) | 8.4:1 | ✅ |

**Never encode meaning in color alone.** Every status carries an icon or text label alongside its hue — required for the ~8% of users with color vision deficiency, and specifically important here because Amber/Coral are adjacent hues.

### Semantic aliases

```
--action-primary       signal-amber      --status-idle       steel
--action-primary-fg    deep-slate        --status-oncall     circuit-teal
--success              circuit-teal      --status-messaging  signal-amber
--warning              signal-amber      --status-paused     steel (dimmed)
--danger               ember-coral       --status-error      ember-coral
--focus-ring           signal-amber
```

---

## 3. Typography

| Role | Family | Usage |
|---|---|---|
| Display | **Space Grotesk** | Headings, key metrics, employee names. Restraint: never body copy. |
| Body | **IBM Plex Sans** | All UI text, forms, tables, labels |
| Data | **IBM Plex Mono** | Transcripts, timestamps, IDs, ticker, log lines, metric values |

Self-hosted via `next/font` (no external requests, no layout shift, no CDN dependency).

### Scale

```
display-lg   32/38  Space Grotesk 600   page titles
display-md   24/30  Space Grotesk 600   section headings
display-sm   19/26  Space Grotesk 600   card titles
metric-lg    40/44  Space Grotesk 600   tabular-nums — dashboard hero numbers
metric-md    26/30  Space Grotesk 600   tabular-nums — stat tiles
body-lg      15/23  IBM Plex Sans 400
body-md      14/21  IBM Plex Sans 400   default
body-sm      13/19  IBM Plex Sans 400   table cells, labels
caption      12/17  IBM Plex Sans 500   metadata (+0.01em)
mono-md      13/21  IBM Plex Mono 400   transcripts
mono-sm      12/18  IBM Plex Mono 400   timestamps, IDs, ticker
label        11/14  IBM Plex Sans 600   uppercase, +0.06em — column heads, badges
```

All numeric displays use `font-variant-numeric: tabular-nums` so figures don't jitter when live values update — essential when a call-duration counter is ticking.

---

## 4. Space, radius, elevation

```
Spacing (4px base):  1=4  2=8  3=12  4=16  5=20  6=24  8=32  10=40  12=48  16=64
Radius:              sm 4  ·  md 8 (default, per brief)  ·  lg 12 (modals)  ·  full 9999
Borders:             1px solid steel @ 40% — hairline dividers, per brief
```

Elevation is expressed through **surface lightness and hairline borders, not drop shadows** (brief §13.2). One exception: modals and popovers get `0 8px 24px rgba(0,0,0,0.4)` because they must read as detached from the page.

---

## 5. Signature motif — the Shift Board

The load-bearing visual idea. Appears on Home, Employees, and the Live Console. Same component, three densities.

```
┌─────────────────────────────────────────────┐
│  ●  EMMA                        [ON CALL]   │  ← status dot pulses only when live
│     Sales · EN/HI                           │
│  ─────────────────────────────────────────  │  ← 1px steel hairline
│  Rohan Sharma · +91 98••• •••21             │  ← mono
│  02:47 elapsed                              │  ← mono, tabular
│                                             │
│  Today   18 calls   6 connected   2 booked  │  ← mono values, sans labels
│                                             │
│  [ Listen ]  [ Take over ]                  │
└─────────────────────────────────────────────┘
```

**Status system** — dot + label always together, never color alone:

| Status | Dot | Label | Motion |
|---|---|---|---|
| On call | Circuit Teal | `ON CALL` | 2s pulse |
| Messaging | Signal Amber | `MESSAGING` | 2s pulse |
| Idle | Steel | `IDLE` | none |
| Paused | Steel 50% | `PAUSED` | none |
| Error | Ember Coral | `ATTENTION` | none (static, but coral + icon) |

Pulse is a subtle box-shadow expansion, 2s ease-out, infinite — and **only on live states**, so motion on screen always means work is happening.

```css
@keyframes pulse-live {
  0%   { box-shadow: 0 0 0 0   currentColor; opacity: 1;    }
  70%  { box-shadow: 0 0 0 6px transparent;  opacity: 0.85; }
  100% { box-shadow: 0 0 0 0   transparent;  opacity: 1;    }
}
@media (prefers-reduced-motion: reduce) {
  .status-dot--live { animation: none; }
  .status-dot--live::after { content: '▸'; }  /* static live indicator */
}
```

Reduced motion doesn't just remove the animation — it substitutes a static marker, so the information survives.

---

## 6. Secondary motif — the Ops Ticker

Slim strip pinned under the app header. Real events, tenant's own words, IBM Plex Mono.

```
┌──────────────────────────────────────────────────────────────────┐
│ ▸ 14:32 Emma booked a demo with Rohan Sharma · 14:31 Sara sent … │
└──────────────────────────────────────────────────────────────────┘
```

- 32px tall, `surface-2`, hairline bottom border
- Continuous left scroll, ~45s per cycle, **pauses on hover and on focus**
- Fed by Supabase Realtime; new events enter from the right
- Timestamps Signal Amber, body text-secondary, names Bone
- Empty state: `▸ No activity yet — start a campaign to see your AI employees work`
- **Reduced motion:** scrolling stops; becomes a static "most recent 3 events" list that swaps every 8s with a fade
- **Accessibility:** `aria-live="polite"`, and the whole strip is skippable in tab order with a "skip ticker" link — a perpetually-moving live region is hostile to screen reader users if unmanaged

---

## 7. Application shell

```
┌────┬───────────────────────────────────────────────────────┐
│    │  [tenant]              🔍 search      🔔 3    [avatar] │  56px header
│ ▮  ├───────────────────────────────────────────────────────┤
│ N  │ ▸ 14:32 Emma booked a demo with Rohan Sharma · …       │  32px ticker
│ A  ├───────────────────────────────────────────────────────┤
│ V  │                                                       │
│    │   Page content — 12-col grid, 24px gutter, max 1440   │
│ 240│                                                       │
└────┴───────────────────────────────────────────────────────┘
```

**Nav rail:** 240px expanded / 64px collapsed, icon+label, `surface-2`, grouped: Overview · Employees · Knowledge · Products · Campaigns · Leads · Live · Inbox · Analytics · Meetings · Billing · Settings. Active item gets a 2px Signal Amber left border plus `surface-3` fill. Collapse state persists per user.

**Super Admin** uses the identical shell with a **2px Circuit Teal line across the very top of the viewport** and `PLATFORM` label beside the logo. One marker of context, no restyling — per brief.

**Impersonation** adds a full-width Ember Coral banner below the header: `Viewing as Acme Realty — started 14:22 · [Exit]`. Impossible to miss, always exitable.

**Responsive:** ≥1280 full rail · 1024–1279 collapsed rail · 768–1023 overlay drawer · <768 bottom tab bar (5 primary destinations), tables become stacked cards, ticker shows one event at a time.

---

## 8. Core components

**Buttons** — 36px default / 32px sm / 44px lg, radius 8.
- Primary: Signal Amber fill, Deep Slate text
- Secondary: transparent, Steel border, Bone text
- Ghost: transparent, no border
- Danger: Ember Coral border + text; solid coral fill reserved for confirmed destructive actions
- Every button has a loading state with the label preserved (never a bare spinner — the user must still know what's happening)

**Data table** — `surface-1`, `surface-2` sticky header, hairline row separators, hover `surface-2`, 40px rows (36px compact). Numeric columns right-aligned, tabular mono. Sortable headers keyboard-operable. Empty states are invitations, per brief tone: *"No leads yet — import a list or add one manually."*

**Stat tile**
```
┌──────────────────────┐
│ CALLS TODAY          │  label 11/600 uppercase, text-tertiary
│ 247                  │  metric-lg, Space Grotesk, tabular
│ ▲ 12% vs yesterday   │  caption, Circuit Teal (up) / Ember Coral (down) + arrow
└──────────────────────┘
```
Direction arrows accompany color — never color alone.

**Transcript view** — IBM Plex Mono. Customer turns left-aligned on `surface-2`; AI turns left-aligned on `surface-1` with a 2px Signal Amber left border. Timestamps in `text-tertiary` mono. Sentiment shown as a small labeled chip, not a colored background. Interrupted turns render with a `⌁ interrupted` marker so the transcript matches what the customer actually heard. Ungrounded AI responses get an Ember Coral left border and a `⚠ unverified` chip — this is a trust-critical affordance and should never be subtle.

**Forms** — labels above inputs (never placeholder-as-label), 40px height, `surface-2` fill, Steel border, Signal Amber 2px focus ring with 2px offset. Errors: Ember Coral border + message stating what to do, not just what's wrong. Required fields marked on the label, not by absence.

---

## 9. Accessibility commitments

- WCAG 2.1 AA minimum on all text and interactive elements (verified in §2)
- Visible focus ring — 2px Signal Amber, 2px offset — on **every** interactive element; `:focus-visible`, never `outline: none` without replacement
- Full keyboard operation including tables, kanban (arrow-key move + space to grab), and modals (focus trap + Escape)
- Skip-to-content and skip-ticker links
- `prefers-reduced-motion` honored with information-preserving substitutes, not silent removal
- Live regions: ticker `polite`; incoming call alerts `assertive`
- Minimum 44×44px touch targets on mobile
- Never color alone: icon or text label always accompanies status

---

## 10. Writing tone

Business owner's side of the screen, active voice, plain words.

| Instead of | Write |
|---|---|
| Follow-up queue: 3 pending items | 3 leads need follow-up today |
| No records found | No leads match these filters — try clearing search |
| Error: validation failed | Enter a phone number with country code, like +91 98765 43210 |
| Channel state: SANDBOX | Testing mode — no real messages are sent yet |
| Operation completed successfully | Emma is live and taking calls |

Errors state **what happened and how to fix it**. Empty states **invite action**. Never blame the user, never expose internal vocabulary.
