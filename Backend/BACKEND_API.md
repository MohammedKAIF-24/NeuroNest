# Intellectual Playground Backend

Express + TypeScript API, Prisma ORM, and SQLite. The deterministic lecture and schedule transforms run without network access or an API key. An OpenAI-compatible lecture transform is optional.

## Run locally

Requires Node.js 20+.

```powershell
cd Backend
Copy-Item .env.example .env
npm install
npm run db:deploy
npm run db:seed
npm run dev
```

The server listens on `http://localhost:3001` by default. `npm run build` emits `dist/`; `npm start` starts that build. `npm test` prepares an isolated SQLite test database and runs the API integration tests. To create a new development migration after editing the Prisma schema, run `npm run db:migrate -- --name describe_change`.

Optional LLM settings are `OPENAI_API_KEY`, `OPENAI_BASE_URL`, and `OPENAI_MODEL`. Lecture text is sent to that configured endpoint only when a key is set and `useLlm` is not false. If the endpoint fails or returns invalid data, a structured warning is logged and the offline parser is used. Do not configure an external endpoint for notes that must remain local.

## Conventions

- JSON API prefix: `/api/v1`.
- Errors use `{ "error": "...", "details"?: ... }`. Invalid input is `400`, missing resources `404`, duplicates `409`, and unexpected errors `500`.
- Lists and created/updated records are wrapped in a named property such as `{ "workspaces": [] }`, `{ "workspace": {} }`, or `{ "nodes": [] }`.
- Request bodies are validated with strict Zod schemas; unknown properties are rejected.
- `POST /workspaces/:id/telemetry` accepts only aggregated event metadata. Camera events are limited to `focused`, `looking_away`, and `fatigue_detected`; raw images, video, and frame data are rejected and never stored.
- Biometric records are stored in the local SQLite database. Disable collection with `biometricsMode: "off"` at the client; this API does not connect to a wearable itself.
- This scaffold has no authentication or authorization. Keep it on a trusted local network during development; add an identity/access-control layer before exposing it to other users or the public internet.

## Endpoints

### Health and workspaces

| Method | Path | Body / query | Result |
|---|---|---|---|
| GET | `/health` | — | API and database status; `503` if the database is unavailable |
| GET | `/workspaces` | — | `{ workspaces }`, including node and connection counts |
| POST | `/workspaces` | `{ title, description?, themePreset?, lowStimulationMode? }` | `201 { workspace }` |
| GET | `/workspaces/:id` | — | `{ workspace }` with nodes and connections |
| PATCH | `/workspaces/:id` | Any non-empty subset of workspace fields | `{ workspace }` |
| DELETE | `/workspaces/:id` | — | `204`; related data is cascade-deleted |

### Spatial canvas

Node types: `lecture_chunk`, `task_microstep`, `schedule_block`, `voice_note`, `concept`. Energy: `low`, `medium`, `high`. Status: `unprocessed`, `active`, `completed`, `parked`.

| Method | Path | Body / query | Result |
|---|---|---|---|
| GET | `/workspaces/:id/nodes` | — | `{ nodes }`, ordered by `orderIndex` |
| POST | `/workspaces/:id/nodes` | `{ type, title, content?, summary?, x?, y?, width?, height?, colorToken?, energyLevel?, status?, orderIndex? }` | `201 { node }` |
| PATCH | `/nodes/:nodeId` | Any subset of node fields | `{ node }` |
| DELETE | `/nodes/:nodeId` | — | `204` |
| POST | `/nodes/batch-update` | `{ nodes: [{ id, x?, y?, width?, height?, orderIndex? }] }` | `{ nodes }`; 1-500 items, all-or-nothing |
| POST | `/workspaces/:id/connections` | `{ sourceNodeId, targetNodeId, relationLabel? }` | `201 { connection }` |
| DELETE | `/workspaces/:id/connections?connectionId=...` | — | `204` |

### Lecture and schedule offloading

`POST /workspaces/:id/offload/lecture` accepts `{ text, useLlm? }` and returns `201 { nodes, connections, source }`. `source` is `deterministic` or `llm`; `fallbackReason` is included when an optional LLM attempt fails. Nodes receive suggested canvas positions and concise summaries.

`POST /workspaces/:id/offload/schedule` accepts either `{ text }` (one activity per line; optional time ranges such as `09:00-10:00`) or `{ blocks: [{ title, start?, end?, durationMinutes?, energyLevel? }] }`. It returns `201 { nodes, recommendations }`, inferring missing energy labels and inserting optional five-minute buffers.

### Voice and narrator

`POST /workspaces/:id/voice/command` accepts `{ text }` and returns `{ action }`. Recognized action types: `create_card`, `summarize_workspace`, `slow_narrator`, `next_step`, `create_break_block`, `set_energy`, `checkpoint_session`; unrecognized speech returns `unknown`. Actions are instructions for the client and do not silently mutate the canvas.

`POST /workspaces/:id/voice/dictate` accepts `{ text, title? }`; returns `201 { node }` with a `voice_note` card.

`POST /narrator/prepare` accepts `{ nodeIds, rate? }`; returns `{ segments: [{ nodeId, index, text }], estimatedDurationSeconds }`. When `rate` is omitted, the saved narrator rate is used.

### Biometrics and privacy-safe telemetry

`POST /workspaces/:id/biometrics` accepts `{ source?, heartRate?, hrv?, stressScore?, cognitiveLoadLevel, recordedAt? }` and returns `201 { reading, recommendations }`. Source is `wearable_ble`, `simulated`, or `self_report`; cognitive load is `calm`, `focused`, `high_load`, or `low_energy`. The client only stores Bluetooth heart-rate readings after an explicit state check-in and samples no more often than every 15 seconds.

`GET /workspaces/:id/biometrics?limit=50` returns recent `{ readings, recommendations }`; `limit` is 1-200.

`POST /workspaces/:id/telemetry` accepts one of:

```json
{ "modality": "camera_tracking", "eventType": "fatigue_detected", "payload": { "durationSeconds": 120, "confidence": 0.8, "source": "local_only" } }
{ "modality": "touchpad_gesture", "eventType": "swipe", "payload": { "direction": "left", "durationMs": 300, "distancePx": 120 } }
{ "modality": "voice_command", "eventType": "recognized", "payload": { "characterCount": 18, "success": true } }
```

Returns `201 { event, pacingHint }`. Payload properties are allow-listed and bounded; no raw media or speech transcript is accepted by telemetry.

### Sessions and preferences

`POST /workspaces/:id/sessions/checkpoint` accepts optional `{ mode }` (`brain_dump`, `concept_cluster`, `micro_steps`, `guided_review`). Returns `201 { sessionId, checkpointIndex, checkpoint, mode }`.

`POST /workspaces/:id/sessions/restore` accepts `{ sessionId, checkpointIndex }` and restores that complete canvas snapshot transactionally; returns `{ restoredNodeCount, restoredConnectionCount, checkpointIndex }`.

`GET /preferences` returns `{ preferences }`, creating defaults on first access. `PATCH /preferences` updates one or more of `narratorRate`, `narratorPitch`, `narratorVoice`, `narratorHighlight`, `voiceCommandsEnabled`, `cameraMode`, `biometricsMode`, `gestureSensitivity`, `sensoryPalette`, `fontScale`, `fontFamily` (`system`, `humanist`, or `serif`), `lineSpacing`, `letterSpacing`, and `dyslexiaFriendly`.
