import { TransferOrderPage } from '@/components/transfer/transfer-order-page';

interface PageProps {
  params: Promise<{ reference: string }>;
}

export default async function TransferOrderRoute({
  params,
}: PageProps): Promise<React.ReactElement> {
  const { reference } = await params;
  return <TransferOrderPage reference={reference} />;
}
