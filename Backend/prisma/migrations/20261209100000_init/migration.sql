CREATE TABLE "Workspace" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "themePreset" TEXT NOT NULL DEFAULT 'calm',
    "lowStimulationMode" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE TABLE "SpatialNode" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL DEFAULT '',
    "x" REAL NOT NULL DEFAULT 0,
    "y" REAL NOT NULL DEFAULT 0,
    "width" REAL NOT NULL DEFAULT 280,
    "height" REAL NOT NULL DEFAULT 180,
    "colorToken" TEXT NOT NULL DEFAULT 'lavender',
    "energyLevel" TEXT NOT NULL DEFAULT 'medium',
    "status" TEXT NOT NULL DEFAULT 'unprocessed',
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SpatialNode_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "NodeConnection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "sourceNodeId" TEXT NOT NULL,
    "targetNodeId" TEXT NOT NULL,
    "relationLabel" TEXT NOT NULL DEFAULT 'related idea',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NodeConnection_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NodeConnection_sourceNodeId_fkey" FOREIGN KEY ("sourceNodeId") REFERENCES "SpatialNode" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NodeConnection_targetNodeId_fkey" FOREIGN KEY ("targetNodeId") REFERENCES "SpatialNode" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "StudySession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'brain_dump',
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" DATETIME,
    "checkpointsJson" TEXT NOT NULL DEFAULT '[]',
    CONSTRAINT "StudySession_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "BiometricReading" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'self_report',
    "heartRate" INTEGER,
    "hrv" REAL,
    "stressScore" REAL,
    "cognitiveLoadLevel" TEXT NOT NULL,
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BiometricReading_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "TelemetryEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "modality" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TelemetryEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "UserPreferences" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "narratorRate" REAL NOT NULL DEFAULT 1,
    "narratorPitch" REAL NOT NULL DEFAULT 1,
    "narratorVoice" TEXT NOT NULL DEFAULT 'default',
    "voiceCommandsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "cameraMode" TEXT NOT NULL DEFAULT 'off',
    "biometricsMode" TEXT NOT NULL DEFAULT 'off',
    "gestureSensitivity" REAL NOT NULL DEFAULT 0.5,
    "sensoryPalette" TEXT NOT NULL DEFAULT 'soft',
    "fontScale" REAL NOT NULL DEFAULT 1,
    "updatedAt" DATETIME NOT NULL
);

CREATE INDEX "Workspace_updatedAt_idx" ON "Workspace"("updatedAt");
CREATE INDEX "SpatialNode_workspaceId_orderIndex_idx" ON "SpatialNode"("workspaceId", "orderIndex");
CREATE INDEX "SpatialNode_workspaceId_type_idx" ON "SpatialNode"("workspaceId", "type");
CREATE INDEX "SpatialNode_workspaceId_status_idx" ON "SpatialNode"("workspaceId", "status");
CREATE UNIQUE INDEX "NodeConnection_sourceNodeId_targetNodeId_relationLabel_key" ON "NodeConnection"("sourceNodeId", "targetNodeId", "relationLabel");
CREATE INDEX "NodeConnection_workspaceId_idx" ON "NodeConnection"("workspaceId");
CREATE INDEX "StudySession_workspaceId_startedAt_idx" ON "StudySession"("workspaceId", "startedAt");
CREATE INDEX "BiometricReading_workspaceId_recordedAt_idx" ON "BiometricReading"("workspaceId", "recordedAt");
CREATE INDEX "TelemetryEvent_workspaceId_modality_createdAt_idx" ON "TelemetryEvent"("workspaceId", "modality", "createdAt");
