'use client';

/**
 * Codes & Batches tab: issue a batch of 5..10 unpaid codes, browse the stock, export the unpaid
 * stock as CSV, revoke a code. Codes are shown in full here (admin only) because the admin hands
 * them to the reseller; they are never put in a URL or an audit row.
 */

import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

import { adminApi, fmtDate, fmtDateTime } from '../../_lib/api';
import type { CodeDto, ContractDto } from '../../_lib/types';
import { ActionDialog, Field, StatusBadge, selectClass } from '../../_lib/ui';

interface CodesResponse {
  codes: CodeDto[];
  pagination: { page: number; pages: number; total: number };
}

interface Props {
  resellerId: string;
  contracts: ContractDto[];
  reload: () => Promise<void>;
}

export function CodesTab({
  resellerId,
  contracts,
  reload,
}: Props): React.ReactElement {
  const base = `/api/admin/resellers/${resellerId}`;
  const active = contracts.filter((c) => c.status === 'ACTIVE');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [list, setList] = useState<CodesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [issue, setIssue] = useState(false);
  const [contractId, setContractId] = useState(active[0]?.id ?? '');
  const [count, setCount] = useState(5);
  const [revoking, setRevoking] = useState<CodeDto | null>(null);
  const [reason, setReason] = useState('');
  const [basis, setBasis] = useState('UNPAID_STOCK');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [marking, setMarking] = useState(false);
  const [soldAt, setSoldAt] = useState('');
  const [releasing, setReleasing] = useState<CodeDto | null>(null);
  const [releaseReason, setReleaseReason] = useState('');

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page) });
    if (status) params.set('status', status);
    const r = await adminApi<CodesResponse>(`${base}/codes?${params}`);
    if (r.ok && r.data) {
      setList(r.data);
      setError(null);
    } else setError(r.error);
  }, [base, page, status]);

  useEffect(() => {
    void load();
  }, [load]);

  // Only unpaid codes whose sale was not reported yet can be marked sold.
  const reportable = (list?.codes ?? []).filter(
    (c) => c.status === 'PENDING_PAYMENT' && !c.soldReportedAt
  );
  const pickedIds = reportable.filter((c) => picked.has(c.id)).map((c) => c.id);
  const toggle = (id: string): void =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={active.length === 0}
          onClick={() => {
            setContractId(active[0]?.id ?? '');
            setIssue(true);
          }}
        >
          Issue batch
        </Button>
        <a
          className="rounded-md border px-3 py-1.5 text-sm"
          href={`${base}/codes?format=csv`}
          download
        >
          Export unpaid codes (CSV)
        </a>
        <select
          aria-label="Filter codes by status"
          className={`${selectClass} max-w-[12rem]`}
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value);
          }}
        >
          <option value="">All statuses</option>
          {['PENDING_PAYMENT', 'ACTIVE', 'REDEEMED', 'REVOKED', 'EXPIRED'].map(
            (s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, ' ')}
              </option>
            )
          )}
        </select>
        <Button
          variant="outline"
          disabled={pickedIds.length === 0}
          onClick={() => {
            setSoldAt('');
            setMarking(true);
          }}
        >
          Mark sold{pickedIds.length > 0 ? ` (${pickedIds.length})` : ''}
        </Button>
        {active.length === 0 ? (
          <span className="text-sm text-muted-foreground">
            An active contract is needed to issue codes.
          </span>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Codes {list ? `(${list.pagination.total})` : ''}
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2" />
                <th className="px-4 py-2">Label</th>
                <th className="px-4 py-2">Code</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Sale reported</th>
                <th className="px-4 py-2">Unpaid until</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {(list?.codes ?? []).map((c) => (
                <tr key={c.id} className="border-b last:border-0">
                  <td className="px-4 py-2">
                    {c.status === 'PENDING_PAYMENT' && !c.soldReportedAt ? (
                      <input
                        type="checkbox"
                        aria-label={`Select ${c.sequenceLabel}`}
                        checked={picked.has(c.id)}
                        onChange={() => toggle(c.id)}
                      />
                    ) : null}
                  </td>
                  <td className="px-4 py-2 font-mono">{c.sequenceLabel}</td>
                  <td className="px-4 py-2 font-mono">{c.code}</td>
                  <td className="px-4 py-2">
                    <StatusBadge status={c.status} />
                    {c.claimedAt &&
                    (c.status === 'PENDING_PAYMENT' ||
                      c.status === 'ACTIVE') ? (
                      <span className="mt-1 block text-xs font-medium text-amber-600">
                        Buyer waiting since {fmtDateTime(c.claimedAt)}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-2" data-testid="admin-code-sold">
                    {fmtDateTime(c.soldReportedAt)}
                  </td>
                  <td className="px-4 py-2">
                    {c.status === 'PENDING_PAYMENT'
                      ? fmtDate(c.pendingExpiresAt)
                      : c.redeemedAt
                        ? `redeemed ${fmtDate(c.redeemedAt)}`
                        : '-'}
                  </td>
                  <td className="px-4 py-2 text-right">
                    {c.claimedAt &&
                    (c.status === 'PENDING_PAYMENT' ||
                      c.status === 'ACTIVE') ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="mr-2"
                        onClick={() => {
                          setReleaseReason('');
                          setReleasing(c);
                        }}
                      >
                        Release claim
                      </Button>
                    ) : null}
                    {c.status === 'PENDING_PAYMENT' || c.status === 'ACTIVE' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setReason('');
                          setBasis(
                            c.status === 'ACTIVE'
                              ? 'VERIFIED_DEFECT'
                              : 'UNPAID_STOCK'
                          );
                          setRevoking(c);
                        }}
                      >
                        Revoke
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
              {list && list.codes.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-6 text-center text-muted-foreground"
                  >
                    No codes.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {list && list.pagination.pages > 1 ? (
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
            Page {list.pagination.page} of {list.pagination.pages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= list.pagination.pages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}

      <ActionDialog
        open={issue}
        title="Issue a batch of codes"
        description="Codes start unpaid and cannot be redeemed until the wholesale payment is confirmed."
        submitLabel="Issue"
        submitDisabled={!contractId || count < 5 || count > 10}
        onClose={() => setIssue(false)}
        onSubmit={async () => {
          const r = await adminApi(`${base}/batches`, {
            json: { contractId, count },
          });
          if (!r.ok) return r.error;
          await load();
          await reload();
          return null;
        }}
      >
        <Field label="Contract" htmlFor="b-contract">
          <select
            id="b-contract"
            className={selectClass}
            value={contractId}
            onChange={(e) => setContractId(e.target.value)}
          >
            {active.map((c) => (
              <option key={c.id} value={c.id}>
                {c.contractNumber} (max unpaid {c.maxUnpaidCodes})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Number of codes (5 to 10)" htmlFor="b-count">
          <Input
            id="b-count"
            type="number"
            min={5}
            max={10}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          />
        </Field>
      </ActionDialog>

      <ActionDialog
        open={marking}
        title={`Mark ${pickedIds.length} code(s) as sold`}
        description="Records that the reseller sold these codes and collected the money. It starts the remittance SLA clock for each of them."
        submitLabel="Mark sold"
        submitDisabled={pickedIds.length === 0}
        onClose={() => setMarking(false)}
        onSubmit={async () => {
          const when = soldAt ? new Date(soldAt) : null;
          if (when && Number.isNaN(when.getTime())) return 'Invalid date';
          const r = await adminApi(`${base}/codes/report-sold`, {
            json: when
              ? { codeIds: pickedIds, soldAt: when.toISOString() }
              : { codeIds: pickedIds },
          });
          if (!r.ok) return r.error;
          setPicked(new Set());
          await load();
          await reload();
          return null;
        }}
      >
        <Field
          label="Date and time the money was collected (optional, defaults to now)"
          htmlFor="s-sold-at"
        >
          <Input
            id="s-sold-at"
            type="datetime-local"
            value={soldAt}
            onChange={(e) => setSoldAt(e.target.value)}
          />
        </Field>
      </ActionDialog>

      <ActionDialog
        open={revoking !== null}
        title={`Revoke ${revoking?.sequenceLabel ?? 'code'}`}
        description={
          revoking?.status === 'ACTIVE'
            ? 'This code is paid. Only a verified defect or fraud justifies revoking it.'
            : 'The code is unpaid stock.'
        }
        submitLabel="Revoke"
        destructive
        submitDisabled={reason.trim().length < 10}
        onClose={() => setRevoking(null)}
        onSubmit={async () => {
          if (!revoking) return null;
          const r = await adminApi(
            `/api/admin/resellers/codes/${revoking.id}/revoke`,
            { json: { reason: reason.trim(), basis } }
          );
          if (!r.ok) return r.error;
          await load();
          await reload();
          return null;
        }}
      >
        {revoking?.status === 'ACTIVE' ? (
          <Field label="Basis" htmlFor="r-basis">
            <select
              id="r-basis"
              className={selectClass}
              value={basis}
              onChange={(e) => setBasis(e.target.value)}
            >
              <option value="VERIFIED_DEFECT">Verified defect</option>
              <option value="VERIFIED_FRAUD">Verified fraud</option>
            </select>
          </Field>
        ) : null}
        <Field label="Reason (at least 10 characters)" htmlFor="r-reason">
          <Textarea
            id="r-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </ActionDialog>

      <ActionDialog
        open={releasing !== null}
        title={`Release the claim on ${releasing?.sequenceLabel ?? 'code'}`}
        description="Removes the buyer's registration. The code keeps its status and can be registered again."
        submitLabel="Release"
        submitDisabled={releaseReason.trim().length < 3}
        onClose={() => setReleasing(null)}
        onSubmit={async () => {
          if (!releasing) return null;
          const r = await adminApi(
            `/api/admin/resellers/codes/${releasing.id}/release-claim`,
            { json: { reason: releaseReason.trim() } }
          );
          if (!r.ok) return r.error;
          await load();
          await reload();
          return null;
        }}
      >
        <Field label="Reason" htmlFor="rel-reason">
          <Textarea
            id="rel-reason"
            value={releaseReason}
            onChange={(e) => setReleaseReason(e.target.value)}
          />
        </Field>
      </ActionDialog>
    </div>
  );
}
