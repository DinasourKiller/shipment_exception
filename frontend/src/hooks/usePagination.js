import { useState, useMemo, useEffect } from 'react';

export function usePagination(items = [], initialPageSize = 10) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);

  const totalItems = Array.isArray(items) ? items.length : 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const paginatedItems = useMemo(() => {
    if (!Array.isArray(items)) return [];
    const start = (page - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, page, pageSize]);

  const startEntry = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const endEntry = Math.min(page * pageSize, totalItems);

  const changePageSize = (nextSize) => {
    const parsed = Number(nextSize) || initialPageSize;
    setPageSize(parsed);
    setPage(1);
  };

  return {
    page,
    setPage,
    pageSize,
    setPageSize: changePageSize,
    totalItems,
    totalPages,
    paginatedItems,
    startEntry,
    endEntry,
  };
}

export default usePagination;
