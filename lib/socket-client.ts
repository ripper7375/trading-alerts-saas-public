'use client';

// Ported + adapted from
// seed-code/trading-conversational-ai-ui-pages-increment/lib/socket-client.ts
// (Session 14-2, Decision 2). Wire contract frozen at Session 14-0 and proven
// live against the deployed Contabo stack at Session 14-1 -- do not deviate
// from the handshake shape, event names, or client_message payload shape
// without re-opening that contract.

import { io, Socket } from 'socket.io-client';

export interface ChatMessage {
  id: string;
  sender: 'user' | 'bot' | 'agent' | 'system';
  /**
   * Raw ISO-8601 timestamp (from `new Date().toISOString()`). Stored raw
   * because this class is a plain TS module (no React/useLocale access) —
   * consumers must format it for display via useLocale()'s
   * formatTimestamp() at render time, not here.
   */
  timestamp: string;
  text: string;
  topic?: string;
  quickReplies?: string[];
}

export interface ChatError {
  code:
    | 'UNAUTHORIZED'
    | 'RATE_LIMIT_EXCEEDED'
    | 'QUOTA_EXCEEDED'
    | 'SERVER_ERROR';
  message: string;
}

export interface ChatSocketCallbacks {
  onMessage?: (msg: ChatMessage) => void;
  onTyping?: (isTyping: boolean) => void;
  onError?: (error: ChatError) => void;
  onConnectionChange?: (connected: boolean) => void;
}

const SOCKET_SERVER_URL = process.env['NEXT_PUBLIC_SOCKET_CHAT_URL'] ?? '';

export interface ChatSocketStatus {
  /** `initSocket()` ran and nothing has closed the socket since. */
  initialized: boolean;
  connected: boolean;
  /** The current socket was opened with a signed-in user's token. */
  authenticated: boolean;
}

/** A message sent while a closed socket is being re-opened. */
interface PendingMessage {
  message: ChatMessage;
  onFallbackReply?: (reply: ChatMessage) => void;
}

/** `client_message` carries no client-asserted `sender` -- the server stamps
 * socket.data.user from the handshake token (Session 14-0 §4). */
function clientMessagePayload({ id, text, topic, timestamp }: ChatMessage) {
  return { id, text, topic, timestamp };
}

/** `null`: the server has no session. `undefined`: it could not be asked. */
async function fetchChatToken(): Promise<string | null | undefined> {
  try {
    const res = await fetch('/api/chat/token');
    if (res.ok) {
      return ((await res.json()) as { token: string | null }).token;
    }
  } catch (err) {
    console.warn('[Socket.io] Failed to fetch chat handshake token:', err);
  }
  return undefined;
}

type SendHandshake = (auth: { token: string | null }) => void;

class ChatSocketManager {
  private socket: Socket | null = null;
  private isConnected = false;
  private initStarted = false;
  private isAuthenticatedSocket = false;
  /** Bumped whenever the socket is closed, so an older `initSocket()` stops. */
  private generation = 0;
  /** Bumped whenever a transport opens or is lost: one handshake per transport. */
  private handshake = 0;
  /** A socket was closed; the next user action opens a new one. */
  private needsReconnect = false;
  private callbacks: ChatSocketCallbacks | null = null;
  private pending: PendingMessage[] = [];

  /**
   * Fetches the BFF handshake token (GET /api/chat/token) then connects.
   * A missing/empty NEXT_PUBLIC_SOCKET_CHAT_URL is a supported offline mode,
   * not an error -- sendMessage() below degrades to the canned fallback
   * generator and nothing here throws or logs noise for that case.
   */
  public async initSocket(
    callbacks?: ChatSocketCallbacks
  ): Promise<Socket | null> {
    if (callbacks) this.callbacks = callbacks;
    if (this.initStarted) return this.socket;
    this.initStarted = true;

    if (!SOCKET_SERVER_URL) {
      return null;
    }

    const generation = this.generation;
    // no token, for whatever reason: connect as a guest
    const token = (await fetchChatToken()) ?? null;

    // disconnect() was called while the token was on its way: that session is
    // over, so its token must not open a socket.
    if (generation !== this.generation) return null;

    try {
      let firstHandshake = true;
      const socket = io(SOCKET_SERVER_URL, {
        // Asked each time a transport opens. The token lives 300 s, so only the
        // first handshake may send the one fetched above.
        auth: (send: SendHandshake) => {
          this.handshake += 1;
          if (firstHandshake) {
            firstHandshake = false;
            send({ token });
          } else {
            void this.reauthenticate(generation, this.handshake, send);
          }
        },
        transports: ['websocket', 'polling'],
        reconnectionAttempts: 5,
        reconnectionDelay: 1000,
      });
      this.socket = socket;
      this.isAuthenticatedSocket = Boolean(token);

      socket.on('connect', () => {
        this.isConnected = true;
        this.needsReconnect = false;
        this.callbacks?.onConnectionChange?.(true);
        this.sendPending(socket);
      });

      socket.on('disconnect', (reason) => {
        this.handshake += 1;
        this.isConnected = false;
        this.callbacks?.onConnectionChange?.(false);
        // Closed by the server (the 15-minute cap of an authenticated socket):
        // socket.io does not retry, and neither does this class until the user
        // opens the chat or sends again.
        if (reason === 'io server disconnect') this.releaseSocket();
      });

      socket.on('support_message', (data: ChatMessage) => {
        this.callbacks?.onMessage?.(data);
      });

      socket.on('bot_typing', (data: { isTyping: boolean }) => {
        this.callbacks?.onTyping?.(data.isTyping);
      });

      socket.on('chat_error', (data: ChatError) => {
        this.callbacks?.onError?.(data);
      });

      // Only a re-opened socket has messages waiting on it.
      if (this.needsReconnect) {
        socket.on('connect_error', () => {
          this.answerPendingOffline();
          this.needsReconnect = false;
          // `active` is false when the server refused the handshake.
          if (!socket.active) this.releaseSocket();
        });
      }
    } catch (err) {
      console.warn('[Socket.io] Initialization fallback mode active:', err);
      this.answerPendingOffline();
      this.releaseSocket();
    }

    return this.socket;
  }

