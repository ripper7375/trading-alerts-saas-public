import type { Metadata } from 'next';

import { AgentDashboard } from '@/components/remittance/agent/dashboard';

export const metadata: Metadata = {
  title: 'DavinTrade',
  robots: { index: false, follow: false },
};

/**
 * `/remittance/agent` (Remittance Agent M4c). Signed-in only (`PROTECTED_PREFIXES`), Pixel-free
 * and not crawled; the agent routes decide who is an agent.
 */
export default function RemittanceAgentPage(): React.ReactElement {
  return <AgentDashboard />;
}
