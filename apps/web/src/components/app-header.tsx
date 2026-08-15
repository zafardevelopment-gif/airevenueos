'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useState, useRef, useEffect } from 'react';
import type { UserRole } from '@arvo/config';
import { signOut } from '@/app/(auth)/actions';

export function AppHeader({
  tenantName,
  userRole,
  isPlatformAdmin,
  unreadNotifications = 0,
}: {
  tenantName: string;
  userRole: UserRole;
  isPlatformAdmin: boolean;
  unreadNotifications?: number;
}) {
  return (
    <header
      className="flex shrink-0 items-center gap-4 border-b px-4 md:px-6"
      style={{
        height: 'var(--header-height)',
        background: 'var(--surface-1)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      <span className="truncate font-[family-name:var(--font-space-grotesk)] text-[15px] font-semibold text-[var(--text-primary)] md:hidden">
        {tenantName}
      </span>

      <div className="ml-auto flex items-center gap-3">
        {isPlatformAdmin && (
          <Link
            href="/admin/tenants"
            className="hidden rounded-md border px-3 py-1.5 text-[13px] no-underline sm:block"
            style={{
              borderColor: 'var(--circuit-teal)',
              color: 'var(--circuit-teal)',
            }}
          >
            Platform admin
          </Link>
        )}
        <NotificationBell unreadCount={unreadNotifications} />
        <UserMenu userRole={userRole} />
      </div>
    </header>
  );
}

function NotificationBell({ unreadCount }: { unreadCount: number }) {
  return (
    <Link
      href="/notifications"
      className="relative grid h-8 w-8 place-items-center rounded-full no-underline"
      style={{ color: 'var(--text-secondary)' }}
      aria-label={unreadCount > 0 ? `${unreadCount} unread notifications` : 'Notifications'}
    >
      <span aria-hidden="true" className="text-[16px]">
        🔔
      </span>
      {unreadCount > 0 && (
        <span
          aria-hidden="true"
          className="absolute right-0.5 top-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full px-0.5 text-[9px] font-semibold"
          style={{ background: 'var(--signal-amber)', color: 'var(--deep-slate)' }}
        >
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}
    </Link>
  );
}

/**
 * Account menu.
 *
 * Closes on outside click and on Escape, and returns focus to the trigger —
 * a menu a keyboard user cannot dismiss is a trap.
 */
function UserMenu({ userRole }: { userRole: UserRole }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border text-[13px] font-semibold"
        style={{
          background: 'var(--surface-3)',
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        <span className="sr-only">Account menu</span>
        <span aria-hidden="true">{userRole.charAt(0).toUpperCase()}</span>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-10 z-50 min-w-[180px] rounded-lg border py-1"
          style={{
            background: 'var(--surface-3)',
            borderColor: 'var(--border-hairline)',
            boxShadow: 'var(--shadow-overlay)',
          }}
        >
          <p className="m-0 px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
            Signed in as {userRole}
          </p>
          <MenuLink href="/settings/profile">Your profile</MenuLink>
          <MenuLink href="/settings">Workspace settings</MenuLink>
          <hr
            className="my-1 border-0 border-t"
            style={{ borderColor: 'var(--border-hairline)' }}
          />
          <form action={signOut}>
            <button
              type="submit"
              role="menuitem"
              className="w-full cursor-pointer border-0 bg-transparent px-3 py-2 text-left text-[14px] text-[var(--ember-coral)]"
            >
              Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

function MenuLink({ href, children }: { href: Route; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      role="menuitem"
      className="block px-3 py-2 text-[14px] text-[var(--text-secondary)] no-underline hover:bg-[var(--surface-4)] hover:text-[var(--text-primary)]"
    >
      {children}
    </Link>
  );
}
