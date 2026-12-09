import { prisma } from "../src/db";
import { OffloadingService } from "../src/services/OffloadingService";

async function seed() {
  const workspaceId = "demo-workspace";
  await prisma.$transaction([
    prisma.telemetryEvent.deleteMany({ where: { workspaceId } }),
    prisma.biometricReading.deleteMany({ where: { workspaceId } }),
    prisma.nodeConnection.deleteMany({ where: { workspaceId } }),
    prisma.spatialNode.deleteMany({ where: { workspaceId } }),
    prisma.studySession.deleteMany({ where: { workspaceId } }),
  ]);
  const workspace = await prisma.workspace.upsert({
    where: { id: workspaceId },
    create: {
      id: workspaceId,
      title: "My Study Playground",
      description: "A calm space for notes, plans, and small next steps.",
      themePreset: "soft",
      lowStimulationMode: true,
    },
    update: {
      title: "My Study Playground",
      description: "A calm space for notes, plans, and small next steps.",
      themePreset: "soft",
      lowStimulationMode: true,
    },
  });

  const offloading = new OffloadingService(prisma);
  const lecture = await offloading.transformLecture(
    workspace.id,
    [
      "Working memory holds information temporarily while we use it. It has a limited capacity, and distractions can make it harder to keep details active.",
      "Chunking groups related information into meaningful units. This reduces the number of separate pieces we need to remember at once.",
      "Retrieval practice means recalling an idea from memory rather than rereading it. Try reviewing one idea and writing a short summary.",
    ].join("\n"),
    false,
  );
  if (lecture.nodes.length < 6 || lecture.nodes.length > 8) {
    throw new Error(`Seed lecture should produce 6-8 nodes; got ${lecture.nodes.length}`);
  }

  await offloading.transformSchedule(workspace.id, undefined, [
    { title: "Review lecture notes", start: "09:00", end: "09:30", durationMinutes: 30, energyLevel: "low" },
    { title: "Practice problems", start: "10:00", end: "10:45", durationMinutes: 45, energyLevel: "high" },
    { title: "Short topic recap", start: "11:15", end: "11:35", durationMinutes: 20, energyLevel: "medium" },
    { title: "Plan the next study session", start: "13:00", end: "13:15", durationMinutes: 15, energyLevel: "low" },
  ]);

  await prisma.userPreferences.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      narratorRate: 0.9,
      narratorPitch: 1,
      narratorVoice: "default",
      voiceCommandsEnabled: true,
      cameraMode: "off",
      biometricsMode: "off",
      gestureSensitivity: 0.4,
      sensoryPalette: "soft",
      fontScale: 1.1,
    },
    update: {},
  });

  await prisma.biometricReading.createMany({
    data: [
      { workspaceId, source: "self_report", cognitiveLoadLevel: "calm" },
      { workspaceId, source: "simulated", heartRate: 76, hrv: 48, stressScore: 24, cognitiveLoadLevel: "focused" },
      { workspaceId, source: "self_report", cognitiveLoadLevel: "low_energy" },
    ],
  });
  console.info(`Seeded workspace ${workspace.id} with ${lecture.nodes.length} lecture cards.`);
}

seed()
  .catch((error: unknown) => {
    console.error("Database seed failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
