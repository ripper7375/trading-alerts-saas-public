import { Suspense } from 'react';

import { IdentityCaptureGate } from '@/components/auth/identity-capture-gate';

export default function RegisterLayout({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <>
      {children}
      {/* The page does not wait for the setting. */}
      <Suspense fallback={null}>
        <IdentityCaptureGate />
      </Suspense>
    </>
  );
}
