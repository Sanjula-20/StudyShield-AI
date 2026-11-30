export default function SessionPagination({ page, total, pageSize, onPageChange }) {
  if (total <= pageSize) return null;
  const lastPage = Math.ceil(total / pageSize);

  return (
    <nav aria-label="Session pages" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '12px' }}>
      <button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
        Previous
      </button>
      <span role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total} · Page {page} of {lastPage}
      </span>
      <button type="button" className="btn btn-secondary" disabled={page >= lastPage} onClick={() => onPageChange(page + 1)}>
        Next
      </button>
    </nav>
  );
}
