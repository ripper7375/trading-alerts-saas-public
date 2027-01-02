'use client';

/**
 * Admin: remittance agents (Milestone 4c). A new agent starts as an applicant; credit review and
 * activation are on the agent's page.
 *
 * @module app/admin/remittance/agents/page
 */

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import {
  ActionDialog,
  ErrorLine,
  Field,
  StatusBadge,
} from '@/app/admin/resellers/_lib/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { adminApi, REMIT_API, remitStepUp } from '../_lib/api';

interface Agent {
  id: string;
  agentHandle: string;
  countryCode: string;
  legalName: string;
  status: string;
  creditTier: string;
  isOnline: boolean;
  slaPaused: boolean;
  adminPaused: boolean;
  wallet: {
    lockedDepositUsdt: string;
    availableFloatUsdt: string;
    pendingReservedUsdt: string;
  } | null;
}

const FIELDS = [
  ['userEmail', 'Account e-mail'],
  ['countryCode', 'Country code'],
  ['agentHandle', 'Handle (a-z, 0-9, - _)'],
  ['legalName', 'Legal name'],
  ['timezone', 'Time zone (e.g. Asia/Manila)'],
  ['maxConcurrentTickets', 'Most open tickets'],
  ['hardCapPendingUsdt', 'Most reserved USDT'],
  ['replenishThresholdUsdt', 'Top-up warning below (USDT)'],
  ['clawbackHoldDays', 'Clawback hold, in days'],
  ['agreementTemplateVersion', 'Agreement version'],
  ['agreementLang', 'Agreement language'],
] as const;

const NUMBERS = new Set(['maxConcurrentTickets', 'clawbackHoldDays']);

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri'] as const;

export default function RemittanceAgentsPage(): React.ReactElement {
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [open, setOpen] = useState('09:00');
  const [close, setClose] = useState('18:00');

  const load = useCallback(async () => {
    const answer = await adminApi<Agent[]>(`${REMIT_API}/agents`);
    if (answer.ok) setAgents(answer.data ?? []);
    else setError(answer.error);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (code: string): Promise<string | null> => {
    const body: Record<string, unknown> = {};
    for (const [name] of FIELDS) {
      const value = (form[name] ?? '').trim();
      if (value === '') return 'Fill in every field';
      body[name] = NUMBERS.has(name) ? Number(value) : value;
    }
    // A week of one window a day; the agent changes it on their own desk.
    body['operatingHours'] = Object.fromEntries(
      WEEKDAYS.map((day) => [day, [[open, close]]])
    );
    const answer = await remitStepUp(code, `${REMIT_API}/agents`, body);
    if (!answer.ok) return answer.error;
    setForm({});
    await load();
    return null;
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">Agents</h2>
        <Button size="sm" onClick={() => setAdding(true)}>
          New agent
        </Button>
      </div>
      <ErrorLine message={error} />
      {agents === null && !error ? <p>Loading...</p> : null}
      {agents?.length === 0 ? (
        <p className="text-sm text-muted-foreground">No agents yet.</p>
      ) : null}
      {agents && agents.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="p-2">Agent</th>
                <th className="p-2">Country</th>
                <th className="p-2">Status</th>
                <th className="p-2">Tier</th>
                <th className="p-2">Deposit</th>
                <th className="p-2">Float</th>
                <th className="p-2">Reserved</th>
              </tr>
            </thead>
            <tbody>
              {agents.map((agent) => (
                <tr key={agent.id} className="border-b border-border">
                  <td className="p-2">
                    <Link
                      className="font-medium underline"
                      href={`/admin/remittance/agents/${agent.id}`}
                    >
                      {agent.agentHandle}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {agent.legalName}
                    </div>
                  </td>
                  <td className="p-2">{agent.countryCode}</td>
                  <td className="p-2">
                    <StatusBadge status={agent.status} />
                    {agent.slaPaused || agent.adminPaused ? ' paused' : ''}
                    {agent.isOnline ? ' online' : ''}
                  </td>
                  <td className="p-2">{agent.creditTier}</td>
                  <td className="p-2">
                    {agent.wallet?.lockedDepositUsdt ?? '-'}
                  </td>
                  <td className="p-2">
                    {agent.wallet?.availableFloatUsdt ?? '-'}
                  </td>
                  <td className="p-2">
                    {agent.wallet?.pendingReservedUsdt ?? '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <ActionDialog
        open={adding}
        title="New agent"
        description="The account must exist and be active. Weekdays get the hours below."
        submitLabel="Create"
        stepUp
        onClose={() => setAdding(false)}
        onSubmit={create}
      >
        <div className="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
          {FIELDS.map(([name, label]) => (
            <Field key={name} label={label} htmlFor={`agent-${name}`}>
              <Input
                id={`agent-${name}`}
                value={form[name] ?? ''}
                onChange={(event) =>
                  setForm({ ...form, [name]: event.target.value })
                }
              />
            </Field>
          ))}
          <Field label="Weekdays open from" htmlFor="agent-open">
            <Input
              id="agent-open"
              type="time"
              value={open}
              onChange={(event) => setOpen(event.target.value)}
            />
          </Field>
          <Field label="Weekdays open until" htmlFor="agent-close">
            <Input
              id="agent-close"
              type="time"
              value={close}
              onChange={(event) => setClose(event.target.value)}
            />
          </Field>
        </div>
      </ActionDialog>
    </div>
  );
}
