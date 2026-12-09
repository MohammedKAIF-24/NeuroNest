import type { PrismaClient, SpatialNode, NodeConnection } from "@prisma/client";
import { config } from "../config";
import { AppError } from "../errors";
import { logger } from "../logger";

type DraftNode = {
  type: "lecture_chunk" | "concept" | "task_microstep" | "schedule_block";
  title: string;
  content: string;
  summary: string;
  x: number;
  y: number;
  width: number;
  height: number;
  colorToken: string;
  energyLevel: "low" | "medium" | "high";
  orderIndex: number;
};

type LecturePlan = {
  nodes: Array<Pick<DraftNode, "type" | "title" | "content" | "summary">>;
  links: Array<{ sourceIndex: number; targetIndex: number; relationLabel: string }>;
};

type ScheduleBlock = {
  title: string;
  start?: string;
  end?: string;
  durationMinutes?: number;
  energyLevel?: "low" | "medium" | "high";
};

const lecturePlanSchema = {
  parse(value: unknown): LecturePlan {
    if (!value || typeof value !== "object") throw new Error("Plan is not an object");
    const plan = value as Record<string, unknown>;
    if (!Array.isArray(plan.nodes) || !Array.isArray(plan.links) || plan.nodes.length < 1 || plan.nodes.length > 40) {
      throw new Error("Plan has invalid node or link arrays");
    }
    const allowed = new Set(["lecture_chunk", "concept", "task_microstep"]);
    const nodes = plan.nodes.map((item) => {
      if (!item || typeof item !== "object") throw new Error("Invalid node");
      const node = item as Record<string, unknown>;
      if (!allowed.has(String(node.type)) || typeof node.title !== "string" ||
          typeof node.content !== "string" || typeof node.summary !== "string") {
        throw new Error("Invalid node fields");
      }
      return {
        type: node.type as LecturePlan["nodes"][number]["type"],
        title: node.title.slice(0, 300),
        content: node.content.slice(0, 20000),
        summary: node.summary.slice(0, 1000),
      };
    });
    const links = plan.links.map((item) => {
      if (!item || typeof item !== "object") throw new Error("Invalid link");
      const link = item as Record<string, unknown>;
      if (!Number.isInteger(link.sourceIndex) || !Number.isInteger(link.targetIndex) ||
          Number(link.sourceIndex) < 0 || Number(link.targetIndex) < 0 ||
          Number(link.sourceIndex) >= nodes.length || Number(link.targetIndex) >= nodes.length ||
          typeof link.relationLabel !== "string") throw new Error("Invalid link fields");
      return {
        sourceIndex: Number(link.sourceIndex),
        targetIndex: Number(link.targetIndex),
        relationLabel: link.relationLabel.slice(0, 120),
      };
    });
    return { nodes, links };
  },
};

export class OffloadingService {
  constructor(private readonly db: PrismaClient) {}

  async transformLecture(workspaceId: string, text: string, useLlm: boolean) {
    let plan: LecturePlan;
    let source: "llm" | "deterministic" = "deterministic";
    let fallbackReason: string | undefined;

    if (useLlm && config.openAiApiKey) {
      try {
        plan = await this.requestLlmPlan(text);
        source = "llm";
      } catch (error) {
        fallbackReason = error instanceof Error ? error.message : "Unknown LLM error";
        logger.warn({ err: error }, "LLM lecture transformation failed; using offline parser");
        plan = this.deterministicLecturePlan(text);
      }
    } else {
      plan = this.deterministicLecturePlan(text);
    }

    const drafts = this.positionLecturePlan(plan);
    const result = await this.db.$transaction(async (tx) => {
      const existing = await tx.spatialNode.aggregate({
        where: { workspaceId },
        _max: { orderIndex: true },
      });
      const startIndex = (existing._max.orderIndex ?? -1) + 1;
      const nodes: SpatialNode[] = [];
      for (const [index, draft] of drafts.entries()) {
        nodes.push(await tx.spatialNode.create({
          data: { workspaceId, ...draft, orderIndex: startIndex + index },
        }));
      }
      const connections: NodeConnection[] = [];
      for (const link of plan.links) {
        if (link.sourceIndex === link.targetIndex) continue;
        connections.push(await tx.nodeConnection.create({
          data: {
            workspaceId,
            sourceNodeId: nodes[link.sourceIndex].id,
            targetNodeId: nodes[link.targetIndex].id,
            relationLabel: link.relationLabel,
          },
        }));
      }
      return { nodes, connections };
    });
    return { ...result, source, ...(fallbackReason ? { fallbackReason } : {}) };
  }

