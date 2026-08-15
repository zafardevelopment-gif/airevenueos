'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Ops Ticker — the secondary motif.
 *
 * A slim strip of real events in the tenant's own words, pinned under the app
 * header. This is the one place motion is used deliberately.
 *
 * A perpetually-moving live region is hostile to assistive tech if handled
 * naively, so three things are deliberate:
 *
 *  1. Scrolling pauses on hover AND on keyboard focus — a user reading an
 *     event should not have it slide away.
 *  2. `aria-live="polite"` announces new events without interrupting, and a
 *     skip link lets keyboard users jump past the strip entirely.
 *  3. Under `prefers-reduced-motion` the marquee is replaced with a static
 *     rotating list rather than simply frozen, so the content stays reachable.
 */

export interface TickerEvent {
  id: string;
  /** "Emma booked a demo with Rohan Sharma" — written from the owner's side. */
  text: string;
  /** Pre-formatted local time, e.g. "14:32". */
  time: string;
}

const CYCLE_SECONDS = 45;
const STATIC_ROTATE_MS = 8000;

export function OpsTicker({ events }: { events: TickerEvent[] }) {
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [staticIndex, setStaticIndex] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(query.matches);

    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  // Reduced-motion mode: rotate through recent events on a timer instead.
  useEffect(() => {
    if (!reducedMotion || events.length <= 3 || paused) return;

    const timer = setInterval(() => {
      setStaticIndex((i) => (i + 3) % events.length);
    }, STATIC_ROTATE_MS);
    return () => clearInterval(timer);
  }, [reducedMotion, events.length, paused]);

  if (events.length === 0) {
    return (
      <TickerShell>
        <span className="text-[var(--text-tertiary)]">
          ▸ No activity yet — start a campaign to see your AI employees work
        </span>
      </TickerShell>
    );
  }

  if (reducedMotion) {
    const visible = events.slice(staticIndex, staticIndex + 3);
    return (
      <TickerShell
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <div className="flex gap-6 overflow-hidden">
          {visible.map((event) => (
            <TickerItem key={event.id} event={event} />
          ))}
        </div>
      </TickerShell>
    );
  }

  return (
    <TickerShell
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div
        ref={trackRef}
        className="ops-ticker__track flex w-max gap-6"
        style={{
          animation: `ticker-scroll ${CYCLE_SECONDS}s linear infinite`,
          animationPlayState: paused ? 'paused' : 'running',
        }}
      >
        {/* Duplicated so the -50% translate loops seamlessly. The copy is
            hidden from assistive tech to avoid announcing every event twice. */}
        {events.map((event) => (
          <TickerItem key={event.id} event={event} />
        ))}
        <div className="flex gap-6" aria-hidden="true">
          {events.map((event) => (
            <TickerItem key={`dup-${event.id}`} event={event} />
          ))}
        </div>
      </div>
    </TickerShell>
  );
}

function TickerItem({ event }: { event: TickerEvent }) {
  return (
    <span className="flex shrink-0 items-center gap-2 whitespace-nowrap">
      <span className="tabular text-[var(--signal-amber)]">{event.time}</span>
      <span className="text-[var(--text-secondary)]">{event.text}</span>
    </span>
  );
}

function TickerShell({
  children,
  ...handlers
}: { children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-[var(--surface-3)] focus:px-3 focus:py-1 focus:text-[13px]"
      >
        Skip activity ticker
      </a>
      <div
        {...handlers}
        aria-live="polite"
        aria-label="Recent activity"
        className="flex items-center overflow-hidden border-b px-4 font-[family-name:var(--font-plex-mono)] text-[12px] leading-[18px]"
        style={{
          height: 'var(--ticker-height)',
          background: 'var(--surface-2)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <span aria-hidden="true" className="mr-3 text-[var(--signal-amber)]">
          ▸
        </span>
        {children}
      </div>
    </>
  );
}
