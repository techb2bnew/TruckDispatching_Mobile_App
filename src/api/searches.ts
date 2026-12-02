import { request } from './client';

export interface SavedSearch { id: string; name: string; params: Record<string, unknown> }

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
const str = (...v: unknown[]) => v.find((x): x is string => typeof x === 'string' && x.length > 0);

export const getSavedSearches = () => request<Record<string, unknown>>('GET', '/api/loads/searches');

/** Save the current search text. The server stores whatever filters we send. */
export const createSavedSearch = (name: string, filters: Record<string, unknown>) =>
  request<Record<string, unknown>>('POST', '/api/loads/searches', { body: { name, ...filters } });

export function parseSearches(raw: unknown): SavedSearch[] {
  const list = Array.isArray(raw) ? raw : Array.isArray(obj(raw)?.items) ? (obj(raw)?.items as unknown[]) : Array.isArray(obj(raw)?.searches) ? (obj(raw)?.searches as unknown[]) : [];
  return list
    .map((x, i): SavedSearch | null => {
      const o = obj(x);
      if (!o) return null;
      const params = obj(o.filters) ?? obj(o.params) ?? obj(o.query) ?? o;
      return { id: str(o.id) ?? `s${i}`, name: str(o.name, o.label, o.text, params.text) ?? 'Saved search', params };
    })
    .filter((x): x is SavedSearch => !!x);
}
