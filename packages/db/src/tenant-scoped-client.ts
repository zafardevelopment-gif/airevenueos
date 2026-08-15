import type { PostgrestError } from '@supabase/supabase-js';
import type { TenantId } from '@arvo/core/shared';
import { serviceClient } from './internal/service-client';
import type { Database } from './generated/database.types';

type Schema = Database['public'];
type Tables = Schema['Tables'];

/**
 * Tables carrying a `tenant_id` column. Derived from the generated types, so
 * adding a tenant-scoped table automatically makes it available here and
 * adding a non-scoped one automatically makes it unavailable.
 */
export type TenantScopedTable = {
  [K in keyof Tables]: Tables[K]['Row'] extends { tenant_id: string } ? K : never;
}[keyof Tables];

/**
 * Minimal builder surface this wrapper needs.
 *
 * Declared explicitly rather than inferred so the widening in `table()` is
 * bounded — these are the only operations the class can perform, and each
 * public method casts the result back to a precise row type.
 */
interface GenericTableBuilder {
  select(columns?: string): GenericFilterBuilder;
  insert(values: unknown): GenericFilterBuilder;
  update(values: unknown): GenericFilterBuilder;
}

interface GenericFilterBuilder extends PromiseLike<unknown> {
  eq(column: string, value: unknown): GenericFilterBuilder;
  select(columns?: string): GenericFilterBuilder;
  maybeSingle(): PromiseLike<unknown>;
}

/**
 * The only way backend code reads or writes tenant data.
 *
 * Background work — queue consumers, webhook handlers, the campaign dialer —
 * runs without a user session, so RLS has no JWT to key off and the service
 * role bypasses it entirely. That makes every backend query a potential
 * cross-tenant leak (risk R2 in the architecture doc).
 *
 * This wrapper closes that gap by construction: `tenant_id` is bound once when
 * the client is created and re-applied to every query. There is no method that
 * lets a caller widen the scope, so a leak requires deliberately reaching past
 * this class rather than merely forgetting a `.eq()`.
 *
 * @example
 *   const db = TenantScopedClient.for(job.tenantId);
 *   const { data } = await db.from('leads').select('*').eq('status', 'new');
 *   //                                                  ^ tenant filter already applied
 */
export class TenantScopedClient {
  private constructor(public readonly tenantId: TenantId) {}

  static for(tenantId: TenantId): TenantScopedClient {
    if (!tenantId) {
      throw new Error(
        'TenantScopedClient requires a tenant id. If you genuinely need ' +
          'cross-tenant access, use a platform-admin path with an audit entry.',
      );
    }
    return new TenantScopedClient(tenantId);
  }

  /**
   * Raw table handle with the tenant filter NOT yet applied.
   *
   * Private on purpose, and the single place where typing is loosened.
   * postgrest-js resolves column names from a literal table name, so a generic
   * `T extends TenantScopedTable` leaves `.eq('tenant_id', …)` unresolvable.
   * Widening here — rather than at each call site — keeps every public method
   * below precisely typed and gives reviewers one line to audit.
   */
  private table(name: TenantScopedTable) {
    return serviceClient().from(name) as unknown as GenericTableBuilder;
  }

  /**
   * Scoped read. The `tenant_id` filter is applied before the caller sees the
   * builder, so every downstream `.eq()`, `.order()` and `.limit()` inherits it.
   */
  select<T extends TenantScopedTable>(
    table: T,
    columns = '*',
  ): PromiseLike<{ data: Tables[T]['Row'][] | null; error: PostgrestError | null }> {
    return this.table(table)
      .select(columns)
      .eq('tenant_id', this.tenantId) as unknown as PromiseLike<{
      data: Tables[T]['Row'][] | null;
      error: PostgrestError | null;
    }>;
  }

  /**
   * Insert with `tenant_id` injected.
   *
   * Callers pass rows without `tenant_id` — it is not merely defaulted but
   * overwritten, so a caller cannot smuggle a different tenant's id through.
   */
  insert<T extends TenantScopedTable>(
    table: T,
    rows:
      | Omit<Tables[T]['Insert'], 'tenant_id'>
      | Omit<Tables[T]['Insert'], 'tenant_id'>[],
  ): PromiseLike<{ data: Tables[T]['Row'][] | null; error: PostgrestError | null }> {
    const list = Array.isArray(rows) ? rows : [rows];
    const scoped = list.map((row) => ({ ...row, tenant_id: this.tenantId }));

    return this.table(table).insert(scoped).select() as PromiseLike<{
      data: Tables[T]['Row'][] | null;
      error: PostgrestError | null;
    }>;
  }

  update<T extends TenantScopedTable>(
    table: T,
    id: string,
    patch: Omit<Tables[T]['Update'], 'tenant_id' | 'id'>,
  ): PromiseLike<{ data: Tables[T]['Row'] | null; error: PostgrestError | null }> {
    return this.table(table)
      .update(patch)
      .eq('tenant_id', this.tenantId)
      .eq('id', id)
      .select()
      .maybeSingle() as PromiseLike<{
      data: Tables[T]['Row'] | null;
      error: PostgrestError | null;
    }>;
  }

  /**
   * Soft delete. Hard deletion of business records happens only through the
   * DPDP/GDPR erasure path, which is separately audited.
   */
  softDelete(
    table: TenantScopedTable,
    id: string,
  ): PromiseLike<{ error: PostgrestError | null }> {
    return this.table(table)
      .update({ deleted_at: new Date().toISOString() })
      .eq('tenant_id', this.tenantId)
      .eq('id', id) as PromiseLike<{ error: PostgrestError | null }>;
  }

  /** Calls a Postgres function with `p_tenant_id` bound to this scope. */
  rpc<K extends keyof Schema['Functions']>(
    fn: K,
    args: Omit<Schema['Functions'][K]['Args'], 'p_tenant_id'>,
  ): PromiseLike<{
    data: Schema['Functions'][K]['Returns'] | null;
    error: PostgrestError | null;
  }> {
    return serviceClient().rpc(fn as never, {
      ...args,
      p_tenant_id: this.tenantId,
    } as never);
  }
}
