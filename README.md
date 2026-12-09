# Intellectual Playground

A calm, local-first study companion that turns lecture notes and rigid schedules into movable idea cards, flexible study blocks, and gentle next steps.

## Project layout

```text
client/                      React + TypeScript + Vite web app
  src/App.tsx                Spatial board, sessions, accessibility, and privacy controls
  src/api.ts                 Workspace and study data operations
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

## Supabase setup and local run

Requires Node.js 20 or newer.

1. Create a project in the [Supabase Dashboard](https://supabase.com/dashboard). Copy its Project URL and publishable (anon) key from the project's API settings. Do not use a `service_role` key in the client.
2. In the Supabase project's **SQL Editor**, open `supabase/migrations/0001_init.sql` from this repository and run its contents. It creates the app's tables and enables temporary policies that allow anyone with the project URL to read, insert, update, and delete data. Replace these policies when authentication is added; use dummy data until then.
3. Copy the client env example and fill in the Project URL and publishable (anon) key:

```powershell
cd client
Copy-Item .env.example .env
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `client/.env`. Keep this file local; never put a `service_role` key in client code or environment files.

4. Install dependencies and start the app:

```powershell
npm install
npm run dev
```

Open the Vite URL printed in the terminal (normally `http://localhost:5173`). The first browser profile creates a sample workspace. Its profile id is stored in that browser's local storage; it is not an authentication or security boundary.

## Deploying on Cloudflare Pages

1. Connect this GitHub repository to Cloudflare Pages.
2. Set the root directory to `client`, the build command to `npm run build`, and the build output directory to `dist`.
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under the Pages project's **Environment variables** for each deployment environment.

Vite embeds `VITE_` variables into the static build at build time. Trigger a new build after changing either value. The `client/public/_redirects` file lets Pages serve the app entry point for direct links and browser refreshes.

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

The client uses deterministic, in-browser lecture and schedule transforms and stores resulting cards in its configured data store. It does not send notes to an external LLM.

## Study and accessibility features

- Drag and arrange cards, zoom and pan the board, connect ideas, search and filter cards, mark progress, and undo via saved server-side checkpoints (`Ctrl/Cmd + Z`).
- Paste lecture notes or a one-activity-per-line schedule to create cards and flexible blocks. Create cards directly or through browser speech recognition where supported.
- Use a brain-dump, concept-clustering, micro-step, or guided-review session. Browser text-to-speech reads a selected thought or the board; speaking rate, pitch, available system voices, and active-word highlighting are adjustable. Optional spoken commands include “create card,” “summarize this cluster,” “slow down narrator,” “take a break,” and “next step.”
- Choose soft, warm, or higher-contrast palettes, low-stimulation mode, text scale, line and letter spacing, and a more distinct system font stack. Browser reduced-motion preferences are respected.
- Pointer and touch gestures work alongside zoom buttons, card controls, filters, and keyboard shortcuts.

## Privacy and optional hardware

- **Camera:** Off by default. Local preview requires a direct user action and browser permission; the preview remains in the browser and this app does not upload or persist camera frames. “Try a camera-free demo cue” displays an example without activating a camera. Attention or fatigue detection is not inferred.
- **Microphone:** Voice recognition starts only after the learner requests it and stops after the utterance or when they press Stop. Browser speech-recognition implementations may use browser/vendor services; consult the browser's privacy settings before dictating sensitive material. Dictation is saved only when a transcript is returned.
- **Biometrics:** Optional manual check-ins and four simulated states provide supportive suggestions. In supported secure browsers, Web Bluetooth can connect to a standard Heart Rate Service monitor. Heart-rate values are sampled at most every 15 seconds and saved only after a self-reported state is chosen. The app does not infer attention or stress from heart rate.
- **AI:** Lecture text is transformed deterministically in the browser; no external LLM is used by this client.
- **Deployment:** The client has no authentication, and browser profiles are not security boundaries. Use dummy data only until authentication and restrictive database policies are configured.

## API

The optional Express API is documented in [Backend/BACKEND_API.md](Backend/BACKEND_API.md). Its routes are mounted under `/api/v1`.
