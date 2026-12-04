import { ApiError } from './client';

/** Student-friendly text for the errors every screen can hit (spec section J). */
export function friendlyError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 429) return e.retryAfterSec ? `You are sending too fast. Please wait ${e.retryAfterSec} seconds before trying again.` : 'You are sending too fast. Please wait a moment before trying again.';
    if (e.status === 503) return 'The AI service is busy right now. Please try again in a little while.';
    if (e.code === 'NETWORK' || e.code === 'TIMEOUT') return `${e.message}`;
    return e.message;
  }
  return (e as Error)?.message ?? 'Something went wrong';
}

/** 409 from "confirm": the labels of the mandatory points still missing. */
export function missingLabels(e: unknown): string[] {
  if (!(e instanceof ApiError)) return [];
  const find = (v: unknown, depth = 0): string[] => {
    if (!v || typeof v !== 'object' || depth > 3) return [];
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.missingLabels)) return o.missingLabels.filter((x): x is string => typeof x === 'string');
    return Object.values(o).flatMap((x) => find(x, depth + 1));
  };
  return find(e.details);
}
