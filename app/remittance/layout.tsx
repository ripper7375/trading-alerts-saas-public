import { MarketingNavbar } from '@/components/marketing/marketing-navbar';
import { getServerAppearance } from '@/lib/appearance/server-appearance';

/** The agent pages sit outside `(marketing)`, so they render the site header themselves. */
export default async function RemittanceLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.ReactElement> {
  const appearance = await getServerAppearance();

  return (
    <div data-accent={appearance.accent}>
      <MarketingNavbar />
      {children}
    </div>
  );
}
