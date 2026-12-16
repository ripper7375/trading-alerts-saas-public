'use client';

// Ported + adapted from
// seed-code/trading-conversational-ai-ui-pages-increment/components/chat-widget/chat-context.tsx
// (Session 14-2, Decision 3). Adds chat_error/bot_typing wiring the seed's
// version didn't have -- lib/socket-client.ts (Session 14-2, Decision 2) now
// exposes those as real callbacks instead of only support_message.

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import { usePathname } from 'next/navigation';
import { SessionContext } from 'next-auth/react';

import { isTerminalAdsPath } from '@/lib/ads/preview-links';
import { observeUnauthorizedResponses } from '@/lib/chat/unauthorized-observer';
import {
  chatSocketManager,
  type ChatMessage,
  type ChatError,
  type ChatSocketCallbacks,
} from '@/lib/socket-client';

interface SupportChatContextType {
  isOpen: boolean;
  isMinimized: boolean;
  messages: ChatMessage[];
  isTyping: boolean;
  activeTopic: string;
  chatError: ChatError | null;
  openChat: () => void;
  closeChat: () => void;
  toggleChat: () => void;
  minimizeChat: () => void;
  openChatWithMessage: (initialText: string, topic?: string) => void;
  sendMessage: (text: string, topic?: string) => void;
  setActiveTopic: (topic: string) => void;
  dismissChatError: () => void;
}

const SupportChatContext = createContext<SupportChatContextType | undefined>(
  undefined
);

const initialWelcomeMessages: ChatMessage[] = [
  {
    id: 'welcome-1',
    sender: 'bot',
    text: 'Welcome to DavinTrade Support Centre! How can we help you today?',
    // Raw ISO timestamp — formatted for display at render time via
    // useLocale()'s formatTimestamp(), since this module-level array is
    // built outside any component and cannot call useLocale() itself.
    timestamp: new Date().toISOString(),
  },
];

export function SupportChatProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(
    initialWelcomeMessages
  );
  const [isTyping, setIsTyping] = useState(false);
  const [activeTopic, setActiveTopic] = useState('Product Info');
  const [chatError, setChatError] = useState<ChatError | null>(null);

  // `/terminal-ads` (plan TA-P5) has no support chat: its visitor is signed out and the button is not
  // shown (`FloatingChatTrigger`), so no token is asked for and no socket is opened there. Leaving the
  // route connects as usual; `initSocket` does nothing while a socket is already there.
  const onAdRoute = isTerminalAdsPath(usePathname());

  const socketCallbacks = useMemo<ChatSocketCallbacks>(
    () => ({
      onMessage: (incomingMsg) => {
        setMessages((prev) => [...prev, incomingMsg]);
        setIsTyping(false);
      },
      onTyping: (typing) => {
        setIsTyping(typing);
      },
      onError: (error) => {
        setChatError(error);
        setIsTyping(false);
      },
      onConnectionChange: (connected) => {
        // the "session expired" error is answered by the new connection
        if (connected) {
          setChatError((error) =>
            error?.code === 'UNAUTHORIZED' ? null : error
          );
        }
      },
    }),
    []
  );

  useEffect(() => {
    if (onAdRoute) return;
    void chatSocketManager.initSocket(socketCallbacks);
  }, [onAdRoute, socketCallbacks]);

  // WS-23 (D-25): an open socket keeps its account's chat quota, so it is closed
  // as soon as that session is over. The context is read directly because
  // `useSession()` throws where there is no `<SessionProvider>`.
  const session = useContext(SessionContext);
  const sessionStatus = session?.status;
  const sessionUserId = session?.data?.user?.id;
  const hasSessionProvider = session !== undefined;
  /** The signed-in account last seen; `loading` in between changes nothing. */
  const signedInUser = useRef<string | null>(null);
  const signedIn = useRef(false);

  useEffect(() => {
    signedIn.current = sessionStatus === 'authenticated';
    if (sessionStatus === undefined || sessionStatus === 'loading') return;

    const userId =
      sessionStatus === 'authenticated' ? (sessionUserId ?? '') : null;
    const previous = signedInUser.current;
    signedInUser.current = userId;
    if (previous !== null && previous !== userId) {
      chatSocketManager.disconnect();
    }
  }, [sessionStatus, sessionUserId]);

  useEffect(() => {
    if (!hasSessionProvider) return undefined;
    return () => chatSocketManager.disconnect();
  }, [hasSessionProvider]);

  useEffect(
    () =>
      observeUnauthorizedResponses(() => {
        // A visitor's guest socket has no session to lose.
        if (signedIn.current || chatSocketManager.getStatus().authenticated) {
          chatSocketManager.disconnect();
        }
      }),
    []
  );

  /** Opening the chat re-opens a socket that was closed. */
  const reconnect = () => {
    if (!onAdRoute) void chatSocketManager.initSocket(socketCallbacks);
  };

  const openChat = () => {
    reconnect();
    setIsOpen(true);
    setIsMinimized(false);
  };

  const closeChat = () => {
    setIsOpen(false);
  };

  const toggleChat = () => {
    if (!isOpen) {
      reconnect();
      setIsOpen(true);
      setIsMinimized(false);
    } else {
      setIsMinimized(!isMinimized);
    }
  };

  const minimizeChat = () => {
    setIsMinimized(!isMinimized);
  };

  const sendMessage = (text: string, topic?: string) => {
    if (!text.trim()) return;
    setChatError(null);

    const userMsg = chatSocketManager.sendMessage(
      text,
      topic || activeTopic,
      (fallbackReply) => {
        setMessages((prev) => [...prev, fallbackReply]);
        setIsTyping(false);
      }
    );

    setMessages((prev) => [...prev, userMsg]);
    setIsTyping(true);
  };

  const openChatWithMessage = (initialText: string, topic?: string) => {
    setIsOpen(true);
    setIsMinimized(false);
    if (topic) setActiveTopic(topic);
    if (initialText.trim()) {
      sendMessage(initialText, topic);
    }
  };

  const dismissChatError = () => setChatError(null);

  return (
    <SupportChatContext.Provider
      value={{
        isOpen,
        isMinimized,
        messages,
        isTyping,
        activeTopic,
        chatError,
        openChat,
        closeChat,
        toggleChat,
        minimizeChat,
        openChatWithMessage,
        sendMessage,
        setActiveTopic,
        dismissChatError,
      }}
    >
      {children}
    </SupportChatContext.Provider>
  );
}

export function useSupportChat() {
  const context = useContext(SupportChatContext);
  if (!context) {
    throw new Error('useSupportChat must be used within a SupportChatProvider');
  }
  return context;
}