  async transformSchedule(
    workspaceId: string,
    text?: string,
    blocks?: ScheduleBlock[],
  ) {
    const parsed = blocks?.length ? blocks : this.parseScheduleText(text ?? "");
    if (parsed.length === 0) throw new AppError(400, "No schedule blocks could be identified");

    const drafts: DraftNode[] = [];
    parsed.forEach((block, index) => {
      const energy = block.energyLevel ?? inferEnergy(block.title);
      const timing = [block.start, block.end].filter(Boolean).join("–");
      const duration = block.durationMinutes ? ` (${block.durationMinutes} minutes)` : "";
      drafts.push({
        type: "schedule_block",
        title: block.title,
        content: [timing, duration, "Flexible block: move, shorten, or pause as needed."].filter(Boolean).join(" "),
        summary: `${energy} energy${timing ? ` · ${timing}` : ""}`,
        x: 80 + (index % 3) * 340,
        y: 80 + Math.floor(index / 3) * 240,
        width: 280,
        height: 170,
        colorToken: energyColor(energy),
        energyLevel: energy,
        orderIndex: index,
      });
      if ((index + 1) % 2 === 0 && index < parsed.length - 1) {
        drafts.push({
          type: "schedule_block",
          title: "Optional 5-minute buffer",
          content: "A flexible transition break. Skip, extend, or use it for water and a reset.",
          summary: "Optional buffer",
          x: 80 + (drafts.length % 3) * 340,
          y: 80 + Math.floor(drafts.length / 3) * 240,
          width: 280,
          height: 150,
          colorToken: "mint",
          energyLevel: "low",
          orderIndex: drafts.length,
        });
      }
    });

    const existing = await this.db.spatialNode.aggregate({ where: { workspaceId }, _max: { orderIndex: true } });
    const startIndex = (existing._max.orderIndex ?? -1) + 1;
    const nodes = await Promise.all(drafts.map((draft, index) =>
      this.db.spatialNode.create({ data: { workspaceId, ...draft, orderIndex: startIndex + index } }),
    ));
    return {
      nodes,
      recommendations: [
        "Treat these blocks as flexible anchors, not deadlines.",
        "An optional five-minute buffer has been placed between pairs of activities.",
        "Adjust the energy labels to match how each activity feels today.",
      ],
    };
  }

  private deterministicLecturePlan(text: string): LecturePlan {
    const units = text
      .replace(/\r/g, "")
      .split(/\n+|(?<=[.!?])\s+/)
      .map((part) => part.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
      .filter((part) => part.length > 12);

    const sourceUnits = units.length ? units : [text.trim()];
    const chunks: string[] = [];
    for (let index = 0; index < sourceUnits.length; index += 2) {
      chunks.push(sourceUnits.slice(index, index + 2).join(" "));
    }

    const nodes: LecturePlan["nodes"] = chunks.map((content, index) => ({
      type: "lecture_chunk",
      title: `Lecture idea ${index + 1}`,
      content,
      summary: summarize(content),
    }));
    const terms = extractConcepts(text);
    for (const [index, term] of terms.slice(0, 8).entries()) {
      nodes.push({
        type: "concept",
        title: term,
        content: `Key term from the lecture: ${term}`,
        summary: `Review how ${term} connects to the lecture ideas.`,
      });
    }
    const action = sourceUnits.find((unit) => /\b(try|practice|review|compare|calculate|write|read|identify|explain|create|solve)\b/i.test(unit));
    if (action) {
      nodes.push({
        type: "task_microstep",
        title: "One small next step",
        content: action,
        summary: summarize(action),
      });
    }

    const links: LecturePlan["links"] = [];
    for (let index = 0; index < chunks.length - 1; index++) {
      links.push({ sourceIndex: index, targetIndex: index + 1, relationLabel: "builds on" });
    }
    for (let index = chunks.length; index < nodes.length; index++) {
      links.push({ sourceIndex: 0, targetIndex: index, relationLabel: "related idea" });
    }
    return { nodes, links };
  }

  private async requestLlmPlan(text: string): Promise<LecturePlan> {
    const response = await fetch(`${config.openAiBaseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.openAiApiKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        model: config.openAiModel,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: 'Turn lecture notes into JSON with "nodes" (type, title, content, summary; type lecture_chunk, concept, or task_microstep) and "links" (sourceIndex, targetIndex, relationLabel). Keep it supportive and concise.',
          },
          { role: "user", content: text },
        ],
      }),
    });
    if (!response.ok) throw new Error(`LLM endpoint returned HTTP ${response.status}`);
    const payload = await response.json() as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) throw new Error("LLM response did not contain a plan");
    return lecturePlanSchema.parse(JSON.parse(content));
  }

  private positionLecturePlan(plan: LecturePlan): DraftNode[] {
    return plan.nodes.map((node, index) => ({
      ...node,
      x: 80 + (index % 3) * 340,
      y: 80 + Math.floor(index / 3) * 240,
      width: 280,
      height: 180,
      colorToken: node.type === "concept" ? "sky" : node.type === "task_microstep" ? "peach" : "lavender",
      energyLevel: node.type === "task_microstep" ? "low" : "medium",
      orderIndex: index,
    }));
  }

  private parseScheduleText(text: string): ScheduleBlock[] {
    return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
      const match = line.match(/^\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:-|–|to)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*[:,-]?\s*(.*)$/i);
      return match
        ? { start: match[1].trim(), end: match[2].trim(), title: match[3].trim() || "Study block" }
        : { title: line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "") };
    }).filter((block) => block.title.length > 0);
  }
}

function summarize(text: string): string {
  const sentence = text.split(/(?<=[.!?])\s+/)[0] ?? text;
  return sentence.length > 120 ? `${sentence.slice(0, 117).trimEnd()}...` : sentence;
}

function extractConcepts(text: string): string[] {
  const candidates = text.match(/\b[A-Za-z][A-Za-z-]{3,}\b/g) ?? [];
  const stop = new Set(["this", "that", "with", "from", "when", "where", "which", "their", "there", "about", "these", "those", "because", "through", "lecture", "students", "example"]);
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    const term = candidate.toLowerCase();
    if (!stop.has(term)) counts.set(term, (counts.get(term) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 4)
    .map(([term]) => term.charAt(0).toUpperCase() + term.slice(1));
}

function inferEnergy(title: string): "low" | "medium" | "high" {
  if (/\b(break|rest|review|organize|plan|listen|read|light|recap)\b/i.test(title)) return "low";
  if (/\b(exam|presentation|problem|practice|write|project|lab|test|deadline)\b/i.test(title)) return "high";
  return "medium";
}

function energyColor(energy: "low" | "medium" | "high"): string {
  return energy === "low" ? "mint" : energy === "high" ? "peach" : "lavender";
}
