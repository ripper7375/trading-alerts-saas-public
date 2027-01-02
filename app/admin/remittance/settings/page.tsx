'use client';

/**
 * Admin: remittance settings and countries (Milestone 4c). A value is checked by money-service with
 * the same parser that reads it, and the program cannot be switched on while one is missing. The
 * country form shows every field; a new country needs them all.
 *
 * @module app/admin/remittance/settings/page
 */

import React, { useCallback, useEffect, useState } from 'react';

import {
  ActionDialog,
  ErrorLine,
  Field,
  selectClass,
} from '@/app/admin/resellers/_lib/ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

import { adminApi, REMIT_API, remitStepUp } from '../_lib/api';

interface Setting {
  name: string;
  key: string;
  value: string | number | boolean | null;
  source: string;
}

interface Country {
  countryCode: string;
  enabled: boolean;
  currencyCode: string;
  fxRiskTier: string;
  fxBufferPct: string;
  allowedSettlementRails: string[];
  thailandRoutingMode: string | null;
  agentFeePctOverride: string | null;
  maxDeficitCapUsd: string;
  minTopupBatchUsd: string;
  paymentTtlMinutes: number;
  slaOperatingSeconds: number;
  urgentGraceSeconds: number;
  appealWindowBusDays: number;
  requiresUniqueCode: boolean;
  newPayeeAffinityDays: number;
  railRulesJson: unknown;
  queue: { minHealthyAgents: number } | null;
}

/** [body field, label, kind]. `number` is sent as a number, `amount` as plain decimal text. */
const COUNTRY_FIELDS = [
  ['currencyCode', 'Currency (ISO)', 'text'],
  ['fxRiskTier', 'FX risk tier (TIER_1..TIER_3)', 'text'],
  ['fxBufferPct', 'FX buffer %', 'amount'],
  [
    'allowedSettlementRails',
    'Settlement rails (USDT, WISE_BUSINESS, TH_BANK_DIRECT)',
    'list',
  ],
  ['thailandRoutingMode', 'Thailand routing (TH only)', 'text'],
  ['agentFeePctOverride', 'Agent fee % override (10..20)', 'amount'],
  ['maxDeficitCapUsd', 'Queue deficit cap (USD)', 'amount'],
  ['minTopupBatchUsd', 'Minimum top-up (USD)', 'amount'],
  ['paymentTtlMinutes', 'Payment time (minutes)', 'number'],
  ['slaOperatingSeconds', 'Confirmation time (open seconds)', 'number'],
  ['urgentGraceSeconds', 'Urgent grace (seconds)', 'number'],
  ['appealWindowBusDays', 'Appeal window (business days)', 'number'],
  ['newPayeeAffinityDays', 'New-payee days', 'number'],
  ['minHealthyAgents', 'Minimum healthy agents', 'number'],
  ['railRules', 'Rail rules (JSON, keys are rail codes)', 'json'],
] as const;

type Draft = Record<string, string> & { enabled: string; unique: string };

const emptyDraft = (): Draft => ({
  ...Object.fromEntries(COUNTRY_FIELDS.map(([name]) => [name, ''])),
  enabled: 'false',
  unique: 'false',
});

function draftOf(country: Country): Draft {
  const text = (value: unknown): string =>
    value === null || value === undefined ? '' : String(value);
  return {
    ...emptyDraft(),
    currencyCode: country.currencyCode,
    fxRiskTier: country.fxRiskTier,
    fxBufferPct: text(country.fxBufferPct),
    allowedSettlementRails: country.allowedSettlementRails.join(', '),
    thailandRoutingMode: text(country.thailandRoutingMode),
    agentFeePctOverride: text(country.agentFeePctOverride),
    maxDeficitCapUsd: text(country.maxDeficitCapUsd),
    minTopupBatchUsd: text(country.minTopupBatchUsd),
    paymentTtlMinutes: text(country.paymentTtlMinutes),
    slaOperatingSeconds: text(country.slaOperatingSeconds),
    urgentGraceSeconds: text(country.urgentGraceSeconds),
    appealWindowBusDays: text(country.appealWindowBusDays),
    newPayeeAffinityDays: text(country.newPayeeAffinityDays),
    minHealthyAgents: text(country.queue?.minHealthyAgents),
    railRules: JSON.stringify(country.railRulesJson ?? {}),
    enabled: String(country.enabled),
    unique: String(country.requiresUniqueCode),
  };
}

/** Only what differs from `before` is sent; a new country sends every filled field. */
function patchOf(
  draft: Draft,
  before: Draft
): Record<string, unknown> | string {
  const patch: Record<string, unknown> = {};
  for (const [name, label, kind] of COUNTRY_FIELDS) {
    const value = draft[name]?.trim() ?? '';
    if (value === (before[name] ?? '')) continue;
    if (value === '') {
      if (name === 'thailandRoutingMode' || name === 'agentFeePctOverride') {
        patch[name] = null;
      }
      continue;
    }
    if (kind === 'number') patch[name] = Number(value);
    else if (kind === 'list') {
      patch[name] = value.split(',').map((part) => part.trim());
    } else if (kind === 'json') {
      try {
        patch[name] = JSON.parse(value);
      } catch {
        return `${label}: not valid JSON`;
      }
    } else patch[name] = value;
  }
  if (draft.enabled !== before.enabled) {
    patch['enabled'] = draft.enabled === 'true';
  }
  if (draft.unique !== before.unique) {
    patch['requiresUniqueCode'] = draft.unique === 'true';
  }
  return patch;
}

