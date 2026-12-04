Hi team,

We are ready to switch on real voice calls in the mobile app (ElevenLabs realtime agent over WebRTC, as you described). The app already has the screen and the WebRTC client. We only need three answers from you:

1. **Voice server host.** What is the base URL of the server that serves `GET /voice-demo/token?driver=...`? Is it the same host as the main API, or a different one? Does it accept the same student Bearer token? Please send the exact URL (dev and production, if different).

2. **Broker calls: how does the agent know the load?** Today the app starts the session with `dynamicVariables: { loadId, driverId }`. Is that correct? If the agent needs other variable names (for example `load_id`, `broker_id`, `session_id`), please list them exactly. Also tell us whether the token endpoint needs a `loadId` (or broker/session id) query parameter for broker calls.

3. **Call records.** When a voice call happens, who creates and ends the call record?
   - Should the app still call `POST /api/calls` before the voice session and `POST /api/calls/:id/end` afterwards (with `TIMEOUT`, `HANGUP`)? Or does the voice server do this itself?
   - For an incoming driver call (RINGING, then accepted), after `POST /api/calls/:id/accept` should the app request the voice token for that call id? If so, please tell us which query parameter to use.
   - Will the checklist, transcript and `canAssign` update after a voice call the same way they do after a text call?

Please reply to each point and tell us when the voice server is reachable from a phone (public URL, not localhost).

Thanks!
