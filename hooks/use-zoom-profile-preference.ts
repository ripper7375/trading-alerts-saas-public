'use client';

/**
 * useZoomProfilePreference — the chart timeframe profile the trader chose last,
 * so the workspace opens on it again.
 *
 * Remembered per browser in localStorage, like the hidden lines of
 * `/pro/currency-index`: it is a viewing convenience nothing else reads, and
 * storing it with the account would need a schema change and a migration.
 * `/terminal` and `/free` share it. Storage can be unavailable or throw
 * (private windows, blocked site data), so every access is guarded and the
 * charts then open on the default profile.
 *
 * The stored value is read after mount, not in the state initializer, so the
 * server render and the first client render agree. Until then the profile is
 * `null`: no chart is drawn on one profile only to be redrawn on another.
 *
 * @module hooks/use-zoom-profile-preference
 */

import { useCallback, useEffect, useState } from 'react';

import {
  DEFAULT_ZOOM_PROFILE_ID,
  ZOOM_PROFILES,
  type ZoomProfileId,
} from '@/lib/charts/zoom-profiles';

export const ZOOM_PROFILE_STORAGE_KEY = 'davintrade:charts:zoom-profile';

/** Anything but a known profile id (nothing stored, a stale entry) is the default. */
export function parseZoomProfileId(raw: string | null): ZoomProfileId {
  return (
    ZOOM_PROFILES.find((profile) => profile.id === raw)?.id ??
    DEFAULT_ZOOM_PROFILE_ID
  );
}

interface UseZoomProfilePreferenceResult {
  /** `null` until the stored choice has been read. */
  profileId: ZoomProfileId | null;
  selectProfile: (id: ZoomProfileId) => void;
}

export function useZoomProfilePreference(): UseZoomProfilePreferenceResult {
  const [profileId, setProfileId] = useState<ZoomProfileId | null>(null);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(ZOOM_PROFILE_STORAGE_KEY);
    } catch {
      // Nothing remembered: the default.
    }
    setProfileId(parseZoomProfileId(stored));
  }, []);

  const selectProfile = useCallback((id: ZoomProfileId): void => {
    setProfileId(id);
    try {
      localStorage.setItem(ZOOM_PROFILE_STORAGE_KEY, id);
    } catch {
      // Not remembered next visit; the current view still applies.
    }
  }, []);

  return { profileId, selectProfile };
}
