import { MarketingNavbar } from '@/components/marketing/marketing-navbar';
import { getServerAppearance } from '@/lib/appearance/server-appearance';

/**
 * `/pay/local` layout (Remittance Agent M4b): a public page outside `(marketing)`, so it renders the
 * site header itself and applies the visitor's saved appearance, as `/redeem` does.
 */
export default async function PayLocalLayout({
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
