import { Platform } from 'react-native';
import { request } from './client';

/** Proposed endpoints (backend has not built them yet): register and remove this device's push token. */
export const registerDevice = (token: string) =>
  request<unknown>('POST', '/api/devices', { body: { platform: Platform.OS, token } });
export const unregisterDevice = (token: string) =>
  request<unknown>('DELETE', `/api/devices/${encodeURIComponent(token)}`);
