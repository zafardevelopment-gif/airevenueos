'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';

/**
 * Persistent navigation rail.
 *
 * Collapses to icons at 64px; below the `md` breakpoint it is replaced by a
 * bottom tab bar (see MobileNav) because a 240px rail on a 375px screen leaves
 * no room for the data this product exists to show.
 *
 * Items the tenant has not reached yet still appear, marked as upcoming —
 * hiding them makes the product feel smaller than it is, and users ask where
 * a feature went when it appears later.
 */

/**
 * `href` is typed as Route only on navigable items. Upcoming ones point at
 * routes that do not exist yet, so typedRoutes would reject them — the union
 * makes "not yet built" explicit in the type rather than casting it away.
 */
type NavItem =
  | { href: Route; label: string; icon: string; upcoming?: false }
  | { href: string; label: string; icon: string; upcoming: true };

const NAV_GROUPS: { title?: string; items: NavItem[] }[] = [
  {
    items: [{ href: '/dashboard', label: 'Overview', icon: '◈' }],
  },
  {
    title: 'Build',
    items: [
      { href: '/employees', label: 'AI Employees', icon: '◉' },
      { href: '/knowledge', label: 'Knowledge', icon: '▤' },
      { href: '/products', label: 'Products', icon: '▦' },
      { href: '/sandbox', label: 'Test your AI', icon: '◇' },
    ],
  },
  {
    title: 'Run',
    items: [
      { href: '/leads', label: 'Leads', icon: '☰' },
      { href: '/deals', label: 'Deals', icon: '◆' },
      { href: '/tasks', label: 'Tasks', icon: '✓' },
      { href: '/inbox', label: 'Inbox', icon: '✉' },
      { href: '/campaigns', label: 'Campaigns', icon: '▶' },
      { href: '/live', label: 'Live', icon: '◐' },
    ],
  },
  {
    title: 'Measure',
    items: [
      { href: '/analytics', label: 'Analytics', icon: '◱' },
      { href: '/insights', label: 'AI insights', icon: '✦' },
      { href: '/ab-tests', label: 'A/B tests', icon: '⇄' },
      { href: '/billing', label: 'Billing', icon: '▧' },
    ],
  },
  {
    title: 'Meetings',
    items: [{ href: '/meetings', label: 'Meetings', icon: '▤' }],
  },
  {
    items: [
      { href: '/compliance', label: 'Compliance', icon: '◈' },
      { href: '/settings', label: 'Settings', icon: '⚙' },
    ],
  },
];

export function NavRail({ tenantName }: { tenantName: string }) {
  const [collapsed, setCollapsed] = useState(false);
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      className="hidden shrink-0 flex-col border-r transition-[width] duration-200 md:flex"
      style={{
        width: collapsed ? 'var(--nav-rail-collapsed)' : 'var(--nav-rail-expanded)',
        background: 'var(--surface-2)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      <div
        className="flex items-center gap-2.5 border-b px-4"
        style={{ height: 'var(--header-height)', borderColor: 'var(--border-hairline)' }}
      >
        <div
          className="grid h-7 w-7 shrink-0 place-items-center rounded-md font-[family-name:var(--font-space-grotesk)] text-[14px] font-bold"
          style={{ background: 'var(--signal-amber)', color: 'var(--deep-slate)' }}
        >
          A
        </div>
        {!collapsed && (
          <span className="truncate font-[family-name:var(--font-space-grotesk)] text-[14px] font-semibold text-[var(--text-primary)]">
            {tenantName}
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto py-3">
        {NAV_GROUPS.map((group, i) => (
          <div key={group.title ?? `group-${i}`} className="mb-1">
            {group.title && !collapsed && (
              <p className="m-0 px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
                {group.title}
              </p>
            )}
            <ul className="m-0 list-none p-0">
              {group.items.map((item) => (
                <NavLink
                  key={item.href}
                  item={item}
                  collapsed={collapsed}
                  active={pathname === item.href || pathname.startsWith(`${item.href}/`)}
                />
              ))}
            </ul>
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        className="flex h-10 shrink-0 cursor-pointer items-center gap-3 border-t bg-transparent px-4 text-[13px] text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <span aria-hidden="true">{collapsed ? '›' : '‹'}</span>
        {!collapsed && <span>Collapse</span>}
      </button>
    </nav>
  );
}

function NavLink({
  item,
  collapsed,
  active,
}: {
  item: NavItem;
  collapsed: boolean;
  active: boolean;
}) {
  const content = (
    <>
      <span aria-hidden="true" className="w-4 shrink-0 text-center text-[13px]">
        {item.icon}
      </span>
      {!collapsed && <span className="truncate">{item.label}</span>}
      {!collapsed && item.upcoming && (
        <span className="ml-auto text-[10px] uppercase tracking-[0.06em] text-[var(--text-disabled)]">
          Soon
        </span>
      )}
    </>
  );

  const base =
    'flex h-9 items-center gap-3 px-4 text-[14px] no-underline transition-colors duration-[--transition-fast]';

  if (item.upcoming === true) {
    return (
      <li>
        <span
          aria-disabled="true"
          title={`${item.label} — coming in a later phase`}
          className={`${base} cursor-default text-[var(--text-disabled)]`}
          style={{ borderLeft: '2px solid transparent' }}
        >
          {content}
        </span>
      </li>
    );
  }

  return (
    <li>
      <Link
        href={item.href}
        aria-current={active ? 'page' : undefined}
        title={collapsed ? item.label : undefined}
        className={base}
        style={{
          borderLeft: `2px solid ${active ? 'var(--signal-amber)' : 'transparent'}`,
          background: active ? 'var(--surface-3)' : 'transparent',
          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
        }}
      >
        {content}
      </Link>
    </li>
  );
}

/** Bottom tab bar for small screens — five primary destinations only. */
export function MobileNav() {
  const pathname = usePathname();
  const items = NAV_GROUPS.flatMap((g) => g.items)
    .filter((i): i is Extract<NavItem, { upcoming?: false }> => i.upcoming !== true)
    .slice(0, 5);

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 flex border-t md:hidden"
      style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
    >
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            // 44px minimum touch target.
            className="flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 py-2 no-underline"
            style={{ color: active ? 'var(--signal-amber)' : 'var(--text-tertiary)' }}
          >
            <span aria-hidden="true" className="text-[15px]">
              {item.icon}
            </span>
            <span className="text-[10px]">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
