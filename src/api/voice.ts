/**
 * Where the realtime voice page lives (the AI agent, port 8010).
 * Development: the phone reaches the PC through `adb reverse tcp:8010 tcp:8010`, so it is plain localhost
 * (a secure origin, so the microphone is allowed). Release builds need a hosted https address.
 */
const DEVELOPMENT_VOICE_URL = 'http://localhost:8010';
const RELEASE_VOICE_URL = 'https://customer-galore-monogram.ngrok-free.dev';

export const VOICE_BASE_URL = __DEV__ ? DEVELOPMENT_VOICE_URL : RELEASE_VOICE_URL;
