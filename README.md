# Intellectual Playground

A calm, local-first study companion that turns lecture notes and rigid schedules into movable idea cards, flexible study blocks, and gentle next steps.

## Project layout

```text
client/                      React + TypeScript + Vite web app
  src/App.tsx                Spatial board, sessions, accessibility, and privacy controls
  src/api.ts                 Firestore-backed workspace and study data operations
  src/firebase.ts            Firebase client initialization
Backend/                     Optional Express + TypeScript + Prisma + SQLite API
  prisma/schema.prisma       Workspace, spatial node, connection, session, and preference models
  prisma/seed.ts             Biology/study-skills notes and flexible sample schedule
  src/services/              Offline-first offloading, speech, biometrics, and telemetry services
```

## Core schema

- **Workspace** owns an idea board and its sensory theme.
- **SpatialNode** stores positioned lecture chunks, concepts, voice notes, micro-steps, or flexible schedule blocks.
- **NodeConnection** links related nodes on the board.
- **StudySession** stores session mode and reversible board checkpoints.
- **UserPreferences** stores narrator, palette, font scale, camera, and sensor choices.
- **BiometricReading** stores an explicitly submitted self-report or simulated state; **TelemetryEvent** stores allow-listed interaction metadata only.

## Firebase setup and local run

Requires Node.js 20 or newer. The client connects directly to Cloud Firestore; the Express API is not required to run it.

1. Create a Firebase project, register a web app, and create a Cloud Firestore database.
2. Copy `client/.env.example` to `client/.env` and fill in the web app values from Firebase project settings:

```powershell
cd client
Copy-Item .env.example .env
```

The required client variables are `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, and `VITE_FIREBASE_APP_ID`. The other values can also be copied from the Firebase web configuration.

3. Install dependencies and start the client:
```powershell
npm install
npm run dev
```

Open the Vite URL printed in the terminal (normally `http://localhost:5173`). The first browser profile creates a sample workspace in Firestore. Each browser profile gets a separate local profile id; data does not automatically sync between browsers or devices.

### Firebase test mode and deployment

For a temporary test, Firestore test mode allows broad database access to web clients. Do not store private notes or real biometric data, and do not share the test deployment as a production service. Add Firebase Authentication and restrictive Firestore Security Rules before public or sensitive use.

For Netlify Drop, build the client with the Firebase variables set in `client/.env`, then upload the generated `client/dist` folder. Vite embeds `VITE_` values into the static build; treat the Firebase web config as public and rely on Firestore Security Rules—not hidden frontend values—to control data access.

### Build and tests
```powershell
cd client
npm run build
```

The optional Express/SQLite backend remains available for its own build and integration tests:
```powershell
cd Backend
npm install
npm run build
npm test
```

The client uses deterministic, in-browser lecture and schedule transforms and stores resulting cards in Firestore. It does not send notes to an external LLM.

## Study and accessibility features

- Drag and arrange cards, zoom and pan the board, connect ideas, search and filter cards, mark progress, and undo via saved server-side checkpoints (`Ctrl/Cmd + Z`).
- Paste lecture notes or a one-activity-per-line schedule to create cards and flexible blocks. Create cards directly or through browser speech recognition where supported.
- Use a brain-dump, concept-clustering, micro-step, or guided-review session. Browser text-to-speech reads a selected thought or the board; speaking rate, pitch, available system voices, and active-word highlighting are adjustable. Optional spoken commands include “create card,” “summarize this cluster,” “slow down narrator,” “take a break,” and “next step.”
- Choose soft, warm, or higher-contrast palettes, low-stimulation mode, text scale, line and letter spacing, and a more distinct system font stack. Browser reduced-motion preferences are respected.
- Pointer and touch gestures work alongside zoom buttons, card controls, filters, and keyboard shortcuts.

## Privacy and optional hardware

- **Camera:** Off by default. Local preview requires a direct user action and browser permission; the preview remains in the browser and this app does not upload or persist camera frames. “Try a camera-free demo cue” displays an example without activating a camera. Attention or fatigue detection is not inferred.
- **Microphone:** Voice recognition starts only after the learner requests it and stops after the utterance or when they press Stop. Browser speech-recognition implementations may use browser/vendor services; consult the browser's privacy settings before dictating sensitive material. Dictation is saved only when a transcript is returned.
- **Biometrics:** Optional manual check-ins and four simulated states provide supportive suggestions. In supported secure browsers, Web Bluetooth can connect to a standard Heart Rate Service monitor. Heart-rate values are sampled at most every 15 seconds and saved to Firestore only after a self-reported state is chosen. The app does not infer attention or stress from heart rate.
- **AI:** Lecture text is transformed deterministically in the browser; no external LLM is used by this client.
- **Deployment:** The client has no authentication. In Firestore test mode, data access is broadly open and browser profiles are not security boundaries. Use dummy data only until authentication and restrictive Firestore Security Rules are configured.

## API

The optional Express API is documented in [Backend/BACKEND_API.md](Backend/BACKEND_API.md). Its routes are mounted under `/api/v1`; the deployed Firebase client uses Firestore directly instead.
