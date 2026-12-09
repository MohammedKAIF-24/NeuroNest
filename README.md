# Intellectual Playground

A calm, local-first study companion that turns lecture notes and rigid schedules into movable idea cards, flexible study blocks, and gentle next steps.

## Project layout

```text
client/                      React + TypeScript + Vite web app
  src/App.tsx                Spatial board, sessions, accessibility, and privacy controls
  src/api.ts                 Typed JSON API helpers
Backend/                     Express + TypeScript + Prisma + SQLite API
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

## Run locally

Requires Node.js 20 or newer. Run the API and web app in separate terminals.

### 1. Start the API

```powershell
cd Backend
Copy-Item .env.example .env
npm install
npm run db:deploy
npm run db:seed
npm run dev
```

The API listens at `http://localhost:3001`. The SQLite database is local to `Backend/prisma/dev.db`.

### 2. Start the web app

```powershell
cd client
Copy-Item .env.example .env
npm install
npm run dev
```

Open the Vite URL printed in the terminal (normally `http://localhost:5173`). The Vite development server proxies `/api/v1` requests to `http://localhost:3001`; change `API_PROXY_TARGET` in `client/.env` to use another local API address.

### Build and tests

```powershell
cd Backend
npm run build
npm test
```

```powershell
cd client
npm run build
```

The backend tests create and use an isolated SQLite test database. The deterministic note and schedule transforms work without an external service. An optional OpenAI-compatible lecture transform is available through `OPENAI_API_KEY`, `OPENAI_BASE_URL`, and `OPENAI_MODEL` in `Backend/.env`; notes are sent to that provider only when a key is configured and the API request opts in. This client opts out and uses the offline transformer.

## Study and accessibility features

- Drag and arrange cards, zoom and pan the board, connect ideas, search and filter cards, mark progress, and undo via saved server-side checkpoints (`Ctrl/Cmd + Z`).
- Paste lecture notes or a one-activity-per-line schedule to create cards and flexible blocks. Create cards directly or through browser speech recognition where supported.
- Use a brain-dump, concept-clustering, micro-step, or guided-review session. Browser text-to-speech reads a selected thought or the board; speaking rate, pitch, available system voices, and active-word highlighting are adjustable. Optional spoken commands include “create card,” “summarize this cluster,” “slow down narrator,” “take a break,” and “next step.”
- Choose soft, warm, or higher-contrast palettes, low-stimulation mode, text scale, line and letter spacing, and a more distinct system font stack. Browser reduced-motion preferences are respected.
- Pointer and touch gestures work alongside zoom buttons, card controls, filters, and keyboard shortcuts.

## Privacy and optional hardware

- **Camera:** Off by default. Local preview requires a direct user action and browser permission; the preview remains in the browser and this app does not upload or persist camera frames. “Try a camera-free demo cue” displays an example without activating a camera. Attention or fatigue detection is not inferred.
- **Microphone:** Voice recognition starts only after the learner requests it and stops after the utterance or when they press Stop. Browser speech-recognition implementations may use browser/vendor services; consult the browser's privacy settings before dictating sensitive material. Dictation is saved only when a transcript is returned.
- **Biometrics:** Optional manual check-ins and four simulated states exercise the adaptive suggestion API. In supported secure browsers, Web Bluetooth can connect to a standard Heart Rate Service monitor. Heart-rate values remain local, are sampled at most every 15 seconds, and are not saved until you have also chosen a self-reported state; the app does not infer attention or stress from heart rate. No sensor is read until you explicitly connect it.
- **AI:** The browser client sends lecture text to the local API with LLM processing disabled. The backend's optional external provider is unused unless a developer configures a key and explicitly enables it on a request.
- **Deployment:** This starter has no user authentication. Keep the API on a trusted local machine/network; add access control before exposing it beyond that environment.

## API

The versioned JSON API is documented in [Backend/BACKEND_API.md](Backend/BACKEND_API.md). Routes are mounted under `/api/v1`; the backend includes a health check, workspace and spatial-node CRUD, lecture/schedule offloading, narrator preparation, browser speech commands, privacy-safe telemetry, simulated/self-reported biometrics, user preferences, and checkpoint restore.
