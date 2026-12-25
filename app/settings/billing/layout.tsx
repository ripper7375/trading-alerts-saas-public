import { WaitingClaims } from '@/components/reseller/waiting-claim-banner';

/** The plan pages also show any reseller code still waiting for activation. */
export default function BillingLayout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <>
      <WaitingClaims />
      {children}
    </>
  );
}
