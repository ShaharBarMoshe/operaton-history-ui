/** URL state of the instance table (pure): sort, order, page, page size. */
import type { InstanceSortField, SortOrder } from '../metrics/MetricsSource';

export const SORT_FIELDS: readonly InstanceSortField[] = [
  'startTime',
  'endTime',
  'duration',
  'businessKey',
  'instanceId',
];
export const PAGE_SIZES = [25, 50, 100] as const;

export interface TableState {
  sortBy: InstanceSortField;
  sortOrder: SortOrder;
  /** 1-based. */
  page: number;
  pageSize: number;
}

export const DEFAULT_TABLE_STATE: TableState = {
  sortBy: 'startTime',
  sortOrder: 'desc',
  page: 1,
  pageSize: 25,
};

export function parseTableState(params: URLSearchParams): TableState {
  const sort = params.get('sort');
  const order = params.get('order');
  const page = Number(params.get('page'));
  const size = Number(params.get('size'));
  return {
    sortBy: SORT_FIELDS.includes(sort as InstanceSortField)
      ? (sort as InstanceSortField)
      : DEFAULT_TABLE_STATE.sortBy,
    sortOrder: order === 'asc' || order === 'desc' ? order : DEFAULT_TABLE_STATE.sortOrder,
    page: Number.isInteger(page) && page >= 1 && page <= 100_000 ? page : 1,
    pageSize: (PAGE_SIZES as readonly number[]).includes(size) ? size : DEFAULT_TABLE_STATE.pageSize,
  };
}

export function serializeTableState(state: TableState, base: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams(base);
  const set = (k: string, v: string, dflt: string) => (v === dflt ? params.delete(k) : params.set(k, v));
  set('sort', state.sortBy, DEFAULT_TABLE_STATE.sortBy);
  set('order', state.sortOrder, DEFAULT_TABLE_STATE.sortOrder);
  set('page', String(state.page), '1');
  set('size', String(state.pageSize), String(DEFAULT_TABLE_STATE.pageSize));
  return params;
}

/** firstResult / maxResults for the engine. */
export function pageWindow(state: TableState): { firstResult: number; maxResults: number } {
  return { firstResult: (state.page - 1) * state.pageSize, maxResults: state.pageSize };
}

/** Clicking a header: same column flips the order, a new column starts descending for times, ascending for text. */
export function nextSort(state: TableState, field: InstanceSortField): TableState {
  if (state.sortBy === field) {
    return { ...state, sortOrder: state.sortOrder === 'asc' ? 'desc' : 'asc', page: 1 };
  }
  const textual = field === 'businessKey' || field === 'instanceId';
  return { ...state, sortBy: field, sortOrder: textual ? 'asc' : 'desc', page: 1 };
}
