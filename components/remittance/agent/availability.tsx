'use client';

/**
 * Online switch, opening hours and holidays (Remittance Agent M4c). Hours are written as
 * `09:00-12:00, 13:00-18:00`, one line per weekday, so no window the server holds is lost.
 */

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

import { callAgent } from './api';
import { agentError } from './errors';

export interface Availability {
  isOnline: boolean;
  acceptsOffHours: boolean;
  slaPaused: boolean;
  adminPaused: boolean;
  timezone: string;
  operatingHours: unknown;
  holidays: unknown;
  slaOperatingSeconds: number;
}

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
/** 5 January 2026 was a Monday: the weekday names come from the reader's language. */
const MONDAY = Date.UTC(2026, 0, 5);
const DAY_MS = 86_400_000;
const WINDOW = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]|24):[0-5]\d$/;

const hoursText = (value: unknown): string =>
  Array.isArray(value)
    ? value.map((window) => (window as string[]).join('-')).join(', ')
    : '';

/** `null`: a line that cannot be read. An empty line is a closed day. */
function windowsOf(text: string): string[][] | null {
  const parts = text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.some((part) => !WINDOW.test(part))) return null;
  return parts.map((part) => part.split('-'));
}

export function AgentAvailability({
  data,
  onSaved,
}: {
  data: Availability;
  onSaved: () => void;
}): React.ReactElement {
  const { t, language } = useLocale();
  const hours = (data.operatingHours ?? {}) as Record<string, unknown>;
  const [online, setOnline] = useState(data.isOnline);
  const [offHours, setOffHours] = useState(data.acceptsOffHours);
  const [days, setDays] = useState<string[]>(() =>
    DAYS.map((day) => hoursText(hours[day]))
  );
  const [holidays, setHolidays] = useState(() =>
    Array.isArray(data.holidays) ? data.holidays.join('\n') : ''
  );
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const dayName = new Intl.DateTimeFormat(language, {
    weekday: 'long',
    timeZone: 'UTC',
  });

  const save = async (): Promise<void> => {
    const operatingHours: Record<string, string[][]> = {};
    for (const [index, day] of DAYS.entries()) {
      const windows = windowsOf(days[index] ?? '');
      if (!windows) {
        setMessage(t('ra.bad_hours', 'Check the times and dates.'));
        return;
      }
      if (windows.length > 0) operatingHours[day] = windows;
    }
    const dates = holidays
      .split(/[\s,]+/)
      .map((date) => date.trim())
      .filter(Boolean);
    if (dates.some((date) => !/^\d{4}-\d{2}-\d{2}$/.test(date))) {
      setMessage(t('ra.bad_hours', 'Check the times and dates.'));
      return;
    }
    setBusy(true);
    const answer = await callAgent('/availability', {
      body: {
        isOnline: online,
        acceptsOffHours: offHours,
        operatingHours,
        holidays: dates,
      },
    });
    setBusy(false);
    setMessage(
      answer.ok ? t('ra.saved', 'Saved.') : agentError(t, answer.code)
    );
    if (answer.ok) onSaved();
  };

  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={online}
          onChange={(event) => setOnline(event.target.checked)}
        />
        {t('ra.online', 'Online (take new orders)')}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={offHours}
          onChange={(event) => setOffHours(event.target.checked)}
        />
        {t('ra.off_hours', 'Take orders outside these hours too')}
      </label>
      <p className="text-sm text-muted-foreground">
        {t('ra.tz', 'Time zone: {tz}').replace('{tz}', data.timezone)}.{' '}
        {t(
          'ra.days_hint',
          'Write times as 09:00-12:00, 13:00-18:00. Leave a day empty when closed.'
        )}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {DAYS.map((day, index) => (
          <label key={day} className="block text-sm">
            {dayName.format(new Date(MONDAY + index * DAY_MS))}
            <input
              dir="ltr"
              className="mt-1 block w-full rounded-md border bg-background p-2"
              value={days[index] ?? ''}
              onChange={(event) =>
                setDays(
                  days.map((value, i) =>
                    i === index ? event.target.value : value
                  )
                )
              }
            />
          </label>
        ))}
      </div>
      <label className="block text-sm">
        {t('ra.holidays', 'Holidays (one date per line, YYYY-MM-DD)')}
        <textarea
          dir="ltr"
          rows={3}
          className="mt-1 block w-full rounded-md border bg-background p-2"
          value={holidays}
          onChange={(event) => setHolidays(event.target.value)}
        />
      </label>
      <Button disabled={busy} onClick={() => void save()}>
        {t('ra.save', 'Save')}
      </Button>
      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}
    </div>
  );
}
