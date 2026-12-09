import type { PrismaClient } from "@prisma/client";

export class BiometricsAndAdaptiveService {
  constructor(private readonly db: PrismaClient) {}

  async record(workspaceId: string, input: {
    source: "wearable_ble" | "simulated" | "self_report";
    heartRate?: number;
    hrv?: number;
    stressScore?: number;
    cognitiveLoadLevel: "calm" | "focused" | "high_load" | "low_energy";
    recordedAt?: Date;
  }) {
    const reading = await this.db.biometricReading.create({
      data: { workspaceId, ...input },
    });
    const recent = await this.db.biometricReading.findMany({
      where: { workspaceId, recordedAt: { gte: new Date(Date.now() - 30 * 60 * 1000) } },
      orderBy: { recordedAt: "desc" },
      take: 10,
    });
    return { reading, recommendations: recommendationsFor(recent.map((item) => item.cognitiveLoadLevel)) };
  }

  async list(workspaceId: string, limit = 50) {
    const readings = await this.db.biometricReading.findMany({
      where: { workspaceId },
      orderBy: { recordedAt: "desc" },
      take: limit,
    });
    return { readings, recommendations: recommendationsFor(readings.map((item) => item.cognitiveLoadLevel)) };
  }
}

function recommendationsFor(levels: Array<"calm" | "focused" | "high_load" | "low_energy">) {
  const highLoadCount = levels.filter((level) => level === "high_load").length;
  const lowEnergyCount = levels.filter((level) => level === "low_energy").length;
  const recommendations: Array<{ type: string; message: string }> = [];
  if (highLoadCount >= 2) {
    recommendations.push({
      type: "micro_steps",
      message: "There may be a lot to hold right now. Breaking the next task into smaller steps could help.",
    });
    recommendations.push({
      type: "sensory_reset",
      message: "A five-minute sensory reset is available if that feels useful; there is no need to push through.",
    });
    recommendations.push({
      type: "visual_density",
      message: "You could reduce visual density or focus on one card at a time.",
    });
  } else if (highLoadCount === 1) {
    recommendations.push({
      type: "gentle_pacing",
      message: "Consider a small pause or a single manageable next step if that would feel supportive.",
    });
  }
  if (lowEnergyCount >= 2) {
    recommendations.push({
      type: "low_energy",
      message: "A lower-energy task or a short rest might fit your current pace.",
    });
  }
  return recommendations;
}
