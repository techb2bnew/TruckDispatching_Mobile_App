import { request } from './client';
import type { Call, CallDetail, CallTurnResult, CallType, StartCallBody } from './types';

export const listCalls = (query: { type?: CallType; status?: 'RINGING' | 'ACTIVE' | 'ENDED' | 'MISSED'; loadId?: string; limit?: number } = {}) =>
  request<{ items: Call[]; total: number }>('GET', '/api/calls', { query: { ...query } });

export const getCall = (id: string) => request<CallDetail>('GET', `/api/calls/${encodeURIComponent(id)}`);

/** 409 reasons: call-active, session-closed, no-live-context. */
export const startCall = (body: StartCallBody) => request<CallDetail>('POST', '/api/calls', { body });

/** One spoken turn. `text` is what the student said (typed for now, speech-to-text later). */
export const sendCallTurn = (id: string, text: string) =>
  request<CallTurnResult>('POST', `/api/calls/${encodeURIComponent(id)}/turn`, { body: { text } });

export const endCall = (id: string, reason: 'HANGUP' | 'TIMEOUT' | 'DEAL_CLOSED' | 'FINISHED' | 'ERROR' = 'HANGUP') =>
  request<Call>('POST', `/api/calls/${encodeURIComponent(id)}/end`, { body: { reason } });

/** RINGING to ACTIVE. 409 (call-ringing / not ringing) if the ring already timed out or another call is live. */
export const acceptCall = (id: string) => request<CallDetail>('POST', `/api/calls/${encodeURIComponent(id)}/accept`, { body: {} });

export const bindCallLoad = (id: string, loadId: string) =>
  request<Call>('POST', `/api/calls/${encodeURIComponent(id)}/bind-load`, { body: { loadId } });

/** Turn roles are free text on the server, treat anything the student side says as "me". */
export const isMyTurn = (role: string) => /student|user|dispatcher|me\b/i.test(role);
