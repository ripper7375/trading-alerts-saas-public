import Link from 'next/link';

const TABS = [
  ['/admin/remittance', 'Orders'],
  ['/admin/remittance/agents', 'Agents'],
  ['/admin/remittance/funding', 'Top-ups & withdrawals'],
  ['/admin/remittance/treasury', 'Treasury import'],
  ['/admin/remittance/settings', 'Settings & countries'],
] as const;

/** Remittance Agent admin console (Milestone 4c). Access is checked by `app/admin/layout.tsx`. */
export default function RemittanceAdminLayout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="space-y-6">
      <nav
        aria-label="Remittance sections"
        className="flex flex-wrap gap-2 border-b border-border pb-3"
      >
        {TABS.map(([href, label]) => (
          <Link
            key={href}
            href={href}
            className="rounded-md px-3 py-1.5 text-sm text-foreground hover:bg-muted"
          >
            {label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
