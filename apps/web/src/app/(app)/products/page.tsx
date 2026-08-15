import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, Badge, EmptyState, Button } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Products' };

/**
 * Product list (screen 28).
 *
 * Completeness is surfaced per product because a product with no pricing and
 * no objection handling is one the AI will constantly say "let me check"
 * about. Showing what is missing is more useful than showing what exists.
 */
export default async function ProductsPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: products } = await supabase
    .from('products')
    .select('id, name, description, pricing, objections, is_active, currency, updated_at')
    .eq('tenant_id', session.tenantId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false });

  const list = products ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
            Products
          </h1>
          <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
            What your AI employees sell. Everything here feeds their knowledge.
          </p>
        </div>
        <Link href="/products/new" className="no-underline">
          <Button variant="primary">Add a product</Button>
        </Link>
      </div>

      {list.length === 0 ? (
        <EmptyState
          title="No products yet"
          description="Add what you sell — name, pricing, and the objections you hear most. Your AI uses this in every conversation."
          action={
            <Link href="/products/new" className="no-underline">
              <Button variant="primary">Add your first product</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {list.map((product) => {
            const gaps = missingPieces(product);

            return (
              <Card key={product.id}>
                <div className="flex items-start justify-between gap-3">
                  <Link
                    href={`/products/${product.id}`}
                    className="font-[family-name:var(--font-space-grotesk)] text-[19px] font-semibold text-[var(--text-primary)] no-underline hover:text-[var(--signal-amber)]"
                  >
                    {product.name}
                  </Link>
                  {!product.is_active && <Badge tone="steel">Paused</Badge>}
                </div>

                {product.description && (
                  <p className="m-0 mt-2 line-clamp-2 text-[14px] leading-[21px] text-[var(--text-secondary)]">
                    {product.description}
                  </p>
                )}

                {gaps.length > 0 ? (
                  <p className="m-0 mt-3 text-[12px] text-[var(--signal-amber)]">
                    Still needed: {gaps.join(', ')}
                  </p>
                ) : (
                  <p className="m-0 mt-3 text-[12px] text-[var(--circuit-teal)]">
                    Ready for your AI to sell
                  </p>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** What a product still needs before the AI can sell it confidently. */
function missingPieces(product: {
  description: string | null;
  pricing: unknown;
  objections: unknown;
}): string[] {
  const gaps: string[] = [];

  if (!product.description?.trim()) gaps.push('a description');
  if (!hasEntries(product.pricing)) gaps.push('pricing');
  if (!hasEntries(product.objections)) gaps.push('objection handling');

  return gaps;
}

function hasEntries(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object' && value !== null) {
    return Object.keys(value).length > 0;
  }
  return false;
}
