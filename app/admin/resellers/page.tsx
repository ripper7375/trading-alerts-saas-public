'use client';

/**
 * Admin: Resellers (Reseller Milestone 3).
 *
 * KPI strip, a searchable table of resellers, and the onboarding dialog. Payout and tax details
 * are encrypted when saved and never shown here in full. Everything goes through
 * `/api/admin/resellers` (admin-only, `no-store`).
 *
 * @module app/admin/resellers/page
 */

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

import { adminApi, fmtDate, usd } from './_lib/api';
import {
  ActionDialog,
  ErrorLine,
  Field,
  StatusBadge,
  selectClass,
} from './_lib/ui';

interface ResellerRow {
  id: string;
  partnerHandle: string;
  fullLegalName: string;
  country: string;
  status: string;
  primaryPlatform: string;
  contactEmail: string;
  codeCounts: Record<string, number>;
  contracts: Array<{
    id: string;
    contractNumber: string;
    status: string;
    endDate: string;
  }>;
}

interface ListResponse {
  resellers: ResellerRow[];
  pagination: { page: number; pageSize: number; total: number; pages: number };
  kpis: {
    activeResellers: number;
    lockedCodes: number;
    activeCodes: number;
    redeemedCodes: number;
    wholesaleCashMtdUsd: string;
    contractsExpiring7d: number;
    pendingSettlements: number;
  };
}

const EMPTY_FORM = {
  userEmail: '',
  partnerHandle: '',
  fullLegalName: '',
  entityName: '',
  country: '',
  primaryChannelUrl: 'https://',
  primaryPlatform: 'TIKTOK',
  contactEmail: '',
  messagingChannel: 'LINE',
  messagingHandle: '',
  payoutMethod: 'SKRILL',
  payoutAccount: '',
  taxId: '',
  notes: '',
};

