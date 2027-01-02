'use client';

/**
 * `/remittance/agent` (Remittance Agent M4c, design rev 5.3, section 3.3 step 7): the standing
 * warning about the answer deadline, then orders, availability, accounts and wallet. Everything is
 * decided by the server; this shows it.
 */

import { useCallback, useEffect, useState } from 'react';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useLocale } from '@/lib/context/locale-context';

import { AgentAccounts } from './accounts';
import { callAgent } from './api';
import { AgentAvailability, type Availability } from './availability';
import { agentError } from './errors';
import { AgentOrders, type Ticket } from './orders';
import { AgentWallet, type Wallet } from './wallet';

const REFRESH_MS = 60_000;
const SECONDS_PER_HOUR = 3600;

export function AgentDashboard(): React.ReactElement {
  const { t } = useLocale();
  const [queue, setQueue] = useState<{
    tickets: Ticket[];
    wallet: Wallet;
  } | null>(null);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    const answer = await callAgent<{ tickets: Ticket[]; wallet: Wallet }>(
      '/queue'
    );
    if (answer.ok) {
      setQueue(answer.data);
      setError(null);
    } else setError(answer.code);
  }, []);

  const loadAvailability = useCallback(async () => {
    const answer = await callAgent<Availability>('/availability');
    if (answer.ok) setAvailability(answer.data);
  }, []);

  useEffect(() => {
    void loadQueue();
    void loadAvailability();
    const timer = window.setInterval(() => void loadQueue(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [loadQueue, loadAvailability]);

  const hours = availability
    ? String(availability.slaOperatingSeconds / SECONDS_PER_HOUR)
    : '…';

  return (
    <main className="container mx-auto max-w-3xl space-y-6 px-4 py-10">
      <h1 className="text-3xl font-bold text-foreground">
        {t('ra.title', 'Agent dashboard')}
      </h1>
      {error === 'REMITTANCE_AGENT_REQUIRED' ? (
        <p role="status" className="rounded-lg border bg-muted/40 p-4">
          {t('ra.not_agent', 'This account is not an active remittance agent.')}
        </p>
      ) : (
        <>
          <section
            aria-labelledby="ra-warning"
            className="rounded-lg border border-amber-500/60 bg-amber-500/10 p-4 text-sm"
          >
            <h2 id="ra-warning" className="font-semibold">
              {t('ra.warn_title', 'Answer every payment proof in time')}
            </h2>
            <p className="mt-1">
              {t(
                'ra.warn',
                'Check your bank app and press Confirm received, or Pending clearing for a slow bank, within {hours} operating hours. If you do not, your account is paused and new orders, with their Remittance Fees, go to other agents.'
              ).replace('{hours}', hours)}
            </p>
            {availability?.slaPaused ? (
              <p role="alert" className="mt-2 font-medium">
                {t(
                  'ra.paused_sla',
                  'Your account is paused because a deadline passed. New orders go to other agents.'
                )}
              </p>
            ) : null}
            {availability?.adminPaused ? (
              <p role="alert" className="mt-2 font-medium">
                {t('ra.paused_admin', 'DavinTrade has paused your account.')}
              </p>
            ) : null}
          </section>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {agentError(t, error)}
            </p>
          ) : null}
          <Tabs defaultValue="ra-orders">
            <TabsList className="h-auto flex-wrap">
              <TabsTrigger value="ra-orders">
                {t('ra.tab_orders', 'Orders')}
              </TabsTrigger>
              <TabsTrigger value="ra-hours">
                {t('ra.tab_hours', 'Availability')}
              </TabsTrigger>
              <TabsTrigger value="ra-accounts">
                {t('ra.tab_accounts', 'Accounts')}
              </TabsTrigger>
              <TabsTrigger value="ra-wallet">
                {t('ra.tab_wallet', 'Wallet')}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="ra-orders">
              {queue ? (
                <AgentOrders
                  tickets={queue.tickets}
                  onRefresh={() => void loadQueue()}
                />
              ) : (
                <p className="text-sm">{t('Loading...')}</p>
              )}
            </TabsContent>
            <TabsContent value="ra-hours">
              {availability ? (
                <AgentAvailability
                  data={availability}
                  onSaved={() => void loadAvailability()}
                />
              ) : null}
            </TabsContent>
            <TabsContent value="ra-accounts">
              <AgentAccounts />
            </TabsContent>
            <TabsContent value="ra-wallet">
              {queue ? (
                <AgentWallet
                  wallet={queue.wallet}
                  onChanged={() => void loadQueue()}
                />
              ) : null}
            </TabsContent>
          </Tabs>
        </>
      )}
    </main>
  );
}