export default function RemittanceSettingsPage(): React.ReactElement {
  const [settings, setSettings] = useState<Setting[]>([]);
  const [countries, setCountries] = useState<Country[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [setting, setSetting] = useState<Setting | null>(null);
  const [value, setValue] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [before, setBefore] = useState<Draft>(emptyDraft);

  const load = useCallback(async () => {
    const answer = await adminApi<{
      settings: Setting[];
      countries: Country[];
    }>(`${REMIT_API}/config`);
    if (answer.ok && answer.data) {
      setSettings(answer.data.settings);
      setCountries(answer.data.countries);
      setError(null);
    } else setError(answer.error);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openCountry = (country: Country | null): void => {
    const next = country ? draftOf(country) : emptyDraft();
    setBefore(country ? next : emptyDraft());
    setDraft(next);
    setCode(country?.countryCode ?? '');
    setEditing(country?.countryCode ?? 'NEW');
  };

  const saveSetting = async (stepUp: string): Promise<string | null> => {
    if (!setting) return null;
    const answer = await remitStepUp(
      stepUp,
      `${REMIT_API}/config`,
      { settings: { [setting.name]: value.trim() } },
      'PATCH'
    );
    if (!answer.ok) return answer.error;
    await load();
    return null;
  };

  const saveCountry = async (stepUp: string): Promise<string | null> => {
    const patch = patchOf(draft, before);
    if (typeof patch === 'string') return patch;
    if (Object.keys(patch).length === 0) return 'Nothing changed';
    const answer = await remitStepUp(
      stepUp,
      `${REMIT_API}/countries/${encodeURIComponent(code.trim().toUpperCase())}`,
      patch,
      'PATCH'
    );
    if (!answer.ok) return answer.error;
    await load();
    return null;
  };

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-semibold">Settings & countries</h2>
      <ErrorLine message={error} />
      <Card>
        <CardHeader>
          <CardTitle>Program settings</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <tbody>
              {settings.map((row) => (
                <tr key={row.name} className="border-b border-border">
                  <td className="p-2">{row.key}</td>
                  <td className="p-2 font-medium">
                    {row.value === null ? 'unset' : String(row.value)}
                  </td>
                  <td className="p-2 text-muted-foreground">{row.source}</td>
                  <td className="p-2 text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSetting(row);
                        setValue(row.value === null ? '' : String(row.value));
                      }}
                    >
                      Change
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Countries</CardTitle>
          <Button size="sm" onClick={() => openCountry(null)}>
            Add a country
          </Button>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="p-2">Country</th>
                <th className="p-2">Enabled</th>
                <th className="p-2">Currency</th>
                <th className="p-2">Payment minutes</th>
                <th className="p-2">Fee override</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {countries.map((country) => (
                <tr
                  key={country.countryCode}
                  className="border-b border-border"
                >
                  <td className="p-2">{country.countryCode}</td>
                  <td className="p-2">{country.enabled ? 'Yes' : 'No'}</td>
                  <td className="p-2">{country.currencyCode}</td>
                  <td className="p-2">{country.paymentTtlMinutes}</td>
                  <td className="p-2">{country.agentFeePctOverride ?? '-'}</td>
                  <td className="p-2 text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openCountry(country)}
                    >
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <ActionDialog
        open={setting !== null}
        title={setting?.key ?? ''}
        submitLabel="Save"
        stepUp
        submitDisabled={value.trim() === ''}
        onClose={() => setSetting(null)}
        onSubmit={saveSetting}
      >
        <Field label="New value" htmlFor="setting-value">
          {setting?.name === 'programEnabled' ? (
            <select
              id="setting-value"
              className={selectClass}
              value={value}
              onChange={(event) => setValue(event.target.value)}
            >
              <option value="false">false (off)</option>
              <option value="true">true (on)</option>
            </select>
          ) : (
            <Input
              id="setting-value"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          )}
        </Field>
      </ActionDialog>

      <ActionDialog
        open={editing !== null}
        title={editing === 'NEW' ? 'New country' : `Country ${editing}`}
        submitLabel="Save"
        stepUp
        submitDisabled={!/^[A-Za-z]{2}$/.test(code.trim())}
        onClose={() => setEditing(null)}
        onSubmit={saveCountry}
      >
        <div className="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
          <Field label="Country code" htmlFor="country-code">
            <Input
              id="country-code"
              value={code}
              disabled={editing !== 'NEW'}
              maxLength={2}
              onChange={(event) => setCode(event.target.value)}
            />
          </Field>
          {COUNTRY_FIELDS.map(([name, label]) => (
            <Field key={name} label={label} htmlFor={`country-${name}`}>
              <Input
                id={`country-${name}`}
                value={draft[name] ?? ''}
                onChange={(event) =>
                  setDraft({ ...draft, [name]: event.target.value })
                }
              />
            </Field>
          ))}
          {(
            [
              ['enabled', 'Enabled'],
              ['unique', 'Requires a unique amount code'],
            ] as const
          ).map(([name, label]) => (
            <label key={name} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft[name] === 'true'}
                onChange={(event) =>
                  setDraft({ ...draft, [name]: String(event.target.checked) })
                }
              />
              {label}
            </label>
          ))}
        </div>
      </ActionDialog>
    </div>
  );
}