export default function AdminResellersPage(): React.ReactElement {
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [onboarding, setOnboarding] = useState(false);
  /** Reviews held or reported, waiting for a decision. */
  const [openReviews, setOpenReviews] = useState(0);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const result = await adminApi<{ open: number }>(
        '/api/admin/resellers/reviews'
      );
      if (alive && result.ok && result.data) {
        setOpenReviews(result.data.open ?? 0);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  const [form, setForm] = useState(EMPTY_FORM);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page) });
    if (query.trim()) params.set('q', query.trim());
    if (status) params.set('status', status);
    const result = await adminApi<ListResponse>(
      `/api/admin/resellers?${params}`
    );
    if (result.ok && result.data) {
      setData(result.data);
      setError(null);
    } else {
      setError(result.error);
    }
  }, [page, query, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const set = (key: keyof typeof EMPTY_FORM, value: string): void =>
    setForm((f) => ({ ...f, [key]: value }));

  const onboard = async (): Promise<string | null> => {
    const body: Record<string, string> = {};
    for (const [key, value] of Object.entries(form)) {
      if (value.trim() !== '') body[key] = value.trim();
    }
    const result = await adminApi('/api/admin/resellers', { json: body });
    if (!result.ok) return result.error;
    setForm(EMPTY_FORM);
    await load();
    return null;
  };

  const kpis = data?.kpis;

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Resellers</h1>
          <p className="text-sm text-muted-foreground">
            Authorized creators who sell single-use PRO activation codes. Codes
            stay inactive until DavinTrade has been paid.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link href="/admin/resellers/reports">Program reports</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/resellers/crypto-ledger">Crypto ledger</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/resellers/applications">Applications</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/resellers/code-reports">Code reports</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/resellers/problem-cases">Appeals</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/resellers/obligations">Obligations</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/resellers/reviews">
              {openReviews > 0 ? `Reviews (${openReviews})` : 'Reviews'}
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/resellers/bonus-queue">View Bonus queue</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/resellers/bonus-payouts">Bonus payouts</Link>
          </Button>
          <Button onClick={() => setOnboarding(true)}>Onboard reseller</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
        {[
          ['Active resellers', kpis?.activeResellers],
          ['Locked codes', kpis?.lockedCodes],
          ['Active codes', kpis?.activeCodes],
          ['Redeemed codes', kpis?.redeemedCodes],
          [
            'Wholesale cash (MTD)',
            kpis ? usd(kpis.wholesaleCashMtdUsd) : undefined,
          ],
          ['Pending settlements', kpis?.pendingSettlements],
          ['Contracts ending <= 7d', kpis?.contractsExpiring7d],
        ].map(([label, value]) => (
          <Card key={String(label)}>
            <CardHeader className="pb-1">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                {label}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xl font-semibold">
              {value ?? '-'}
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap gap-3">
        <Input
          className="max-w-xs"
          placeholder="Search handle, name or e-mail"
          value={query}
          onChange={(e) => {
            setPage(1);
            setQuery(e.target.value);
          }}
          aria-label="Search resellers"
        />
        <select
          className={`${selectClass} max-w-[12rem]`}
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value);
          }}
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          <option value="PENDING_ONBOARDING">Pending onboarding</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="TERMINATED">Terminated</option>
        </select>
      </div>

      <ErrorLine message={error} />

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2">Handle</th>
                <th className="px-4 py-2">Name</th>
                <th className="px-4 py-2">Country</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Contract</th>
                <th className="px-4 py-2">Locked / Active / Redeemed</th>
              </tr>
            </thead>
            <tbody>
              {(data?.resellers ?? []).map((r) => {
                const contract = r.contracts[0];
                return (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="px-4 py-2 font-mono">
                      <Link
                        href={`/admin/resellers/${r.id}`}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        {r.partnerHandle}
                      </Link>
                    </td>
                    <td className="px-4 py-2">{r.fullLegalName}</td>
                    <td className="px-4 py-2">{r.country}</td>
                    <td className="px-4 py-2">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="px-4 py-2">
                      {contract
                        ? `${contract.contractNumber} · until ${fmtDate(contract.endDate)}`
                        : '-'}
                    </td>
                    <td className="px-4 py-2">
                      {r.codeCounts['PENDING_PAYMENT'] ?? 0} /{' '}
                      {r.codeCounts['ACTIVE'] ?? 0} /{' '}
                      {r.codeCounts['REDEEMED'] ?? 0}
                    </td>
                  </tr>
                );
              })}
              {data && data.resellers.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-6 text-center text-muted-foreground"
                  >
                    No resellers yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {data && data.pagination.pages > 1 ? (
        <div className="flex items-center gap-3 text-sm">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous
          </Button>
          <span>
            Page {data.pagination.page} of {data.pagination.pages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= data.pagination.pages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}

      <ActionDialog
        open={onboarding}
        title="Onboard a reseller"
        description="The creator needs an existing DavinTrade account. Payout and tax details are encrypted and shown only masked."
        submitLabel="Onboard"
        onClose={() => setOnboarding(false)}
        onSubmit={onboard}
        submitDisabled={
          !form.userEmail ||
          !form.partnerHandle ||
          !form.fullLegalName ||
          !form.payoutAccount
        }
      >
        <div className="grid max-h-[60vh] grid-cols-1 gap-3 overflow-y-auto pr-1 md:grid-cols-2">
          <Field label="Account e-mail" htmlFor="rs-user">
            <Input
              id="rs-user"
              value={form.userEmail}
              onChange={(e) => set('userEmail', e.target.value)}
            />
          </Field>
          <Field
            label="Partner handle"
            htmlFor="rs-handle"
            hint="2 to 12 letters or digits; DAVIN, ADMIN, TEST are reserved."
          >
            <Input
              id="rs-handle"
              value={form.partnerHandle}
              onChange={(e) =>
                set('partnerHandle', e.target.value.toUpperCase())
              }
            />
          </Field>
          <Field label="Full legal name" htmlFor="rs-name">
            <Input
              id="rs-name"
              value={form.fullLegalName}
              onChange={(e) => set('fullLegalName', e.target.value)}
            />
          </Field>
          <Field label="Entity name (optional)" htmlFor="rs-entity">
            <Input
              id="rs-entity"
              value={form.entityName}
              onChange={(e) => set('entityName', e.target.value)}
            />
          </Field>
          <Field label="Country (ISO-2)" htmlFor="rs-country">
            <Input
              id="rs-country"
              maxLength={2}
              value={form.country}
              onChange={(e) => set('country', e.target.value.toUpperCase())}
            />
          </Field>
          <Field label="Contact e-mail" htmlFor="rs-contact">
            <Input
              id="rs-contact"
              value={form.contactEmail}
              onChange={(e) => set('contactEmail', e.target.value)}
            />
          </Field>
          <Field label="Channel URL (https only)" htmlFor="rs-url">
            <Input
              id="rs-url"
              value={form.primaryChannelUrl}
              onChange={(e) => set('primaryChannelUrl', e.target.value)}
            />
          </Field>
          <Field label="Platform" htmlFor="rs-platform">
            <select
              id="rs-platform"
              className={selectClass}
              value={form.primaryPlatform}
              onChange={(e) => set('primaryPlatform', e.target.value)}
            >
              <option value="TIKTOK">TikTok</option>
              <option value="INSTAGRAM_REELS">Instagram Reels</option>
              <option value="FACEBOOK_REELS">Facebook Reels</option>
              <option value="YOUTUBE_SHORTS">YouTube Shorts</option>
              <option value="X">X</option>
            </select>
          </Field>
          <Field label="Messaging app" htmlFor="rs-msg">
            <select
              id="rs-msg"
              className={selectClass}
              value={form.messagingChannel}
              onChange={(e) => set('messagingChannel', e.target.value)}
            >
              {['LINE', 'TELEGRAM', 'WHATSAPP', 'ZALO', 'MESSENGER'].map(
                (c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                )
              )}
            </select>
          </Field>
          <Field label="Messaging handle" htmlFor="rs-msg-handle">
            <Input
              id="rs-msg-handle"
              value={form.messagingHandle}
              onChange={(e) => set('messagingHandle', e.target.value)}
            />
          </Field>
          <Field label="Payout method" htmlFor="rs-payout">
            <select
              id="rs-payout"
              className={selectClass}
              value={form.payoutMethod}
              onChange={(e) => set('payoutMethod', e.target.value)}
            >
              <option value="SKRILL">Skrill</option>
              <option value="WISE">Wise</option>
              <option value="USDT_TRC20">USDT (TRC-20)</option>
            </select>
          </Field>
          <Field
            label="Payout account (Skrill / Wise e-mail, or TRC-20 wallet)"
            htmlFor="rs-account"
            hint="Stored encrypted. Shown masked; revealing it needs a fresh authenticator code."
          >
            <Input
              id="rs-account"
              value={form.payoutAccount}
              onChange={(e) => set('payoutAccount', e.target.value)}
            />
          </Field>
          <Field label="Tax ID (optional)" htmlFor="rs-tax">
            <Input
              id="rs-tax"
              value={form.taxId}
              onChange={(e) => set('taxId', e.target.value)}
            />
          </Field>
        </div>
      </ActionDialog>
    </div>
  );
}
