import { ReviewPrompts } from '@/components/reseller/review-prompts';
import { WaitingClaims } from '@/components/reseller/waiting-claim-banner';

/**
 * The plan pages also show any reseller code still waiting for activation, and ask the customer to
 * rate a reseller they used.
 */
export default function BillingLayout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <>
      <WaitingClaims />
      <ReviewPrompts />
      {children}
    </>
  );
}
