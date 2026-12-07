/**
 * API base URL. Dev and production use the same server, so there is one constant.
 * On a phone `localhost` does not work: to test against a local backend, use your laptop's LAN IP here.
 */
export const API_BASE_URL = 'https://truckdispatchbackend.b2bcampus.com';
// export const API_BASE_URL = 'https://syrup-stubbly-eldest.ngrok-free.dev';


export const REQUEST_TIMEOUT_MS = 20_000;

/** Harmless on normal hosts; stops the ngrok browser-warning page blocking API calls when tunnelling. */
export const DEFAULT_HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
  'ngrok-skip-browser-warning': '1',
};

/**
 * Features whose backend endpoints are only proposed in the handover doc (not live yet).
 * Flip to true once the endpoint exists; the UI is already built.
 */
export const FEATURES = {
  /** GET /api/inbox, PATCH /api/inbox/:id/read (doc A3) */
  inbox: true,
  /** GET /api/broker/sessions/:id/rate-confirmation (doc A5) */
  rateConfirmation: true,
  /** Incoming driver calls (doc A8). Assumes the server lists them as calls with status RINGING. */
  incomingCalls: true,
  /** Firebase push. Turn on after google-services.json and GoogleService-Info.plist are added. */
  push: true,
  /** Real two-way voice on calls (ElevenLabs via WebRTC). Turn on after the voice server host is confirmed. */
  voiceCalls: true,
};

/**
 * Voice calls run on the AI voice server (ElevenLabs agent, WebRTC). Its host is separate from the backend API (dev ngrok URL, may change on restart;
 * GET /api/calls/voice-config on the main API returns the current one).
 */
export const VOICE_API_BASE_URL = 'https://customer-galore-monogram.ngrok-free.dev';
