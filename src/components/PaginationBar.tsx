interface PaginationBarProps {
  totalItems: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  itemLabel?: string;
}

export default function PaginationBar({
  totalItems,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  itemLabel = "papers",
}: PaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const current = Math.min(Math.max(1, page), totalPages);
  const start = totalItems === 0 ? 0 : (current - 1) * pageSize + 1;
  const end = Math.min(totalItems, current * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-600">
      <div className="tabular-nums">
        Showing <strong className="text-slate-900">{start}–{end}</strong> of <strong className="text-slate-900">{totalItems}</strong> {itemLabel}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-[11px] text-slate-500">
          Per page
          <select
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700"
            onChange={(event) => {
              onPageSizeChange(Number(event.target.value));
              onPageChange(1);
            }}
            value={pageSize}
          >
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </label>
        <div className="flex items-center gap-1">
          <button
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            disabled={current <= 1}
            onClick={() => onPageChange(current - 1)}
            title={current <= 1 ? "Already on the first page" : "Previous page"}
            type="button"
          >
            Prev
          </button>
          <span className="tabular-nums px-2 text-[11px] font-medium text-slate-500">
            {current} / {totalPages}
          </span>
          <button
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            disabled={current >= totalPages}
            onClick={() => onPageChange(current + 1)}
            title={current >= totalPages ? "Already on the last page" : "Next page"}
            type="button"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
