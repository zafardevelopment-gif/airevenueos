import type { Metadata } from 'next';
import { requireSession, supabaseServer } from '@/lib/auth';
import { TasksList } from './tasks-list';

export const metadata: Metadata = { title: 'Tasks' };

/**
 * Tasks & activities (screen 37).
 */
export default async function TasksPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: tasks } = await supabase
    .from('tasks')
    .select('id, title, due_at, status, lead_id')
    .eq('tenant_id', session.tenantId)
    .order('status')
    .order('due_at', { ascending: true, nullsFirst: false });

  const leadIds = [...new Set((tasks ?? []).map((t) => t.lead_id).filter((id): id is string => Boolean(id)))];
  const { data: leads } =
    leadIds.length > 0
      ? await supabase.from('leads').select('id, full_name, phone_e164').in('id', leadIds)
      : { data: [] };

  const leadsById = new Map((leads ?? []).map((l) => [l.id, l]));

  const enriched = (tasks ?? []).map((task) => ({
    ...task,
    leadName: task.lead_id
      ? leadsById.get(task.lead_id)?.full_name ?? leadsById.get(task.lead_id)?.phone_e164 ?? null
      : null,
  }));

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Tasks
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Follow-ups and reminders, in one list.
        </p>
      </div>

      <TasksList tasks={enriched} />
    </div>
  );
}
