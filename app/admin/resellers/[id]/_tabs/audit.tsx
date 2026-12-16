'use client';

/** Audit Trail tab: the latest 100 audit rows of this reseller (no client address, no metadata dump). */

import React from 'react';

import { Card, CardContent } from '@/components/ui/card';

import { fmtDateTime } from '../../_lib/api';
import type { AuditDto } from '../../_lib/types';

export function AuditTab({ audit }: { audit: AuditDto[] }): React.ReactElement {
  return (
    <Card>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="border-b text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2">When</th>
              <th className="px-4 py-2">Action</th>
              <th className="px-4 py-2">Entity</th>
              <th className="px-4 py-2">By</th>
            </tr>
          </thead>
          <tbody>
            {audit.map((a) => (
              <tr key={a.id} className="border-b last:border-0">
                <td className="px-4 py-2">{fmtDateTime(a.createdAt)}</td>
                <td className="px-4 py-2 font-mono text-xs">{a.action}</td>
                <td className="px-4 py-2 text-xs">
                  {a.entityType} <span className="font-mono">{a.entityId}</span>
                </td>
                <td className="px-4 py-2 text-xs">{a.actorRole}</td>
              </tr>
            ))}
            {audit.length === 0 ? (
              <tr>
                <td
                  colSpan={4}
                  className="px-4 py-6 text-center text-muted-foreground"
                >
                  Nothing recorded yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
