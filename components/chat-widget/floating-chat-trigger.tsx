'use client';

// Ported unchanged from
// seed-code/trading-conversational-ai-ui-pages-increment/components/chat-widget/floating-chat-trigger.tsx
// (Session 14-2, Decision 3) — its useSupportChat()/useLocale() surface is
// identical in the main repo, so no adaptation was needed.

import { useSupportChat } from '@/components/chat-widget/chat-context';
import { Headphones } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { isTerminalAdsPath } from '@/lib/ads/preview-links';
import { useLocale } from '@/lib/context/locale-context';

export function FloatingChatTrigger() {
  const { isOpen, toggleChat } = useSupportChat();
  const { t } = useLocale();
  const pathname = usePathname();

  if (isOpen) return null;

  // TA-P3 (decision F-2): the ad route and its quota page show no Support Centre button. It would
  // float over the AI chat area, the preview modals and the countdown corner of a signed-out visitor.
  if (isTerminalAdsPath(pathname)) return null;

  return (
    <button
      onClick={toggleChat}
      className="fixed bottom-[calc(1.25rem_+_var(--floating-bottom-inset,0px))] right-5 z-40 flex items-center space-x-2.5 rounded-full border border-amber-300/40 bg-gradient-to-r from-amber-500 via-amber-600 to-amber-500 px-5 py-3 text-sm font-extrabold text-slate-950 shadow-2xl shadow-amber-500/40 transition-all duration-300 hover:scale-105 hover:shadow-amber-500/60 active:scale-95"
      aria-label={t('Open Support Centre Chat')}
    >
      <div className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-950/20">
        <Headphones className="h-4 w-4 text-slate-950" />
      </div>
      <span className="text-xs uppercase tracking-wide">
        {t('Support Centre')}
      </span>
      <span className="flex h-2 w-2 animate-ping rounded-full bg-slate-950" />
    </button>
  );
}
