'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';

/**
 * `href` is typed as Route only on items that are navigable — upcoming ones
 * point at routes that do not exist yet, and typedRoutes would reject them.
 */
type AdminItem =
  | { href: Route; label: string; icon: string; upcoming?: false }
  | { href: string; label: string; icon: string; upcoming: true };

const ITEMS: AdminItem[] = [
  { href: '/admin/tenants', label: 'Tenants', icon: '▤' },
  { href: '/admin/compliance', label: 'Compliance', icon: '◈' },
  { href: '/admin/audit', label: 'Audit log', icon: '☰' },
  { href: '/admin/plans', label: 'Plans', icon: '▧' },
  { href: '/admin/resellers', label: 'Resellers', icon: '⇄' },
  { href: '/admin/providers', label: 'Providers', icon: '⚙' },
  { href: '/admin/templates', label: 'Templates', icon: '▤' },
  { href: '/admin/analytics', label: 'Analytics', icon: '◱' },
  { href: '/admin/health', label: 'System health', icon: '◐' },
  { href: '/admin/announcements', label: 'Announcements', icon: '◉' },
];

export function AdminNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Platform admin"
      className="hidden w-[var(--nav-rail-expanded)] shrink-0 flex-col border-r md:flex"
      style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
    >
      <div
        className="flex items-center gap-2.5 border-b px-4"
        style={{ height: 'var(--header-height)', borderColor: 'var(--border-hairline)' }}
      >
        <div
          className="grid h-7 w-7 place-items-center rounded-md font-[family-name:var(--font-space-grotesk)] text-[14px] font-bold"
          style={{ background: 'var(--circuit-teal)', color: 'var(--deep-slate)' }}
        >
          A
        </div>
        <span className="font-[family-name:var(--font-space-grotesk)] text-[14px] font-semibold text-[var(--text-primary)]">
          AI Revenue OS
        </span>
      </div>

      <ul className="m-0 list-none p-0 py-3">
        {ITEMS.map((item) => {
          const active = pathname.startsWith(item.href);

          if (item.upcoming === true) {
            return (
              <li key={item.href}>
                <span
                  aria-disabled="true"
                  className="flex h-9 cursor-default items-center gap-3 px-4 text-[14px] text-[var(--text-disabled)]"
                >
                  <span aria-hidden="true" className="w-4 text-center text-[13px]">
                    {item.icon}
                  </span>
                  {item.label}
                  <span className="ml-auto text-[10px] uppercase tracking-[0.06em]">
                    Soon
                  </span>
                </span>
              </li>
            );
          }

          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className="flex h-9 items-center gap-3 px-4 text-[14px] no-underline"
                style={{
                  borderLeft: `2px solid ${active ? 'var(--circuit-teal)' : 'transparent'}`,
                  background: active ? 'var(--surface-3)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <span aria-hidden="true" className="w-4 text-center text-[13px]">
                  {item.icon}
                </span>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
