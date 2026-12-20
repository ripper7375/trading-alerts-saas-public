'use client';

import { Headphones } from 'lucide-react';

import { useSupportChat } from '@/components/chat-widget/chat-context';
import { Button } from '@/components/ui/button';

/** Opens the Support Centre from the public reseller page. */
export function ContactSupportButton({
  label,
}: {
  label: string;
}): React.ReactElement {
  const { openChat } = useSupportChat();

  return (
    <Button
      type="button"
      onClick={openChat}
      className="h-auto whitespace-normal bg-amber-500 px-6 py-3 text-base font-bold text-slate-950 hover:bg-amber-400"
    >
      <Headphones aria-hidden="true" className="me-2 h-5 w-5 shrink-0" />
      {label}
    </Button>
  );
}
