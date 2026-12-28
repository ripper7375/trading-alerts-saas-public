import { MarketingNavbar } from '@/components/marketing/marketing-navbar';
import { getServerAppearance } from '@/lib/appearance/server-appearance';

interface RedeemLayoutProps {
  children: React.ReactNode;
}

/**
 * `/redeem` layout (Reseller M2): the reseller pass page. Public shell (a
 * logged-out visitor sees the sign-in prompt), with the user's saved appearance
 * applied on the server. The route is outside `(marketing)`, so it renders the
 * site header itself.
 */
export default async function RedeemLayout({
  children,
}: RedeemLayoutProps): Promise<React.ReactElement> {
  const appearance = await getServerAppearance();

  return (
    <div
      data-accent={appearance.accent}
      style={
        {
          '--chart-candle-up': appearance.chartUpColor,
          '--chart-candle-down': appearance.chartDownColor,
          '--chart-grid-opacity': (appearance.gridOpacity / 100).toString(),
        } as React.CSSProperties
      }
    >
      <MarketingNavbar />
      {children}
    </div>
  );
}
