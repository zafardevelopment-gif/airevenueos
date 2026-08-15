import type { Metadata } from 'next';
import { Card, CardHeader, Badge } from '@arvo/ui';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';
import { TemplateForm } from './template-form';
import { DeactivateTemplateButton } from './deactivate-template-button';

export const metadata: Metadata = { title: 'Prompt templates' };

/**
 * Default template/prompt library management (screen 65).
 *
 * HONEST GAP: `generateOnboardingAssets` (packages/core/src/onboarding/generation.ts)
 * always calls the LLM fresh per tenant and does not read from this table —
 * see the schema comment in migration 0018. This screen lets a platform admin
 * curate the library; wiring onboarding to fall back to it is unbuilt.
 */
export default async function AdminTemplatesPage() {
  await requirePlatformAdmin();
  const supabase = await supabaseServer();

  const { data: templates } = await supabase
    .from('prompt_templates')
    .select('id, industry, name, greeting, is_active')
    .order('industry')
    .order('name');

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Prompt templates
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">Starting-point prompts per industry.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {(templates ?? []).map((template) => (
          <Card key={template.id}>
            <CardHeader
              title={template.name}
              action={
                <div className="flex items-center gap-2">
                  <Badge tone="steel">{template.industry}</Badge>
                  {template.is_active && <DeactivateTemplateButton id={template.id} />}
                </div>
              }
            />
            {template.greeting && <p className="m-0 text-[13px] text-[var(--text-secondary)]">{template.greeting}</p>}
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="New template" />
        <TemplateForm />
      </Card>
    </div>
  );
}
