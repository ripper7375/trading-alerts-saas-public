'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  CONSENT_ENDPOINT,
  CONSENT_VERSION,
  hasCurrentConsentDecision,
  isMarketingConsented,
  type ConsentChoice,
  type ConsentRecord,
} from '@/lib/consent/consent';
import { setWithdrawalPending } from '@/lib/tracking/browser-gate';
import {
  buildTrackingContext,
  captureAttribution,
  clearAttribution,
  clearMetaCookies,
} from '@/lib/tracking/events';

export interface ConsentContextValue {
  /** The recorded choice, which may belong to an older policy version. */
  consent: ConsentRecord | null;
  /** Whether the visitor has answered for the current version. */
  hasDecided: boolean;
  /** The gate for marketing and attribution code (TA-T3). Closes the moment Reject is pressed. */
  isMarketingAllowed: boolean;
  /** A choice is being saved. */
  isPending: boolean;
  /** The last save failed; nothing changed. */
  hasError: boolean;
  isSettingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
  /**
   * Saves the choice on the server (cookies). Resolves `false`, leaving the recorded choice as it
   * was, if that fails. Pressing Reject drops the campaign parameters and Meta's cookies at once.
   */
  saveConsent: (choice: ConsentChoice) => Promise<boolean>;
}

/**
 * Without a provider (a component rendered on its own, the tests) there is nothing to ask and nothing
 * allowed.
 */
const ConsentContext = createContext<ConsentContextValue>({
  consent: null,
  hasDecided: true,
  isMarketingAllowed: false,
  isPending: false,
  hasError: false,
  isSettingsOpen: false,
  openSettings: () => undefined,
  closeSettings: () => undefined,
  saveConsent: async () => false,
});

export function useConsent(): ConsentContextValue {
  return useContext(ConsentContext);
}

/** Reject and withdrawal: nothing about the campaign stays in the browser (Option A, F-9). */
function forgetCampaign(): void {
  clearAttribution();
  clearMetaCookies();
}

/** Accept: tells the server which page and campaign the choice was made on. */
function campaignContext() {
  captureAttribution(window.location.search);
  return buildTrackingContext();
}

export function ConsentProvider({
  children,
  initialConsent = null,
}: {
  children: React.ReactNode;
  /** The `dt_consent` cookie as the server read it, so the banner never flashes. */
  initialConsent?: ConsentRecord | null;
}): React.JSX.Element {
  const [consent, setConsent] = useState<ConsentRecord | null>(initialConsent);
  const [isPending, setPending] = useState(false);
  const [isWithdrawing, setWithdrawing] = useState(false);
  const [hasError, setError] = useState(false);
  const [isSettingsOpen, setSettingsOpen] = useState(false);
  const inFlight = useRef(false);

  const openSettings = useCallback((): void => {
    setError(false);
    setSettingsOpen(true);
  }, []);
  const closeSettings = useCallback((): void => setSettingsOpen(false), []);

  const saveConsent = useCallback(
    async (choice: ConsentChoice): Promise<boolean> => {
      // two quick presses must not race each other
      if (inFlight.current) return false;
      inFlight.current = true;
      setPending(true);
      setError(false);
      if (choice === 'reject') {
        // a slow save must not leave tracking running
        setWithdrawing(true);
        setWithdrawalPending(true);
        forgetCampaign();
      }
      try {
        const response = await fetch(CONSENT_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            choice,
            version: CONSENT_VERSION,
            ...(choice === 'accept' && { context: campaignContext() }),
          }),
          cache: 'no-store',
          keepalive: true,
        });
        if (!response.ok) {
          setError(true);
          return false;
        }
        setConsent({ version: CONSENT_VERSION, choice });
        setSettingsOpen(false);
        return true;
      } catch {
        setError(true);
        return false;
      } finally {
        inFlight.current = false;
        setPending(false);
        setWithdrawing(false);
        setWithdrawalPending(false);
      }
    },
    []
  );

  const value = useMemo<ConsentContextValue>(
    () => ({
      consent,
      hasDecided: hasCurrentConsentDecision(consent),
      isMarketingAllowed: !isWithdrawing && isMarketingConsented(consent),
      isPending,
      hasError,
      isSettingsOpen,
      openSettings,
      closeSettings,
      saveConsent,
    }),
    [
      consent,
      isWithdrawing,
      isPending,
      hasError,
      isSettingsOpen,
      openSettings,
      closeSettings,
      saveConsent,
    ]
  );

  return (
    <ConsentContext.Provider value={value}>{children}</ConsentContext.Provider>
  );
}
