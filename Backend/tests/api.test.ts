import { afterAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { prisma } from "../src/db";

const app = createApp(prisma);

async function makeWorkspace() {
  const response = await request(app).post("/api/v1/workspaces").send({ title: "Test workspace" });
  expect(response.status).toBe(201);
  return response.body.workspace as { id: string };
}

beforeEach(async () => {
  await prisma.telemetryEvent.deleteMany();
  await prisma.biometricReading.deleteMany();
  await prisma.nodeConnection.deleteMany();
  await prisma.spatialNode.deleteMany();
  await prisma.studySession.deleteMany();
  await prisma.workspace.deleteMany();
  await prisma.userPreferences.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("workspace and spatial node API", () => {
  it("creates, reads, updates, and deletes a workspace", async () => {
    const created = await request(app).post("/api/v1/workspaces")
      .send({ title: "Study space", lowStimulationMode: true });
    expect(created.status).toBe(201);
    expect(created.body.workspace.lowStimulationMode).toBe(true);

    const id = created.body.workspace.id as string;
    expect((await request(app).get(`/api/v1/workspaces/${id}`)).status).toBe(200);
    expect((await request(app).patch(`/api/v1/workspaces/${id}`).send({ title: "Updated" })).body.workspace.title)
      .toBe("Updated");
    expect((await request(app).delete(`/api/v1/workspaces/${id}`)).status).toBe(204);
  });

  it("validates node input and batch-updates canvas positions", async () => {
    const workspace = await makeWorkspace();
    const invalid = await request(app).post(`/api/v1/workspaces/${workspace.id}/nodes`)
      .send({ type: "unknown", title: "" });
    expect(invalid.status).toBe(400);

    const created = await request(app).post(`/api/v1/workspaces/${workspace.id}/nodes`)
      .send({ type: "concept", title: "Working memory" });
    const moved = await request(app).post("/api/v1/nodes/batch-update")
      .send({ nodes: [{ id: created.body.node.id, x: 400, y: 200 }] });
    expect(moved.status).toBe(200);
    expect(moved.body.nodes[0]).toMatchObject({ x: 400, y: 200 });
  });
});

describe("offloading and voice services", () => {
  it("turns lecture notes into positioned, connected nodes without an LLM", async () => {
    const workspace = await makeWorkspace();
    const response = await request(app).post(`/api/v1/workspaces/${workspace.id}/offload/lecture`)
      .send({
        useLlm: false,
        text: "Working memory holds information temporarily. Its capacity is limited.\nChunking groups ideas into meaningful units. This can reduce recall effort.\nRetrieval practice asks you to recall information. Spaced practice revisits it over time.\nTry reviewing one concept and write a short summary.",
      });
    expect(response.status).toBe(201);
    expect(response.body.source).toBe("deterministic");
    expect(response.body.nodes.length).toBeGreaterThanOrEqual(6);
    expect(response.body.nodes.every((node: { x: number; y: number }) =>
      Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(true);
    expect(response.body.connections.length).toBeGreaterThan(0);
  });

  it("transforms schedule blocks and inserts optional buffers", async () => {
    const workspace = await makeWorkspace();
    const response = await request(app).post(`/api/v1/workspaces/${workspace.id}/offload/schedule`)
      .send({ text: "09:00-10:00 Study for exam\n10:15-10:30 Take a break\n11:00-11:30 Review notes" });
    expect(response.status).toBe(201);
    expect(response.body.nodes.some((node: { title: string }) => node.title.includes("buffer"))).toBe(true);
    expect(response.body.nodes.some((node: { energyLevel: string }) => node.energyLevel === "high")).toBe(true);
  });

  it("returns structured voice command actions and saves dictated notes", async () => {
    const workspace = await makeWorkspace();
    const newCard = await request(app).post(`/api/v1/workspaces/${workspace.id}/voice/command`)
      .send({ text: "create card" });
    expect(newCard.body.action).toEqual({ type: "create_card", title: "New idea", content: "" });
    const takeBreak = await request(app).post(`/api/v1/workspaces/${workspace.id}/voice/command`)
      .send({ text: "take a break" });
    expect(takeBreak.body.action).toEqual({ type: "create_break_block", durationMinutes: 5 });
    const slowNarrator = await request(app).post(`/api/v1/workspaces/${workspace.id}/voice/command`)
      .send({ text: "slow down narrator" });
    expect(slowNarrator.body.action).toEqual({ type: "slow_narrator" });
    const nextStep = await request(app).post(`/api/v1/workspaces/${workspace.id}/voice/command`)
      .send({ text: "what should I do next" });
    expect(nextStep.body.action).toEqual({ type: "next_step" });

    const command = await request(app).post(`/api/v1/workspaces/${workspace.id}/voice/command`)
      .send({ text: "create break block for 10 minutes" });
    expect(command.body.action).toEqual({ type: "create_break_block", durationMinutes: 10 });

    const dictated = await request(app).post(`/api/v1/workspaces/${workspace.id}/voice/dictate`)
      .send({ text: "Remember to revisit the retrieval practice notes." });
    expect(dictated.status).toBe(201);
    expect(dictated.body.node.type).toBe("voice_note");
  });
});

describe("accessibility preferences", () => {
  it("persists typography, palette, and narrator highlighting choices", async () => {
    const updated = await request(app).patch("/api/v1/preferences").send({
      sensoryPalette: "warm",
      fontScale: 1.15,
      fontFamily: "humanist",
      lineSpacing: 1.9,
      letterSpacing: 0.6,
      dyslexiaFriendly: true,
      narratorHighlight: false,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.preferences).toMatchObject({
      sensoryPalette: "warm",
      fontScale: 1.15,
      fontFamily: "humanist",
      lineSpacing: 1.9,
      letterSpacing: 0.6,
      dyslexiaFriendly: true,
      narratorHighlight: false,
    });

    const loaded = await request(app).get("/api/v1/preferences");
    expect(loaded.body.preferences).toMatchObject({
      fontFamily: "humanist",
      lineSpacing: 1.9,
      letterSpacing: 0.6,
      dyslexiaFriendly: true,
      narratorHighlight: false,
    });
    const invalid = await request(app).patch("/api/v1/preferences").send({ fontFamily: "unknown" });
    expect(invalid.status).toBe(400);
  });
});

describe("adaptive support, telemetry, and checkpoints", () => {
  it("suggests gentle support when high load persists", async () => {
    const workspace = await makeWorkspace();
    await request(app).post(`/api/v1/workspaces/${workspace.id}/biometrics`)
      .send({ cognitiveLoadLevel: "high_load", source: "simulated" });
    const response = await request(app).post(`/api/v1/workspaces/${workspace.id}/biometrics`)
      .send({ cognitiveLoadLevel: "high_load", source: "simulated" });
    expect(response.status).toBe(201);
    expect(response.body.recommendations.map((item: { type: string }) => item.type))
      .toContain("micro_steps");
    expect(response.body.recommendations.every((item: { message: string }) =>
      !/must|failure|punish/i.test(item.message))).toBe(true);
  });

  it("rejects raw camera data and restores a saved canvas checkpoint", async () => {
    const workspace = await makeWorkspace();
    const created = await request(app).post(`/api/v1/workspaces/${workspace.id}/nodes`)
      .send({ type: "concept", title: "Original card", x: 10, y: 20 });
    const related = await request(app).post(`/api/v1/workspaces/${workspace.id}/nodes`)
      .send({ type: "concept", title: "Related card", x: 60, y: 80 });
    const connection = await request(app).post(`/api/v1/workspaces/${workspace.id}/connections`)
      .send({ sourceNodeId: created.body.node.id, targetNodeId: related.body.node.id, relationLabel: "builds on" });
    expect(connection.status).toBe(201);
    const checkpoint = await request(app).post(`/api/v1/workspaces/${workspace.id}/sessions/checkpoint`).send({});
    expect(checkpoint.status).toBe(201);

    await request(app).patch(`/api/v1/nodes/${created.body.node.id}`).send({ title: "Changed card" });
    await request(app).delete(`/api/v1/nodes/${related.body.node.id}`);
    const restore = await request(app).post(`/api/v1/workspaces/${workspace.id}/sessions/restore`)
      .send({ sessionId: checkpoint.body.sessionId, checkpointIndex: 0 });
    expect(restore.status).toBe(200);
    const nodes = await request(app).get(`/api/v1/workspaces/${workspace.id}/nodes`);
    expect(nodes.body.nodes).toHaveLength(2);
    expect(nodes.body.nodes[0]).toMatchObject({ title: "Original card", x: 10, y: 20 });
    const restoredWorkspace = await request(app).get(`/api/v1/workspaces/${workspace.id}`);
    expect(restoredWorkspace.body.workspace.connections).toHaveLength(1);

    const unsafe = await request(app).post(`/api/v1/workspaces/${workspace.id}/telemetry`)
      .send({ modality: "camera_tracking", eventType: "focused", payload: { frame: "raw-video" } });
    expect(unsafe.status).toBe(400);
  });
});
