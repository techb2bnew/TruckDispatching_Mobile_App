import { request } from './client';

/** User settings. The spec does not list the keys, so the Profile screen shows whatever the server returns. */
export const getSettings = () => request<Record<string, unknown>>('GET', '/api/settings');
export const updateSettings = (patch: Record<string, unknown>) =>
  request<Record<string, unknown>>('PATCH', '/api/settings', { body: patch });
