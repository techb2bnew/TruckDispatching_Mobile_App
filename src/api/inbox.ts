import { Platform } from 'react-native';
import RNBlobUtil from 'react-native-blob-util';
import { API_BASE_URL } from './config';
import { ApiError, request, tokenStore } from './client';

export interface InboxItem {
  id: string;
  sessionId?: string;
  loadId?: string;
  sender: string;
  subject: string;
  preview?: string;
  ts?: number;
  read: boolean;
  kind?: string; // e.g. EMAIL, RATE_CONFIRMATION
}

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
const str = (...v: unknown[]) => v.find((x): x is string => typeof x === 'string' && x.length > 0);

/** Proposed endpoints (doc A3). Field names are guessed, fix them here if the server differs. */
export const listInbox = () => request<Record<string, unknown>>('GET', '/api/inbox');
export const markInboxRead = (id: string) => request<unknown>('PATCH', `/api/inbox/${encodeURIComponent(id)}/read`);

export function parseInbox(raw: unknown): InboxItem[] {
  const o = obj(raw);
  const arr = Array.isArray(raw) ? raw : (['items', 'messages', 'inbox'].map((k) => o?.[k]).find(Array.isArray) as unknown[] | undefined) ?? [];
  return arr
    .map((x): InboxItem | null => {
      const m = obj(x);
      const id = str(m?.id);
      if (!m || !id) return null;
      const at = str(m.at, m.createdAt, m.receivedAt, m.timestamp);
      const ts = at ? Date.parse(at) : undefined;
      return {
        id,
        sessionId: str(m.sessionId, m.threadId, m.brokerSessionId),
        loadId: str(m.loadId),
        sender: str(m.sender, m.from, m.brokerName, obj(m.broker)?.name) ?? 'Broker',
        subject: str(m.subject, m.title) ?? '(no subject)',
        preview: str(m.preview, m.snippet, m.body, m.text),
        ts: ts && !Number.isNaN(ts) ? ts : undefined,
        read: m.read === true || m.isRead === true || !!m.readAt,
        kind: str(m.kind, m.type),
      };
    })
    .filter((x): x is InboxItem => !!x)
    .sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0));
}

/**
 * Rate confirmation (doc A5): the server returns the PDF bytes and needs the Bearer token,
 * so download it to the app cache and open it in the system PDF viewer.
 */
export async function openRateConfirmation(sessionId: string): Promise<void> {
  const tokens = await tokenStore.get();
  const res = await RNBlobUtil.config({ fileCache: true, appendExt: 'pdf' }).fetch(
    'GET',
    `${API_BASE_URL}/api/broker/sessions/${encodeURIComponent(sessionId)}/rate-confirmation`,
    { ...(tokens ? { Authorization: `Bearer ${tokens.accessToken}` } : {}), Accept: 'application/pdf', 'ngrok-skip-browser-warning': '1' },
  );
  const status = res.info().status;
  if (status !== 200) {
    await res.flush();
    throw new ApiError(status, `HTTP_${status}`, status === 404 ? 'Rate confirmation is not ready yet.' : `Could not download the rate confirmation (${status}).`);
  }
  const path = res.path();
  if (!path) throw new ApiError(0, 'NO_FILE', 'Could not save the rate confirmation.');
  if (Platform.OS === 'ios') await RNBlobUtil.ios.openDocument(path);
  else await RNBlobUtil.android.actionViewIntent(path, 'application/pdf');
}
