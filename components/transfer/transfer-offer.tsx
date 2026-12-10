'use client';

/**
 * The "Pay by bank transfer" link under the card button (WP-B2). It asks the
 * server (`GET /api/payments/transfer`) and renders only on a yes, so a visitor
 * outside Thailand, with the flag off, or who may not use transfer never sees
 * it. The server decides; nothing here checks a country.
 *
 * @module components/transfer/transfer-offer
 */

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

export function TransferOffer(): React.ReactElement | null {
  const { t } = useLocale();
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch('/api/payments/transfer', {
          cache: 'no-store',
        });
        const body = (await response.json()) as { available?: unknown };
        if (!cancelled) setAvailable(body.available === true);
      } catch {
        if (!cancelled) setAvailable(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!available) return null;

  return (
    <Button asChild variant="outline" className="mt-3 w-full">
      <Link href="/checkout/transfer">
        {t('checkout.transfer_cta', 'Pay by bank transfer (PromptPay)')}
      </Link>
    </Button>
  );
}
