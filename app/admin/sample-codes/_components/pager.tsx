'use client';

/** Previous / next, shown only when there is more than one page. */

import React from 'react';

import { Button } from '@/components/ui/button';
import type { SamplePagination } from '@/lib/sample-code/types';

export function Pager({
  pagination,
  onPage,
}: {
  pagination: SamplePagination;
  onPage: (page: number) => void;
}): React.ReactElement | null {
  const { page, pages } = pagination;
  if (pages <= 1) return null;
  return (
    <div className="flex items-center gap-3 text-sm">
      <Button
        variant="outline"
        size="sm"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        Previous
      </Button>
      <span>
        Page {page} of {pages}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
      >
        Next
      </Button>
    </div>
  );
}
