import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { AppError, asyncHandler } from "./errors";
import { logger } from "./logger";
import {
  batchUpdateSchema,
  biometricSchema,
  checkpointSchema,
  checkpointSnapshotSchema,
  commandSchema,
  connectionCreateSchema,
  dictateSchema,
  lectureSchema,
  narratorSchema,
  nodeCreateSchema,
  nodePatchSchema,
  preferencesPatchSchema,
  restoreSchema,
  scheduleSchema,
  telemetrySchema,
  workspaceCreateSchema,
  workspacePatchSchema,
} from "./schemas";
import { parse, requestBody } from "./validation";
import { OffloadingService } from "./services/OffloadingService";
import { SpeechAndVoiceService } from "./services/SpeechAndVoiceService";
import { BiometricsAndAdaptiveService } from "./services/BiometricsAndAdaptiveService";
import { CameraAndGestureTelemetryService } from "./services/CameraAndGestureTelemetryService";

export function createApiRouter(db: PrismaClient): Router {
  const router = Router();
  const offloading = new OffloadingService(db);
  const speech = new SpeechAndVoiceService(db);
  const biometrics = new BiometricsAndAdaptiveService(db);
  const telemetry = new CameraAndGestureTelemetryService(db);

  router.get("/health", asyncHandler(async (_req, res) => {
    try {
      await db.$queryRaw`SELECT 1`;
      res.json({ status: "ok", database: "connected", timestamp: new Date().toISOString() });
    } catch (error) {
      logger.warn({ err: error }, "Health check could not reach the database");
      res.status(503).json({ status: "error", database: "unavailable" });
    }
  }));

  router.get("/workspaces", asyncHandler(async (_req, res) => {
    const workspaces = await db.workspace.findMany({
      orderBy: { updatedAt: "desc" },
      include: { _count: { select: { nodes: true, connections: true } } },
    });
    res.json({ workspaces });
  }));

  router.post("/workspaces", asyncHandler(async (req, res) => {
    const input = requestBody(req, workspaceCreateSchema);
    const workspace = await db.workspace.create({ data: input });
    res.status(201).json({ workspace });
  }));

  router.get("/workspaces/:id", asyncHandler(async (req, res) => {
    const workspace = await db.workspace.findUnique({
      where: { id: req.params.id },
      include: {
        nodes: { orderBy: { orderIndex: "asc" } },
        connections: true,
      },
    });
    if (!workspace) throw new AppError(404, "Workspace not found");
    res.json({ workspace });
  }));

  router.patch("/workspaces/:id", asyncHandler(async (req, res) => {
    const input = requestBody(req, workspacePatchSchema);
    const workspace = await db.workspace.update({ where: { id: req.params.id }, data: input });
    res.json({ workspace });
  }));

  router.delete("/workspaces/:id", asyncHandler(async (req, res) => {
    await db.workspace.delete({ where: { id: req.params.id } });
    res.status(204).send();
  }));

  router.get("/workspaces/:id/nodes", asyncHandler(async (req, res) => {
    const nodes = await db.spatialNode.findMany({
      where: { workspaceId: req.params.id },
      orderBy: { orderIndex: "asc" },
    });
    res.json({ nodes });
  }));

  router.post("/workspaces/:id/nodes", asyncHandler(async (req, res) => {
    const input = requestBody(req, nodeCreateSchema);
    const node = await db.spatialNode.create({
      data: { workspaceId: req.params.id, ...input },
    });
    res.status(201).json({ node });
  }));

  router.patch("/nodes/:nodeId", asyncHandler(async (req, res) => {
    const input = requestBody(req, nodePatchSchema);
    const node = await db.spatialNode.update({ where: { id: req.params.nodeId }, data: input });
    res.json({ node });
  }));

  router.delete("/nodes/:nodeId", asyncHandler(async (req, res) => {
    await db.spatialNode.delete({ where: { id: req.params.nodeId } });
    res.status(204).send();
  }));

  router.post("/nodes/batch-update", asyncHandler(async (req, res) => {
    const { nodes } = requestBody(req, batchUpdateSchema);
    const ids = nodes.map((node) => node.id);
    const existing = await db.spatialNode.findMany({ where: { id: { in: ids } }, select: { id: true } });
    if (existing.length !== new Set(ids).size) throw new AppError(404, "One or more nodes were not found");
    const updates = await db.$transaction(nodes.map(({ id, ...data }) =>
      db.spatialNode.update({ where: { id }, data }),
    ));
    res.json({ nodes: updates });
  }));

  router.post("/workspaces/:id/connections", asyncHandler(async (req, res) => {
    const input = requestBody(req, connectionCreateSchema);
    const [source, target] = await Promise.all([
      db.spatialNode.findFirst({ where: { id: input.sourceNodeId, workspaceId: req.params.id } }),
      db.spatialNode.findFirst({ where: { id: input.targetNodeId, workspaceId: req.params.id } }),
    ]);
    if (!source || !target) throw new AppError(404, "Both connection nodes must belong to this workspace");
    const connection = await db.nodeConnection.create({ data: { workspaceId: req.params.id, ...input } });
    res.status(201).json({ connection });
  }));

  router.delete("/workspaces/:id/connections", asyncHandler(async (req, res) => {
    const connectionId = parseConnectionId(req.query.connectionId);
    const result = await db.nodeConnection.deleteMany({
      where: { id: connectionId, workspaceId: req.params.id },
    });
    if (result.count === 0) throw new AppError(404, "Connection not found");
    res.status(204).send();
  }));

  router.post("/workspaces/:id/offload/lecture", asyncHandler(async (req, res) => {
    const input = requestBody(req, lectureSchema);
    const result = await offloading.transformLecture(req.params.id, input.text, input.useLlm);
    res.status(201).json(result);
  }));

  router.post("/workspaces/:id/offload/schedule", asyncHandler(async (req, res) => {
    const input = requestBody(req, scheduleSchema);
    const result = await offloading.transformSchedule(req.params.id, input.text, input.blocks);
    res.status(201).json(result);
  }));

  router.post("/workspaces/:id/voice/command", asyncHandler(async (req, res) => {
    const { text } = requestBody(req, commandSchema);
    const action = speech.parseCommand(text);
    res.json({ action });
  }));

  router.post("/workspaces/:id/voice/dictate", asyncHandler(async (req, res) => {
    const input = requestBody(req, dictateSchema);
    const node = await speech.dictate(req.params.id, input.text, input.title);
    res.status(201).json({ node });
  }));

  router.post("/narrator/prepare", asyncHandler(async (req, res) => {
    const input = requestBody(req, narratorSchema);
    const preferences = await db.userPreferences.findUnique({ where: { id: "default" } });
    const result = await speech.prepareNarration(input.nodeIds, input.rate ?? preferences?.narratorRate ?? 1);
    res.json(result);
  }));

  router.get("/workspaces/:id/biometrics", asyncHandler(async (req, res) => {
    const limit = parseLimit(req.query.limit);
    res.json(await biometrics.list(req.params.id, limit));
  }));

  router.post("/workspaces/:id/biometrics", asyncHandler(async (req, res) => {
    const input = requestBody(req, biometricSchema);
    res.status(201).json(await biometrics.record(req.params.id, input));
  }));

  router.post("/workspaces/:id/telemetry", asyncHandler(async (req, res) => {
    const input = requestBody(req, telemetrySchema);
    const result = await telemetry.record(req.params.id, input);
    res.status(201).json(result);
  }));

  router.post("/workspaces/:id/sessions/checkpoint", asyncHandler(async (req, res) => {
    const { mode } = requestBody(req, checkpointSchema);
    const result = await db.$transaction(async (tx) => {
      const workspace = await tx.workspace.findUnique({ where: { id: req.params.id }, select: { id: true } });
      if (!workspace) throw new AppError(404, "Workspace not found");
      let session = await tx.studySession.findFirst({
        where: { workspaceId: req.params.id, endedAt: null },
        orderBy: { startedAt: "desc" },
      });
      if (!session) {
        session = await tx.studySession.create({
          data: { workspaceId: req.params.id, mode: mode ?? "brain_dump" },
        });
      }
      const [nodes, connections] = await Promise.all([
        tx.spatialNode.findMany({ where: { workspaceId: req.params.id }, orderBy: { orderIndex: "asc" } }),
        tx.nodeConnection.findMany({ where: { workspaceId: req.params.id } }),
      ]);
      let checkpoints: unknown;
      try {
        checkpoints = JSON.parse(session.checkpointsJson);
      } catch {
        throw new AppError(500, "Stored checkpoint data is invalid");
      }
      if (!Array.isArray(checkpoints)) throw new AppError(500, "Stored checkpoint data is invalid");
      const checkpoint = { createdAt: new Date().toISOString(), nodes, connections };
      checkpoints.push(checkpoint);
      session = await tx.studySession.update({
        where: { id: session.id },
        data: { checkpointsJson: JSON.stringify(checkpoints) },
      });
      return { sessionId: session.id, checkpointIndex: checkpoints.length - 1, checkpoint, mode: session.mode };
    });
    res.status(201).json(result);
  }));

  router.post("/workspaces/:id/sessions/restore", asyncHandler(async (req, res) => {
    const { sessionId, checkpointIndex } = requestBody(req, restoreSchema);
    const session = await db.studySession.findFirst({
      where: { id: sessionId, workspaceId: req.params.id },
    });
    if (!session) throw new AppError(404, "Study session not found");
    let checkpoints: unknown;
    try {
      checkpoints = JSON.parse(session.checkpointsJson);
    } catch {
      throw new AppError(500, "Stored checkpoint data is invalid");
    }
    if (!Array.isArray(checkpoints) || checkpointIndex >= checkpoints.length) {
      throw new AppError(404, "Checkpoint not found");
    }
    const parsedSnapshot = checkpointSnapshotSchema.safeParse(checkpoints[checkpointIndex]);
    if (!parsedSnapshot.success) throw new AppError(500, "Stored checkpoint data is invalid");
    const snapshot = parsedSnapshot.data;
    const nodeIds = new Set(snapshot.nodes.map((node) => node.id));
    if (snapshot.nodes.some((node) => node.workspaceId !== req.params.id) ||
        snapshot.connections.some((connection) =>
          connection.workspaceId !== req.params.id ||
          !nodeIds.has(connection.sourceNodeId) ||
          !nodeIds.has(connection.targetNodeId))) {
      throw new AppError(500, "Stored checkpoint data is invalid");
    }
    const result = await db.$transaction(async (tx) => {
      await tx.nodeConnection.deleteMany({ where: { workspaceId: req.params.id } });
      await tx.spatialNode.deleteMany({ where: { workspaceId: req.params.id } });
      for (const node of snapshot.nodes) {
        await tx.spatialNode.create({ data: node });
      }
      for (const connection of snapshot.connections) {
        await tx.nodeConnection.create({ data: connection });
      }
      return {
        restoredNodeCount: snapshot.nodes.length,
        restoredConnectionCount: snapshot.connections.length,
        checkpointIndex,
      };
    });
    res.json(result);
  }));

  router.get("/preferences", asyncHandler(async (_req, res) => {
    const preferences = await db.userPreferences.upsert({
      where: { id: "default" },
      create: { id: "default" },
      update: {},
    });
    res.json({ preferences });
  }));

  router.patch("/preferences", asyncHandler(async (req, res) => {
    const input = requestBody(req, preferencesPatchSchema);
    const preferences = await db.userPreferences.upsert({
      where: { id: "default" },
      create: { id: "default", ...input },
      update: input,
    });
    res.json({ preferences });
  }));

  return router;
}

function parseConnectionId(value: unknown): string {
  if (typeof value !== "string" || value.length < 1 || value.length > 64) {
    throw new AppError(400, "A connectionId query parameter is required");
  }
  return value;
}

function parseLimit(value: unknown): number {
  if (value === undefined) return 50;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw new AppError(400, "limit must be an integer between 1 and 200");
  }
  return limit;
}
