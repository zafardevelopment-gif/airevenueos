import type { EmployeeStatusKey } from '@arvo/config';
import { StatusDot } from './status-dot';

/**
 * Shift Board — the product's signature motif.
 *
 * An AI employee rendered as a crew roster card, the way an operations centre
 * shows who is on shift. Deliberately reused on the Home dashboard, the
 * Employees module and the Live Calling Console rather than inventing a new
 * visual idea per screen, so the product has one memorable, load-bearing
 * element instead of scattered decoration.
 *
 * Three densities share this component:
 *   compact  — dashboard widget, three across
 *   default  — employee roster
 *   detailed — live console, adds the current call
 */

export interface ShiftBoardEmployee {
  id: string;
  name: string;
  status: EmployeeStatusKey;
  department?: string;
  languages?: string[];
  currentCall?: {
    leadName: string;
    /** Masked for display — never render a full number in a list view. */
    maskedPhone: string;
    elapsed: string;
  };
  todayStats?: {
    calls: number;
    connected: number;
    booked: number;
  };
  nextShiftAt?: string;
}

interface ShiftBoardCardProps {
  employee: ShiftBoardEmployee;
  density?: 'compact' | 'default' | 'detailed';
  onListen?: (id: string) => void;
  onTakeOver?: (id: string) => void;
  href?: string;
}

export function ShiftBoardCard({
  employee,
  density = 'default',
  onListen,
  onTakeOver,
  href,
}: ShiftBoardCardProps) {
  const { name, status, department, languages, currentCall, todayStats, nextShiftAt } =
    employee;
  const isLive = status === 'on_call' || status === 'messaging';

  const Wrapper = href ? 'a' : 'div';

  return (
    <Wrapper
      {...(href ? { href } : {})}
      className="group block rounded-lg border bg-[var(--surface-1)] p-4 no-underline transition-colors duration-[--transition-fast] hover:bg-[var(--surface-2)] focus-visible:outline-2"
      style={{ borderColor: 'var(--border-hairline)' }}
    >
      {/* Name + status */}
      <div className="flex items-start justify-between gap-3">
        <h3
          className="m-0 font-[family-name:var(--font-space-grotesk)] text-[19px] font-semibold leading-[26px] text-[var(--text-primary)]"
          style={{ letterSpacing: '-0.01em' }}
        >
          {name}
        </h3>
        <StatusDot status={status} />
      </div>

      {(department ?? languages) && (
        <p className="mt-1 text-[13px] leading-[19px] text-[var(--text-tertiary)]">
          {[department, languages?.join('/').toUpperCase()].filter(Boolean).join(' · ')}
        </p>
      )}

      {/* Current call — mono, because this is the machine's voice */}
      {currentCall && density !== 'compact' && (
        <>
          <hr
            className="my-3 border-0 border-t"
            style={{ borderColor: 'var(--border-hairline)' }}
          />
          <div className="font-[family-name:var(--font-plex-mono)] text-[13px] leading-[21px]">
            <p className="m-0 text-[var(--text-primary)]">{currentCall.leadName}</p>
            <p className="m-0 text-[var(--text-tertiary)]">{currentCall.maskedPhone}</p>
            <p className="tabular m-0 mt-1 text-[var(--signal-amber)]">
              {currentCall.elapsed} elapsed
            </p>
          </div>
        </>
      )}

      {!currentCall && nextShiftAt && (
        <p className="mt-3 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
          Next: {nextShiftAt}
        </p>
      )}

      {/* Today's numbers — mono values, sans labels */}
      {todayStats && density !== 'compact' && (
        <>
          <hr
            className="my-3 border-0 border-t"
            style={{ borderColor: 'var(--border-hairline)' }}
          />
          <dl className="m-0 flex gap-5">
            <Stat label="Calls" value={todayStats.calls} />
            <Stat label="Connected" value={todayStats.connected} />
            <Stat label="Booked" value={todayStats.booked} />
          </dl>
        </>
      )}

      {/* Actions appear only when there is a live call to act on */}
      {density === 'detailed' && isLive && (onListen ?? onTakeOver) && (
        <div className="mt-4 flex gap-2">
          {onListen && (
            <CardButton onClick={() => onListen(employee.id)}>Listen</CardButton>
          )}
          {onTakeOver && (
            <CardButton onClick={() => onTakeOver(employee.id)} emphasis>
              Take over
            </CardButton>
          )}
        </div>
      )}
    </Wrapper>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
        {label}
      </dt>
      <dd className="tabular m-0 font-[family-name:var(--font-plex-mono)] text-[15px] text-[var(--text-primary)]">
        {value}
      </dd>
    </div>
  );
}

function CardButton({
  children,
  onClick,
  emphasis = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  emphasis?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        // The card may be a link; an action inside it must not navigate.
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      className="h-8 flex-1 cursor-pointer rounded-md border text-[13px] font-medium transition-colors duration-[--transition-fast]"
      style={
        emphasis
          ? {
              background: 'var(--signal-amber)',
              borderColor: 'var(--signal-amber)',
              color: 'var(--deep-slate)',
            }
          : {
              background: 'transparent',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }
      }
    >
      {children}
    </button>
  );
}

/**
 * Grid of roster cards.
 *
 * The empty state is an invitation to act, per the brief's tone guidance —
 * an empty grid tells a new tenant nothing about what to do next.
 */
export function ShiftBoard({
  employees,
  density = 'default',
  emptyAction,
  onListen,
  onTakeOver,
  linkTo,
}: {
  employees: ShiftBoardEmployee[];
  density?: 'compact' | 'default' | 'detailed';
  emptyAction?: React.ReactNode;
  onListen?: (id: string) => void;
  onTakeOver?: (id: string) => void;
  /** Maps an employee id to its detail page URL, making the whole card a link. */
  linkTo?: (id: string) => string;
}) {
  if (employees.length === 0) {
    return (
      <div
        className="rounded-lg border border-dashed p-8 text-center"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <p className="m-0 text-[15px] text-[var(--text-secondary)]">
          No AI employees yet — create your first one.
        </p>
        {emptyAction && <div className="mt-4">{emptyAction}</div>}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {employees.map((employee) => (
        <ShiftBoardCard
          key={employee.id}
          employee={employee}
          density={density}
          {...(onListen ? { onListen } : {})}
          {...(onTakeOver ? { onTakeOver } : {})}
          {...(linkTo ? { href: linkTo(employee.id) } : {})}
        />
      ))}
    </div>
  );
}
