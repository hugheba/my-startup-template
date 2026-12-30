import type { Metadata } from 'next';

import { ExamplePanel } from '@/features/example/components/example-panel';

export const metadata: Metadata = { title: 'Example' };

export default function Page() {
  return (
    <main className="mx-auto flex max-w-lg flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">Example</h1>
      <ExamplePanel />
    </main>
  );
}
