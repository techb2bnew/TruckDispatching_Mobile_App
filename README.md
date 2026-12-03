# TD Dispatcher (mobile)

React Native app for the **Truck Dispatcher Training** platform. The student plays a freight dispatcher:
negotiate with an AI broker (email or call), confirm the deal, pick a truck and driver, offer the load to the
AI driver, then track the shipment.

## Tabs
Mails · Roster · Chat · Calls · Loads (booked and in-negotiation loads only).
Pushed screens: DealAssign, TrackingDetail (reached from a booked load's "Track shipment" button), ChatThread, Profile.

## Setup
Requires Node >= 22.11, Xcode (iOS), Android Studio (Android).

```bash
npm install
bundle install && cd ios && bundle exec pod install && cd ..   # iOS only
npm start
npm run ios      # or: npm run android
```

## Backend
`src/api/config.ts` holds the API base URL (dev and production use the same server).
Swagger docs: `<base url>/api/docs`. On a phone use a LAN IP or tunnel URL, not `localhost`.

## Layout
- `src/api/` one file per backend domain; screens import only from `src/api` (the barrel).
- `src/screens/`, `src/components/` UI. `src/navigation/` root stack and tabs.
- `src/lib/router.ts` maps old Expo-router style paths (`/deal/:id`, `/track/:slug`) to React Navigation.
- `src/theme.ts` light/dark palettes.

## Known gaps
- Driver assignment is not saved yet (no backend assignment API).
- Calls are text-simulated; real STT/TTS, incoming calls and push are pending.
