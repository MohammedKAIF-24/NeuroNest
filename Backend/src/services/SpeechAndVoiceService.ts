import type { PrismaClient } from "@prisma/client";
import { AppError } from "../errors";

export type VoiceAction =
  | { type: "create_card"; title: string; content: string }
  | { type: "summarize_workspace" }
  | { type: "slow_narrator" }
  | { type: "next_step" }
  | { type: "create_break_block"; durationMinutes: number }
  | { type: "set_energy"; energyLevel: "low" | "medium" | "high" }
  | { type: "checkpoint_session" }
  | { type: "unknown"; recognizedText: string };

export class SpeechAndVoiceService {
  constructor(private readonly db: PrismaClient) {}

  parseCommand(text: string): VoiceAction {
    const normalized = text.trim().replace(/\s+/g, " ");
    const lower = normalized.toLowerCase();

    const createCardMatch = normalized.match(/^(?:please\s+)?create card\b(?:\s+called)?(?::\s*|\s+)?(.*)$/i);
    if (createCardMatch) {
      const title = createCardMatch[1].trim() || "New idea";
      return { type: "create_card", title: title.slice(0, 120), content: "" };
    }
    if (/\b(?:summarize|summary of)\s+(?:(?:the|this)\s+)?(?:workspace|cluster)\b/.test(lower)) {
      return { type: "summarize_workspace" };
    }
    if (/^(?:take a|create a|add a|schedule a) break\b/.test(lower) ||
        /\b(create|add|schedule)\b.*\bbreak\b/.test(lower)) {
      const duration = lower.match(/(\d{1,3})\s*(?:minute|min)/);
      return { type: "create_break_block", durationMinutes: Math.min(Number(duration?.[1] ?? 5), 120) };
    }
    if (/\b(slow down|speak slower|slow the narrator)\b/.test(lower)) return { type: "slow_narrator" };
    if (/\b(next step|what should i do next)\b/.test(lower)) return { type: "next_step" };
    const energyMatch = lower.match(/\b(?:set|switch(?:\s+to)?)\s+(?:(?:the\s+)?energy\s+)?(low|medium|high)(?:\s+energy)?\b/);
    if (energyMatch) return { type: "set_energy", energyLevel: energyMatch[1] as "low" | "medium" | "high" };
    if (/\b(checkpoint|save)\b.*\b(session|progress)\b|\bcheckpoint session\b/.test(lower)) {
      return { type: "checkpoint_session" };
    }
    return { type: "unknown", recognizedText: normalized };
  }

  async dictate(workspaceId: string, text: string, title?: string) {
    const cleaned = text.replace(/\s+/g, " ").trim();
    const order = await this.db.spatialNode.aggregate({ where: { workspaceId }, _max: { orderIndex: true } });
    return this.db.spatialNode.create({
      data: {
        workspaceId,
        type: "voice_note",
        title: title ?? makeTitle(cleaned),
        content: cleaned,
        summary: cleaned.length > 120 ? `${cleaned.slice(0, 117)}...` : cleaned,
        x: 80 + ((order._max.orderIndex ?? -1) + 1) % 3 * 340,
        y: 80 + Math.floor(((order._max.orderIndex ?? -1) + 1) / 3) * 240,
        colorToken: "sky",
        energyLevel: "low",
        orderIndex: (order._max.orderIndex ?? -1) + 1,
      },
    });
  }

  async prepareNarration(nodeIds: string[], rate = 1) {
    const nodes = await this.db.spatialNode.findMany({
      where: { id: { in: nodeIds } },
      orderBy: { orderIndex: "asc" },
    });
    if (nodes.length !== nodeIds.length) throw new AppError(404, "One or more narration nodes were not found");
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const ordered = nodeIds.map((id) => byId.get(id)!);
    const segments = ordered.flatMap((node) => {
      const text = `${node.title}. ${node.summary || node.content}`.trim();
      return splitForNarration(text).map((segment, index) => ({
        nodeId: node.id,
        index,
        text: segment,
      }));
    });
    const words = segments.reduce((total, segment) => total + segment.text.split(/\s+/).length, 0);
    return { segments, estimatedDurationSeconds: Math.ceil(words / (150 * rate) * 60) };
  }
}

function makeTitle(text: string): string {
  const first = text.split(/[.!?]/)[0]?.trim() ?? "Voice note";
  return first.length > 80 ? `${first.slice(0, 77)}...` : first || "Voice note";
}

function splitForNarration(text: string): string[] {
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    const words = sentence.split(/\s+/);
    for (const word of words) {
      if (current && `${current} ${word}`.length > 240) {
        chunks.push(current);
        current = word;
      } else {
        current = current ? `${current} ${word}` : word;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
