export type NodeType = "lecture_chunk" | "task_microstep" | "schedule_block" | "voice_note" | "concept";
export type EnergyLevel = "low" | "medium" | "high";
export type NodeStatus = "unprocessed" | "active" | "completed" | "parked";
export type CognitiveLoad = "calm" | "focused" | "high_load" | "low_energy";

export interface SpatialNode {
  id: string;
  workspaceId: string;
  type: NodeType;
  title: string;
  content: string;
  summary: string;
  x: number;
  y: number;
  width: number;
  height: number;
  colorToken: string;
  energyLevel: EnergyLevel;
  status: NodeStatus;
  orderIndex: number;
  createdAt: string;
  updatedAt: string;
}

export interface NodeConnection {
  id: string;
  workspaceId: string;
  sourceNodeId: string;
  targetNodeId: string;
  relationLabel: string;
}

export interface Workspace {
  id: string;
  title: string;
  description: string;
  themePreset: string;
  lowStimulationMode: boolean;
}

export interface Preferences {
  narratorRate: number;
  narratorPitch: number;
  narratorVoice: string;
  narratorHighlight: boolean;
  fontFamily: "system" | "humanist" | "serif";
  lineSpacing: number;
  letterSpacing: number;
  dyslexiaFriendly: boolean;
  voiceCommandsEnabled: boolean;
  cameraMode: "off" | "local_only" | "simulated";
  biometricsMode: "off" | "bluetooth" | "simulated";
  gestureSensitivity: number;
  sensoryPalette: string;
  fontScale: number;
}

export interface Recommendation {
  type: string;
  message: string;
}

export interface Checkpoint {
  sessionId: string;
  checkpointIndex: number;
  mode: string;
}
