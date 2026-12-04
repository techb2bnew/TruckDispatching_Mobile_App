import { ApiError, request, tokenStore } from './client';
import { DEFAULT_HEADERS, REQUEST_TIMEOUT_MS, VOICE_API_BASE_URL } from './config';

export interface VoiceToken { token: string; agentId: string }

let cachedBase: { url: string; at: number } | null = null;

/**
 * Voice server URL. The backend keeps the current one in sync (GET /api/calls/voice-config), so a restarted
 * tunnel needs no app change. Falls back to the URL in config if the backend does not answer or has none set.
 */
export async function voiceBase(): Promise<string> {
  if (cachedBase && Date.now() - cachedBase.at < 5 * 60_000) return cachedBase.url;
  try {
    const c = await request<{ available?: boolean; voiceServerUrl?: string }>('GET', '/api/calls/voice-config');
    const url = c.available !== false && typeof c.voiceServerUrl === 'string' ? c.voiceServerUrl.replace(/\/+$/, '') : '';
    if (url) { cachedBase = { url, at: Date.now() }; return url; }
  } catch { /* use the fallback */ }
  return VOICE_API_BASE_URL;
}

/**
 * Short-lived WebRTC conversation token for the ElevenLabs voice agent (the provider key never lives in the app).
 * GET /voice-demo/token?driver=<driverId>   leave `driverId` empty for a broker call.
 * Authenticated with the student's own login token.
 */
export async function getVoiceToken(driverId?: string): Promise<VoiceToken> {
  const tokens = await tokenStore.get();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${await voiceBase()}/voice-demo/token${driverId ? `?driver=${encodeURIComponent(driverId)}` : ''}`, {
      headers: { ...DEFAULT_HEADERS, ...(tokens ? { Authorization: `Bearer ${tokens.accessToken}` } : {}) },
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => ({}))) as { token?: string; agent_id?: string; error?: { message?: string } };
    if (!res.ok || !json.token) throw new ApiError(res.status, `HTTP_${res.status}`, json.error?.message ?? `Could not start the voice call (${res.status})`);
    return { token: json.token, agentId: json.agent_id ?? '' };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, 'NETWORK', 'Cannot reach the voice server. Check your internet.');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The broker's first words, spoken by the agent when the call connects, and that broker's own voice.
 * GET /voice-demo/opening?uid=<userId>&company=<companyId>&token=<accessToken>   (or load=<loadId> for the older load-based call)
 * Returns empty strings if the server has nothing (the agent then opens and speaks by itself).
 */
export async function getVoiceOpening(
  userId: string,
  target: { loadId?: string; companyId?: string },
  accessToken: string,
): Promise<{ opening: string; voiceId: string }> {
  const none = { opening: '', voiceId: '' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const q = `uid=${encodeURIComponent(userId)}${target.companyId ? `&company=${encodeURIComponent(target.companyId)}` : target.loadId ? `&load=${encodeURIComponent(target.loadId)}` : ''}&token=${encodeURIComponent(accessToken)}`;
    const res = await fetch(`${await voiceBase()}/voice-demo/opening?${q}`, { headers: DEFAULT_HEADERS, signal: ctrl.signal });
    if (!res.ok) return none;
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const v = json.opening ?? json.text ?? json.message;
    return { opening: typeof v === 'string' ? v : '', voiceId: typeof json.voice_id === 'string' ? json.voice_id : '' };
  } catch {
    return none;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Has the broker call reached its end (deal done or load covered)? Asked each time the agent finishes speaking.
 * GET /voice-demo/over?cid=&uid=&company=&load=  ->  { over: boolean }. Any failure means "keep the call open".
 */
export async function isCallOver(a: { cid: string; uid: string; companyId?: string; loadId?: string; accessToken: string }): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8_000);
  try {
    const q = `cid=${encodeURIComponent(a.cid)}&uid=${encodeURIComponent(a.uid)}&company=${encodeURIComponent(a.companyId ?? '')}&load=${encodeURIComponent(a.loadId ?? '')}`;
    const res = await fetch(`${await voiceBase()}/voice-demo/over?${q}`, { headers: { ...DEFAULT_HEADERS, Authorization: `Bearer ${a.accessToken}` }, signal: ctrl.signal });
    if (!res.ok) return false;
    const json = (await res.json().catch(() => ({}))) as { over?: unknown };
    return json.over === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
