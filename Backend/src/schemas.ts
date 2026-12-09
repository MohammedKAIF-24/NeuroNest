import { z } from "zod";
import { energySchema, nodeTypeSchema, statusSchema } from "./validation";

export const workspaceCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().max(4000).optional(),
  themePreset: z.string().trim().min(1).max(64).optional(),
  lowStimulationMode: z.boolean().optional(),
}).strict();

export const workspacePatchSchema = workspaceCreateSchema.partial().strict();

export const nodeCreateSchema = z.object({
  type: nodeTypeSchema,
  title: z.string().trim().min(1).max(300),
  content: z.string().max(20000).optional(),
  summary: z.string().max(1000).optional(),
  x: z.number().finite().min(-100000).max(100000).optional(),
  y: z.number().finite().min(-100000).max(100000).optional(),
  width: z.number().finite().min(40).max(4000).optional(),
  height: z.number().finite().min(40).max(4000).optional(),
  colorToken: z.string().trim().min(1).max(64).optional(),
  energyLevel: energySchema.optional(),
  status: statusSchema.optional(),
  orderIndex: z.number().int().min(0).optional(),
}).strict();

export const nodePatchSchema = nodeCreateSchema.partial().strict();

export const batchUpdateSchema = z.object({
  nodes: z.array(z.object({
    id: z.string().min(1).max(64),
    x: z.number().finite().min(-100000).max(100000).optional(),
    y: z.number().finite().min(-100000).max(100000).optional(),
    width: z.number().finite().min(40).max(4000).optional(),
    height: z.number().finite().min(40).max(4000).optional(),
    orderIndex: z.number().int().min(0).optional(),
  }).strict().refine((node) => Object.keys(node).length > 1, "Each update needs at least one field"))
    .min(1).max(500),
}).strict();

export const connectionCreateSchema = z.object({
  sourceNodeId: z.string().min(1).max(64),
  targetNodeId: z.string().min(1).max(64),
  relationLabel: z.string().trim().min(1).max(120).default("related idea"),
}).strict().refine((input) => input.sourceNodeId !== input.targetNodeId, {
  message: "A node cannot connect to itself",
});

export const lectureSchema = z.object({
  text: z.string().trim().min(1).max(40000),
  useLlm: z.boolean().optional().default(true),
}).strict();

export const scheduleSchema = z.object({
  text: z.string().trim().min(1).max(20000).optional(),
  blocks: z.array(z.object({
    title: z.string().trim().min(1).max(200),
    start: z.string().max(32).optional(),
    end: z.string().max(32).optional(),
    durationMinutes: z.number().int().min(1).max(1440).optional(),
    energyLevel: energySchema.optional(),
  }).strict()).min(1).max(100).optional(),
}).strict().refine((input) => Boolean(input.text || input.blocks?.length), {
  message: "Provide schedule text or at least one schedule block",
});

export const commandSchema = z.object({
  text: z.string().trim().min(1).max(2000),
}).strict();

export const dictateSchema = z.object({
  text: z.string().trim().min(1).max(20000),
  title: z.string().trim().min(1).max(200).optional(),
}).strict();

export const narratorSchema = z.object({
  nodeIds: z.array(z.string().min(1).max(64)).min(1).max(100),
  rate: z.number().min(0.5).max(2).optional(),
}).strict();

export const biometricSchema = z.object({
  source: z.enum(["wearable_ble", "simulated", "self_report"]).default("self_report"),
  heartRate: z.number().int().min(25).max(240).optional(),
  hrv: z.number().finite().min(0).max(500).optional(),
  stressScore: z.number().finite().min(0).max(100).optional(),
  cognitiveLoadLevel: z.enum(["calm", "focused", "high_load", "low_energy"]),
  recordedAt: z.coerce.date().optional(),
}).strict();

const cameraTelemetrySchema = z.object({
  modality: z.literal("camera_tracking"),
  eventType: z.enum(["focused", "looking_away", "fatigue_detected"]),
  payload: z.object({
    durationSeconds: z.number().int().min(0).max(86400).optional(),
    confidence: z.number().min(0).max(1).optional(),
    source: z.enum(["local_only", "simulated"]).optional(),
  }).strict().default({}),
}).strict();

const gestureTelemetrySchema = z.object({
  modality: z.literal("touchpad_gesture"),
  eventType: z.enum(["swipe", "pinch", "long_press", "drag", "undo", "unknown"]),
  payload: z.object({
    direction: z.enum(["left", "right", "up", "down"]).optional(),
    durationMs: z.number().int().min(0).max(600000).optional(),
    distancePx: z.number().finite().min(0).max(100000).optional(),
    count: z.number().int().min(1).max(1000).optional(),
  }).strict().default({}),
}).strict();

const voiceTelemetrySchema = z.object({
  modality: z.enum(["voice_command", "speech_to_text", "narrator"]),
  eventType: z.string().trim().min(1).max(80),
  payload: z.object({
    durationSeconds: z.number().int().min(0).max(86400).optional(),
    characterCount: z.number().int().min(0).max(20000).optional(),
    success: z.boolean().optional(),
  }).strict().default({}),
}).strict();

export const telemetrySchema = z.discriminatedUnion("modality", [
  cameraTelemetrySchema,
  gestureTelemetrySchema,
  voiceTelemetrySchema,
]);

export const checkpointSchema = z.object({
  mode: z.enum(["brain_dump", "concept_cluster", "micro_steps", "guided_review"]).optional(),
}).strict();

export const restoreSchema = z.object({
  sessionId: z.string().min(1).max(64),
  checkpointIndex: z.number().int().min(0),
}).strict();

export const checkpointSnapshotSchema = z.object({
  createdAt: z.coerce.date(),
  nodes: z.array(z.object({
    id: z.string().min(1).max(64),
    workspaceId: z.string().min(1).max(64),
    type: nodeTypeSchema,
    title: z.string(),
    content: z.string(),
    summary: z.string(),
    x: z.number().finite(),
    y: z.number().finite(),
    width: z.number().finite(),
    height: z.number().finite(),
    colorToken: z.string(),
    energyLevel: energySchema,
    status: statusSchema,
    orderIndex: z.number().int(),
    createdAt: z.coerce.date(),
    updatedAt: z.coerce.date(),
  }).strict()),
  connections: z.array(z.object({
    id: z.string().min(1).max(64),
    workspaceId: z.string().min(1).max(64),
    sourceNodeId: z.string().min(1).max(64),
    targetNodeId: z.string().min(1).max(64),
    relationLabel: z.string(),
    createdAt: z.coerce.date(),
  }).strict()),
}).strict();

export const preferencesPatchSchema = z.object({
  narratorRate: z.number().min(0.5).max(2).optional(),
  narratorPitch: z.number().min(0.5).max(2).optional(),
  narratorVoice: z.string().trim().min(1).max(120).optional(),
  voiceCommandsEnabled: z.boolean().optional(),
  cameraMode: z.enum(["off", "local_only", "simulated"]).optional(),
  biometricsMode: z.enum(["off", "bluetooth", "simulated"]).optional(),
  gestureSensitivity: z.number().min(0).max(1).optional(),
  sensoryPalette: z.string().trim().min(1).max(64).optional(),
  fontScale: z.number().min(0.75).max(2).optional(),
  fontFamily: z.enum(["system", "humanist", "serif"]).optional(),
  lineSpacing: z.number().min(1.2).max(2.5).optional(),
  letterSpacing: z.number().min(0).max(3).optional(),
  dyslexiaFriendly: z.boolean().optional(),
  narratorHighlight: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Provide at least one preference");
