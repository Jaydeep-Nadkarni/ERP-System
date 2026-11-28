import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { download, errorMessage, get } from '../services/api';

/** Server-paged list with search/sort/filter state. */
export function usePagedList(key, url, { pageSize = 50, filters = {}, enabled = true } = {}) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('');
  const params = { page, pageSize, search: search || undefined, sort: sort || undefined, ...filters };
  const query = useQuery({ queryKey: [...key, params], queryFn: () => get(url, params), placeholderData: keepPreviousData, enabled });
  return {
    query,
    rows: query.data?.data || [],
    server: {
      page, pageSize, total: query.data?.meta?.total || 0, onPage: setPage,
      search, onSearch: (s) => { setSearch(s); setPage(1); }, sort, onSort: setSort,
    },
    exportFile: (format) => download(url, { ...params, page: undefined, pageSize: undefined, export: format }).catch((e) => toast.error(errorMessage(e))),
  };
}

/** Mutation that toasts and invalidates query prefixes on success. */
export function useMut(fn, { success, invalidate = [], onSuccess, onError } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data, vars) => {
      for (const k of invalidate) qc.invalidateQueries({ queryKey: k });
      if (success) toast.success(typeof success === 'function' ? success(data, vars) : success);
      onSuccess?.(data, vars);
    },
    onError: (err) => { toast.error(errorMessage(err)); onError?.(err); },
  });
}

export const exportUrl = (url, params, format = 'xlsx') => download(url, { ...params, export: format }).catch((e) => toast.error(errorMessage(e)));
