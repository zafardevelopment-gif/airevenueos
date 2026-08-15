import type { Metadata } from 'next';
import Link from 'next/link';
import { requireCapability } from '@/lib/auth';
import { ProductForm } from '../product-form';

export const metadata: Metadata = { title: 'Add a product' };

export default async function NewProductPage() {
  await requireCapability('products.manage');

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
          Add a product
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Everything you enter here becomes something your AI can talk about.
        </p>
      </div>

      <ProductForm />
    </div>
  );
}
