/**
 * The chart timeframe profile the browser remembers.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';

import {
  ZOOM_PROFILE_STORAGE_KEY,
  parseZoomProfileId,
  useZoomProfilePreference,
} from '@/hooks/use-zoom-profile-preference';

afterEach(() => {
  jest.restoreAllMocks();
  localStorage.clear();
});

describe('parseZoomProfileId', () => {
  it.each(['M15_M5', 'H1_M15', 'H4_H1'])('keeps %s', (id) => {
    expect(parseZoomProfileId(id)).toBe(id);
  });

  it.each([null, '', 'h4_h1', 'D1_H4', '{"id":"H4_H1"}'])(
    'reads %j as the default',
    (raw) => {
      expect(parseZoomProfileId(raw)).toBe('M15_M5');
    }
  );
});

describe('useZoomProfilePreference', () => {
  it('starts on M15 - M5 when nothing is remembered, and stores nothing', () => {
    const { result } = renderHook(() => useZoomProfilePreference());

    expect(result.current.profileId).toBe('M15_M5');
    expect(localStorage.getItem(ZOOM_PROFILE_STORAGE_KEY)).toBeNull();
  });

  it('remembers every choice, M15 - M5 included', () => {
    const { result } = renderHook(() => useZoomProfilePreference());

    act(() => result.current.selectProfile('H1_M15'));
    expect(localStorage.getItem(ZOOM_PROFILE_STORAGE_KEY)).toBe('H1_M15');

    act(() => result.current.selectProfile('M15_M5'));
    expect(localStorage.getItem(ZOOM_PROFILE_STORAGE_KEY)).toBe('M15_M5');
  });

  it('opens on the remembered profile', () => {
    localStorage.setItem(ZOOM_PROFILE_STORAGE_KEY, 'H4_H1');

    const { result } = renderHook(() => useZoomProfilePreference());

    expect(result.current.profileId).toBe('H4_H1');
  });

  it('still works when the browser refuses storage', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { result } = renderHook(() => useZoomProfilePreference());
    expect(result.current.profileId).toBe('M15_M5');

    act(() => result.current.selectProfile('H4_H1'));

    expect(result.current.profileId).toBe('H4_H1');
  });
});
