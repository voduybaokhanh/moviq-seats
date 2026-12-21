import Link from "next/link";

// Server-rendered: plain links, so paging works without JavaScript and is bookmarkable.
export function Pager({
  page,
  pageSize,
  total,
}: {
  page: number;
  pageSize: number;
  total: number;
}) {
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  if (lastPage === 1 && page === 1) return null;

  const href = (p: number) => (p === 1 ? "/" : `/?page=${p}`);

  return (
    <nav aria-label="Pagination" className="row">
      {page > 1 ? (
        <Link href={href(page - 1)}>Previous</Link>
      ) : (
        <span className="muted">Previous</span>
      )}
      <span className="muted">
        Page {page} of {lastPage}
      </span>
      {page < lastPage ? (
        <Link href={href(page + 1)}>Next</Link>
      ) : (
        <span className="muted">Next</span>
      )}
    </nav>
  );
}
