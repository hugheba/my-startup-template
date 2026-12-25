import Link from 'next/link';

/** In the root layout, so the policy is linked on every page. */
export function SiteFooter() {
  return (
    <footer className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 border-t p-6 text-sm">
      <Link href="/privacy" className="underline">
        Privacy policy
      </Link>
    </footer>
  );
}
