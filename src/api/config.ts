/**
 * API settings. Development uses ADB reverse over USB; release builds keep the
 * hosted API.
 */
const DEVELOPMENT_API_URL = 'http://localhost:4000';
const RELEASE_API_URL = 'https://menthaceous-jimmie-nonglutenous.ngrok-free.dev';

export const API_BASE_URL = __DEV__ ? DEVELOPMENT_API_URL : RELEASE_API_URL;

export const REQUEST_TIMEOUT_MS = 20_000;

/** ngrok ka browser-warning page API calls ko block na kare. */
export const DEFAULT_HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
  'ngrok-skip-browser-warning': '1',
};
