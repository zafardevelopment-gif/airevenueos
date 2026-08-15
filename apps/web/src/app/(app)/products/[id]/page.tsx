import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireCapability, supabaseServer } from '@/lib/auth';
import { ProductForm, type ProductFormValues } from '../product-form';

export const metadata: Metadata = { title: 'Edit product' };

/**
 * Product detail / edit (screen 29).
 *
 * `pricing` and `objections` are jsonb, so their shape is validated on read as
 * well as on write — a row written before a schema change should degrade to an
 * empty form rather than crashing the page.
 */
export default async function ProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireCapability('products.manage');
  const { id } = await params;
  const supabase = await supabaseServer();

  const { data: product } = await supabase
    .from('products')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();

  if (!product) notFound();

  const initial: ProductFormValues = {
    id: product.id,
    name: product.name,
    description: product.description ?? '',
    currency: product.currency ?? 'INR',
    refundPolicy: product.refund_policy ?? '',
    trialDetails: product.trial_details ?? '',
    signupUrl: product.signup_url ?? '',
    paymentUrl: product.payment_url ?? '',
    demoUrl: product.demo_url ?? '',
    plans: readPlans(product.pricing),
    objections: readObjections(product.objections),
  };

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <Link
          href="/products"
          className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
        >
          ← Products
        </Link>
        <h1 className="m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          {product.name}
        </h1>
      </div>

      <ProductForm initial={initial} />
    </div>
  );
}

function readPlans(pricing: unknown): ProductFormValues['plans'] {
  if (typeof pricing !== 'object' || pricing === null) return [];
  const plans = (pricing as Record<string, unknown>).plans;
  if (!Array.isArray(plans)) return [];

  return plans.flatMap((plan) => {
    if (typeof plan !== 'object' || plan === null) return [];
    const row = plan as Record<string, unknown>;
    // Price may have been stored as a number by an older write path; anything
    // else (an object, null) becomes an empty field rather than "[object Object]".
    const price =
      typeof row.price === 'string'
        ? row.price
        : typeof row.price === 'number'
          ? String(row.price)
          : '';

    return [
      {
        name: typeof row.name === 'string' ? row.name : '',
        price,
        interval: typeof row.interval === 'string' ? row.interval : 'month',
      },
    ];
  });
}

function readObjections(value: unknown): ProductFormValues['objections'] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const row = item as Record<string, unknown>;
    if (typeof row.objection !== 'string' || typeof row.response !== 'string') return [];
    return [{ objection: row.objection, response: row.response }];
  });
}
