import type { PrismaClient } from "@prisma/client";

type TelemetryInput =
  | { modality: "camera_tracking"; eventType: "focused" | "looking_away" | "fatigue_detected"; payload: Record<string, unknown> }
  | { modality: "touchpad_gesture"; eventType: "swipe" | "pinch" | "long_press" | "drag" | "undo" | "unknown"; payload: Record<string, unknown> }
  | { modality: "voice_command" | "speech_to_text" | "narrator"; eventType: string; payload: Record<string, unknown> };

export class CameraAndGestureTelemetryService {
  constructor(private readonly db: PrismaClient) {}

  async record(workspaceId: string, input: TelemetryInput) {
    const event = await this.db.telemetryEvent.create({
      data: {
        workspaceId,
        modality: input.modality,
        eventType: input.eventType,
        payloadJson: JSON.stringify(input.payload),
      },
    });
    let pacingHint: string | null = null;
    if (input.modality === "camera_tracking" && input.eventType === "fatigue_detected") {
      pacingHint = "A short pause or a change of activity may help; follow what feels right for you.";
    } else if (input.modality === "camera_tracking" && input.eventType === "looking_away") {
      const since = new Date(Date.now() - 15 * 60 * 1000);
      const recent = await this.db.telemetryEvent.count({
        where: { workspaceId, modality: "camera_tracking", eventType: "looking_away", createdAt: { gte: since } },
      });
      if (recent >= 3) pacingHint = "A gentle check-in: would a screen break or a quieter view feel helpful?";
    } else if (input.modality === "touchpad_gesture" && input.eventType === "long_press") {
      pacingHint = "You can pause or adjust the pace whenever you need.";
    }
    return { event, pacingHint };
  }
}
