import { useState, type ReactNode } from 'react';

const PAGE_SIZE = 60;

export function GraphListPage<T>({ items, children }: { items: readonly T[]; children: (page: readonly T[]) => ReactNode }) {
  const [pageIndex, setPageIndex] = useState(0);
  const lastPage = Math.max(0, Math.ceil(items.length / PAGE_SIZE) - 1);
  const page = Math.min(pageIndex, lastPage);
  const start = page * PAGE_SIZE;
  return <>
    {children(items.slice(start, start + PAGE_SIZE))}
    {lastPage > 0 && (
      <div className="flex items-center justify-between gap-2 px-1 py-2 text-[10px]">
        <button type="button" className="underline disabled:opacity-40" disabled={page === 0} onClick={() => setPageIndex(page - 1)}>Previous</button>
        <span>{start + 1}–{Math.min(start + PAGE_SIZE, items.length)} of {items.length}</span>
        <button type="button" className="underline disabled:opacity-40" disabled={page === lastPage} onClick={() => setPageIndex(page + 1)}>Next</button>
      </div>
    )}
  </>;
}