  /** The handshake of a reconnect, with a token asked for now. */
  private async reauthenticate(
    generation: number,
    handshake: number,
    send: SendHandshake
  ): Promise<void> {
    const token = await fetchChatToken();
    // The socket was closed meanwhile, or this transport is gone. A second
    // CONNECT on the next one would make the server drop it.
    if (generation !== this.generation || handshake !== this.handshake) return;

    // An account's socket never carries on as a guest's.
    if (this.isAuthenticatedSocket && !token) {
      if (token === null) {
        this.disconnect(); // the session has ended
      } else {
        // could not be asked: the next user action opens a new socket
        this.answerPendingOffline();
        this.releaseSocket();
      }
      return;
    }

    this.isAuthenticatedSocket = Boolean(token);
    send({ token: token ?? null });
  }

  /**
   * Closes the socket because the session it was opened for is over (sign-out,
   * another account, or a 401). Messages still waiting for a connection are
   * dropped: they must never be sent under the next session.
   */
  public disconnect(): void {
    this.pending = [];
    this.releaseSocket();
    this.callbacks?.onTyping?.(false);
    this.callbacks?.onConnectionChange?.(false);
  }

  public getStatus(): ChatSocketStatus {
    return {
      initialized: this.initStarted,
      connected: this.isConnected,
      authenticated: this.isAuthenticatedSocket,
    };
  }

  public sendMessage(
    text: string,
    topic?: string,
    onFallbackReply?: (reply: ChatMessage) => void
  ): ChatMessage {
    const userMessage: ChatMessage = {
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: 'user',
      text,
      timestamp: new Date().toISOString(),
      topic,
    };

    if (this.socket && this.isConnected) {
      this.socket.emit('client_message', clientMessagePayload(userMessage));
    } else if (SOCKET_SERVER_URL && this.needsReconnect && this.callbacks) {
      this.pending.push({ message: userMessage, onFallbackReply });
      void this.initSocket();
    } else {
      this.replyOffline(userMessage, onFallbackReply);
    }

    return userMessage;
  }

  private releaseSocket(): void {
    const socket = this.socket;
    this.generation += 1;
    this.socket = null;
    this.isConnected = false;
    this.initStarted = false;
    this.isAuthenticatedSocket = false;
    this.needsReconnect = true;
    socket?.removeAllListeners();
    socket?.disconnect();
  }

  private sendPending(socket: Socket): void {
    for (const { message } of this.pending.splice(0)) {
      socket.emit('client_message', clientMessagePayload(message));
    }
  }

  private answerPendingOffline(): void {
    for (const { message, onFallbackReply } of this.pending.splice(0)) {
      this.replyOffline(message, onFallbackReply);
    }
  }

  private replyOffline(
    message: ChatMessage,
    onFallbackReply?: (reply: ChatMessage) => void
  ): void {
    setTimeout(() => {
      onFallbackReply?.(
        this.generateFallbackResponse(message.text, message.topic)
      );
    }, 1000);
  }

  private generateFallbackResponse(
    userText: string,
    topic?: string
  ): ChatMessage {
    const lower = userText.toLowerCase();
    let replyText =
      'Hello! This is DavinTrade Support. Ask about features, your account or billing.';

    if (
      lower.includes('product info') ||
      lower.includes('feature') ||
      lower.includes('terminal')
    ) {
      replyText =
        'DavinTrade shows XAUUSD charts on M5 and M15, with price alerts for PRO members.';
    } else if (
      lower.includes('technical support') ||
      lower.includes('alert') ||
      lower.includes('bug') ||
      lower.includes('help')
    ) {
      replyText =
        'Our server checks price alerts and marks triggered ones on your Alerts page. If a chart looks out of date, refresh the page.';
    } else if (
      lower.includes('pro subscription') ||
      lower.includes('pro') ||
      lower.includes('upgrade') ||
      lower.includes('tier')
    ) {
      replyText =
        'PRO adds the multi-timeframe overlay and up to 100 price alerts. See the Pricing page.';
    } else if (
      lower.includes('billing') ||
      lower.includes('invoice') ||
      lower.includes('payment') ||
      lower.includes('card')
    ) {
      replyText =
        'Payments are processed by Stripe. You can view invoices and update payment details in Settings -> Billing & Invoices.';
    } else if (lower.includes('how can i help you today')) {
      replyText =
        'Welcome to DavinTrade Support Centre! You can ask me about Product Info, Technical Support, PRO Subscriptions, or Billing details.';
    }

    return {
      id: `bot-${Date.now()}`,
      sender: 'bot',
      text: replyText,
      timestamp: new Date().toISOString(),
      topic,
    };
  }
}

export const chatSocketManager = new ChatSocketManager();
