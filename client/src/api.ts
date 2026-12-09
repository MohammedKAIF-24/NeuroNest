import { supabase } from "./supabase";
import type {
  Checkpoint, CognitiveLoad, EnergyLevel, NodeConnection, NodeStatus, NodeType, Preferences, SpatialNode, Workspace,
} from "./types";

const profileStorageKey = "intellectual-playground.profile";
const defaultPreferences: Preferences = {
  narratorRate: 0.95,
  narratorPitch: 1,
  narratorVoice: "default",
  narratorHighlight: true,
  fontFamily: "system",
  lineSpacing: 1.65,
  letterSpacing: 0,
  dyslexiaFriendly: false,
  voiceCommandsEnabled: true,
  cameraMode: "off",
  biometricsMode: "off",
  gestureSensitivity: 0.5,
  sensoryPalette: "soft",
  fontScale: 1,
};

type JsonRecord = Record<string, unknown>;

function getProfileId(): string {
  const existing = window.localStorage.getItem(profileStorageKey);
  if (existing) return existing;
  const id = crypto.randomUUID();
  window.localStorage.setItem(profileStorageKey, id);
  return id;
}

function toDatabase(record: object): JsonRecord {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [
      key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
      value,
    ]),
  );
}

function fromDatabase<T>(record: JsonRecord): T {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [
      key.replace(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase()),
      value,
    ]),
  ) as T;
}

function apiError(error: unknown): Error {
  if (error instanceof Error) return error;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return new Error(error.message);
  }
  return new Error("The Supabase request could not be completed.");
}

function checkError(error: unknown): void {
  if (error) throw apiError(error);
}

function requiredData<T>(data: T | null, error: unknown, message: string): T {
  checkError(error);
  if (data === null) throw new Error(message);
  return data;
}

function parseBody(options: RequestInit): JsonRecord {
  if (options.body === undefined) return {};
  if (typeof options.body !== "string") throw new Error("The request body must be JSON text.");
  let value: unknown;
  try {
    value = JSON.parse(options.body);
  } catch {
    throw new Error("The request body contains invalid JSON.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The request body must be a JSON object.");
  }
  return value as JsonRecord;
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required.`);
  return value.trim();
}

function currentTime(): string {
  return new Date().toISOString();
}

function newId(): string {
  return crypto.randomUUID();
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  try {
    const profileId = getProfileId();
    const url = new URL(path, "https://intellectual-playground.invalid");
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    const method = (options.method ?? "GET").toUpperCase();
    const body = parseBody(options);
    return await dispatch(profileId, parts, url, method, body) as T;
  } catch (error) {
    throw apiError(error);
  }
}

export function post<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, { method: "POST", body: JSON.stringify(body) });
}

export function patch<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, { method: "PATCH", body: JSON.stringify(body) });
}

async function dispatch(
  profileId: string,
  parts: string[],
  url: URL,
  method: string,
  body: JsonRecord,
): Promise<unknown> {
  if (parts[0] === "preferences" && parts.length === 1) {
    if (method === "GET") return { preferences: await readPreferences(profileId) };
    if (method === "PATCH") return { preferences: await savePreferences(profileId, body) };
  }

  if (parts[0] === "workspaces" && parts.length === 1 && method === "GET") {
    const { data, error } = await supabase.from("workspaces")
      .select("*")
      .eq("profile_id", profileId)
      .order("updated_at", { ascending: false });
    const rows = requiredData(data, error, "Could not load workspaces.");
    return { workspaces: rows.map((row) => fromDatabase<Workspace>(row)) };
  }
  if (parts[0] === "workspaces" && parts.length === 1 && method === "POST") {
    return { workspace: await createWorkspace(profileId, body) };
  }
  if (parts[0] === "workspaces" && parts.length >= 2) {
    const workspaceId = parts[1];
    if (!workspaceId) throw new Error("Workspace id is required.");
    if (parts.length === 2) {
      if (method === "GET") return { workspace: await loadWorkspace(profileId, workspaceId) };
      if (method === "PATCH") return { workspace: await updateWorkspace(profileId, workspaceId, body) };
      if (method === "DELETE") {
        await deleteWorkspace(profileId, workspaceId);
        return undefined;
      }
    }
    if (parts[2] === "nodes" && parts.length === 3) {
      if (method === "GET") return { nodes: await listNodes(profileId, workspaceId) };
      if (method === "POST") return { node: await createNode(profileId, workspaceId, body) };
    }
    if (parts[2] === "connections" && parts.length === 3) {
      if (method === "POST") return { connection: await createConnection(profileId, workspaceId, body) };
      if (method === "DELETE") {
        await removeConnection(profileId, workspaceId, url.searchParams.get("connectionId"));
        return undefined;
      }
    }
    if (parts[2] === "offload" && parts[3] === "lecture" && method === "POST") {
      return offloadLecture(profileId, workspaceId, body);
    }
    if (parts[2] === "offload" && parts[3] === "schedule" && method === "POST") {
      return offloadSchedule(profileId, workspaceId, body);
    }
    if (parts[2] === "voice" && parts[3] === "dictate" && method === "POST") {
      return { node: await dictate(profileId, workspaceId, body) };
    }
    if (parts[2] === "voice" && parts[3] === "command" && method === "POST") {
      return { action: parseVoiceCommand(requiredString(body.text, "Text")) };
    }
    if (parts[2] === "biometrics" && method === "POST") {
      return recordBiometrics(profileId, workspaceId, body);
    }
    if (parts[2] === "sessions" && parts[3] === "checkpoint" && method === "POST") {
      return createCheckpoint(profileId, workspaceId, body);
    }
    if (parts[2] === "sessions" && parts[3] === "restore" && method === "POST") {
      return restoreCheckpoint(profileId, workspaceId, body);
    }
  }
  if (parts[0] === "nodes" && parts[1] === "batch-update" && method === "POST") {
    return { nodes: await batchUpdateNodes(profileId, body) };
  }
  if (parts[0] === "nodes" && parts.length === 2) {
    const nodeId = parts[1];
    if (method === "PATCH") return { node: await updateNode(profileId, nodeId, body) };
    if (method === "DELETE") {
      await deleteNode(profileId, nodeId);
      return undefined;
    }
  }
  throw new Error(`Unsupported data operation: ${method} ${url.pathname}`);
}

async function readPreferences(profileId: string): Promise<Preferences> {
  const { data, error } = await supabase.from("preferences")
    .select("*")
    .eq("profile_id", profileId)
    .maybeSingle();
  checkError(error);
  if (data) return { ...defaultPreferences, ...fromDatabase<Preferences & { updatedAt?: string }>(data) };

  const initial = { ...defaultPreferences, profileId, updatedAt: currentTime() };
  const { error: insertError } = await supabase.from("preferences")
    .upsert(toDatabase(initial), { onConflict: "profile_id" });
  checkError(insertError);
  return defaultPreferences;
}

async function savePreferences(profileId: string, changes: JsonRecord): Promise<Preferences> {
  const current = await readPreferences(profileId);
  const next = { ...current, ...changes, profileId, updatedAt: currentTime() };
  const { error } = await supabase.from("preferences")
    .upsert(toDatabase(next), { onConflict: "profile_id" });
  checkError(error);
  return next as Preferences;
}

async function createWorkspace(profileId: string, input: JsonRecord): Promise<Workspace> {
  const now = currentTime();
  const workspace = {
    id: newId(),
    profileId,
    title: requiredString(input.title, "Workspace title"),
    description: typeof input.description === "string" ? input.description : "",
    themePreset: typeof input.themePreset === "string" ? input.themePreset : "soft",
    lowStimulationMode: typeof input.lowStimulationMode === "boolean" ? input.lowStimulationMode : false,
    createdAt: now,
    updatedAt: now,
  };
  const { error } = await supabase.from("workspaces").insert(toDatabase(workspace));
  checkError(error);
  return workspace;
}

async function updateWorkspace(profileId: string, id: string, changes: JsonRecord): Promise<Workspace> {
  const patch: JsonRecord = { updatedAt: currentTime() };
  for (const key of ["title", "description", "themePreset", "lowStimulationMode"]) {
    if (key in changes) patch[key] = changes[key];
  }
  const { data, error } = await supabase.from("workspaces")
    .update(toDatabase(patch))
    .eq("profile_id", profileId)
    .eq("id", id)
    .select("*")
    .maybeSingle();
  return fromDatabase<Workspace>(requiredData(data, error, "Workspace not found."));
}

async function loadWorkspace(
  profileId: string,
  id: string,
): Promise<Workspace & { nodes: SpatialNode[]; connections: NodeConnection[] }> {
  const { data, error } = await supabase.from("workspaces")
    .select("*")
    .eq("profile_id", profileId)
    .eq("id", id)
    .maybeSingle();
  const workspace = fromDatabase<Workspace>(requiredData(data, error, "Workspace not found."));
  const [nodes, connections] = await Promise.all([
    listNodes(profileId, id),
    listConnections(profileId, id),
  ]);
  return { ...workspace, nodes, connections };
}

async function listNodes(profileId: string, workspaceId: string): Promise<SpatialNode[]> {
  const { data, error } = await supabase.from("spatial_nodes")
    .select("*")
    .eq("profile_id", profileId)
    .eq("workspace_id", workspaceId)
    .order("order_index", { ascending: true });
  const rows = requiredData(data, error, "Could not load cards.");
  return rows.map((row) => fromDatabase<SpatialNode>(row));
}

async function listConnections(profileId: string, workspaceId: string): Promise<NodeConnection[]> {
  const { data, error } = await supabase.from("connections")
    .select("*")
    .eq("profile_id", profileId)
    .eq("workspace_id", workspaceId);
  const rows = requiredData(data, error, "Could not load connections.");
  return rows.map((row) => fromDatabase<NodeConnection>(row));
}

async function createNode(profileId: string, workspaceId: string, input: JsonRecord): Promise<SpatialNode> {
  const node = {
    id: newId(),
    profileId,
    ...nodeData(workspaceId, input),
  };
  const { error } = await supabase.from("spatial_nodes").insert(toDatabase(node));
  checkError(error);
  return node;
}

function nodeData(workspaceId: string, input: JsonRecord, now = currentTime()) {
  const energyLevel: EnergyLevel = input.energyLevel === "low" || input.energyLevel === "high"
    ? input.energyLevel
    : "medium";
  return {
    workspaceId,
    type: (input.type ?? "concept") as NodeType,
    title: requiredString(input.title, "Card title"),
    content: typeof input.content === "string" ? input.content : "",
    summary: typeof input.summary === "string" ? input.summary : "",
    x: finiteNumber(input.x, 0),
    y: finiteNumber(input.y, 0),
    width: finiteNumber(input.width, 280),
    height: finiteNumber(input.height, 180),
    colorToken: typeof input.colorToken === "string" ? input.colorToken : "lavender",
    energyLevel,
    status: isNodeStatus(input.status) ? input.status : "unprocessed",
    orderIndex: Number.isInteger(input.orderIndex) ? Number(input.orderIndex) : 0,
    createdAt: now,
    updatedAt: now,
  };
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function isNodeStatus(value: unknown): value is NodeStatus {
  return value === "unprocessed" || value === "active" || value === "completed" || value === "parked";
}

async function updateNode(profileId: string, id: string, changes: JsonRecord): Promise<SpatialNode> {
  const patch: JsonRecord = { updatedAt: currentTime() };
  for (const key of ["type", "title", "content", "summary", "x", "y", "width", "height", "colorToken", "energyLevel", "status", "orderIndex"]) {
    if (key in changes) patch[key] = changes[key];
  }
  const { data, error } = await supabase.from("spatial_nodes")
    .update(toDatabase(patch))
    .eq("profile_id", profileId)
    .eq("id", id)
    .select("*")
    .maybeSingle();
  return fromDatabase<SpatialNode>(requiredData(data, error, "Card not found."));
}

async function batchUpdateNodes(profileId: string, input: JsonRecord): Promise<SpatialNode[]> {
  if (!Array.isArray(input.nodes) || input.nodes.length < 1 || input.nodes.length > 500) {
    throw new Error("A batch must include between 1 and 500 card updates.");
  }
  const updates = input.nodes as Array<JsonRecord>;
  const ids = updates.map((entry) => requiredString(entry.id, "Card id"));
  const { data, error } = await supabase.from("spatial_nodes")
    .select("*")
    .eq("profile_id", profileId)
    .in("id", [...new Set(ids)]);
  const existingRows = requiredData(data, error, "Could not load cards for update.");
  const existing = new Map(existingRows.map((row) => [String(row.id), fromDatabase<SpatialNode>(row)]));
  if (ids.some((id) => !existing.has(id))) throw new Error("One or more cards were not found.");

  const now = currentTime();
  const writes = new Map<string, JsonRecord>();
  const results = updates.map((entry, index) => {
    const id = ids[index];
    const patch: JsonRecord = { updatedAt: now };
    for (const key of ["x", "y", "width", "height", "orderIndex"]) {
      if (key in entry) patch[key] = entry[key];
    }
    writes.set(id, toDatabase({ ...existing.get(id), ...patch, profileId }));
    return { ...existing.get(id), ...patch } as SpatialNode;
  });
  const rows = [...writes.values()];
  const { error: updateError } = await supabase.from("spatial_nodes").upsert(rows);
  checkError(updateError);
  return results;
}

async function deleteNode(profileId: string, id: string): Promise<void> {
  const { data, error } = await supabase.from("spatial_nodes")
    .delete()
    .eq("profile_id", profileId)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  requiredData(data, error, "Card not found.");
}

async function createConnection(
  profileId: string,
  workspaceId: string,
  input: JsonRecord,
): Promise<NodeConnection> {
  const sourceNodeId = requiredString(input.sourceNodeId, "Source card");
  const targetNodeId = requiredString(input.targetNodeId, "Target card");
  if (sourceNodeId === targetNodeId) throw new Error("A card cannot connect to itself.");
  const { data, error } = await supabase.from("spatial_nodes")
    .select("id")
    .eq("profile_id", profileId)
    .eq("workspace_id", workspaceId)
    .in("id", [sourceNodeId, targetNodeId]);
  const nodes = requiredData(data, error, "Could not verify connected cards.");
  if (nodes.length !== 2) throw new Error("Both connected cards must belong to this workspace.");

  const connection = {
    id: newId(),
    profileId,
    workspaceId,
    sourceNodeId,
    targetNodeId,
    relationLabel: typeof input.relationLabel === "string" ? input.relationLabel : "related idea",
    createdAt: currentTime(),
  };
  const { error: insertError } = await supabase.from("connections").insert(toDatabase(connection));
  checkError(insertError);
  return connection;
}

async function removeConnection(profileId: string, workspaceId: string, id: string | null): Promise<void> {
  if (!id) throw new Error("A connection id is required.");
  const { data, error } = await supabase.from("connections")
    .delete()
    .eq("profile_id", profileId)
    .eq("workspace_id", workspaceId)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  requiredData(data, error, "Connection not found.");
}

async function deleteWorkspace(profileId: string, id: string): Promise<void> {
  const { data, error } = await supabase.from("workspaces")
    .delete()
    .eq("profile_id", profileId)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  requiredData(data, error, "Workspace not found.");
}

async function insertNodes(rows: JsonRecord[]): Promise<void> {
  for (let start = 0; start < rows.length; start += 450) {
    const { error } = await supabase.from("spatial_nodes").insert(rows.slice(start, start + 450));
    checkError(error);
  }
}

async function insertConnections(rows: JsonRecord[]): Promise<void> {
  for (let start = 0; start < rows.length; start += 450) {
    const { error } = await supabase.from("connections").insert(rows.slice(start, start + 450));
    checkError(error);
  }
}

async function offloadLecture(profileId: string, workspaceId: string, input: JsonRecord) {
  const text = requiredString(input.text, "Lecture text").slice(0, 40000);
  const units = text.replace(/\r/g, "")
    .split(/\n+|(?<=[.!?])\s+/)
    .map((part) => part.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((part) => part.length > 12);
  const sourceUnits = units.length ? units : [text];
  const chunks: string[] = [];
  for (let index = 0; index < sourceUnits.length; index += 2) chunks.push(sourceUnits.slice(index, index + 2).join(" "));
  const plan: Array<{ type: NodeType; title: string; content: string; summary: string }> = chunks.map((content, index) => ({
    type: "lecture_chunk",
    title: `Lecture idea ${index + 1}`,
    content,
    summary: summarize(content),
  }));
  const firstChunkCount = plan.length;
  for (const concept of extractConcepts(text)) {
    plan.push({
      type: "concept",
      title: concept,
      content: `Key term from the lecture: ${concept}`,
      summary: `Review how ${concept} connects to the lecture ideas.`,
    });
  }
  const action = sourceUnits.find((unit) => /\b(try|practice|review|compare|calculate|write|read|identify|explain|create|solve)\b/i.test(unit));
  if (action) plan.push({ type: "task_microstep", title: "One small next step", content: action, summary: summarize(action) });
  const existing = await listNodes(profileId, workspaceId);
  const startIndex = existing.reduce((maximum, node) => Math.max(maximum, node.orderIndex), -1) + 1;
  const now = currentTime();
  const nodes = plan.map((item, index) => ({
    id: newId(),
    profileId,
    ...nodeData(workspaceId, {
      ...item,
      x: 80 + (index % 3) * 340,
      y: 80 + Math.floor(index / 3) * 240,
      width: 280,
      height: 180,
      colorToken: item.type === "concept" ? "sky" : item.type === "task_microstep" ? "peach" : "lavender",
      energyLevel: item.type === "task_microstep" ? "low" : "medium",
      orderIndex: startIndex + index,
    }, now),
  }));
  await insertNodes(nodes.map((node) => toDatabase(node)));

  const connections: NodeConnection[] = [];
  for (let index = 0; index < firstChunkCount - 1; index += 1) {
    connections.push(addOffloadConnection(profileId, workspaceId, nodes[index].id, nodes[index + 1].id, "builds on", now));
  }
  for (let index = firstChunkCount; index < nodes.length; index += 1) {
    if (firstChunkCount > 0) connections.push(addOffloadConnection(profileId, workspaceId, nodes[0].id, nodes[index].id, "related idea", now));
  }
  await insertConnections(connections.map((connection) => toDatabase(connection)));
  return {
    nodes,
    connections,
    source: "deterministic",
    ...(input.useLlm ? { fallbackReason: "AI processing is not configured in this client." } : {}),
  };
}

function addOffloadConnection(
  profileId: string,
  workspaceId: string,
  sourceNodeId: string,
  targetNodeId: string,
  relationLabel: string,
  createdAt: string,
): NodeConnection & { profileId: string; createdAt: string } {
  return {
    id: newId(),
    profileId,
    workspaceId,
    sourceNodeId,
    targetNodeId,
    relationLabel,
    createdAt,
  };
}

async function offloadSchedule(profileId: string, workspaceId: string, input: JsonRecord) {
  const text = typeof input.text === "string" ? input.text : "";
  const parsed = Array.isArray(input.blocks) && input.blocks.length ? input.blocks as JsonRecord[] : parseSchedule(text);
  if (!parsed.length) throw new Error("No schedule blocks could be identified.");
  const drafts: Array<{ title: string; content: string; summary: string; x: number; y: number; colorToken: string; energyLevel: string }> = [];
  parsed.forEach((block, index) => {
    const title = requiredString(block.title, "Schedule block title");
    const energy = block.energyLevel === "low" || block.energyLevel === "high" ? block.energyLevel : inferEnergy(title);
    const timing = [block.start, block.end].filter((value): value is string => typeof value === "string" && Boolean(value)).join("–");
    const duration = typeof block.durationMinutes === "number" ? ` (${block.durationMinutes} minutes)` : "";
    drafts.push({
      title,
      content: [timing, duration, "Flexible block: move, shorten, or pause as needed."].filter(Boolean).join(" "),
      summary: `${energy} energy${timing ? ` · ${timing}` : ""}`,
      x: 80 + (index % 3) * 340,
      y: 80 + Math.floor(index / 3) * 240,
      colorToken: energyColor(energy),
      energyLevel: energy,
    });
    if ((index + 1) % 2 === 0 && index < parsed.length - 1) {
      drafts.push({
        title: "Optional 5-minute buffer",
        content: "A flexible transition break. Skip, extend, or use it for water and a reset.",
        summary: "Optional buffer",
        x: 80 + (drafts.length % 3) * 340,
        y: 80 + Math.floor(drafts.length / 3) * 240,
        colorToken: "mint",
        energyLevel: "low",
      });
    }
  });
  const existing = await listNodes(profileId, workspaceId);
  const startIndex = existing.reduce((maximum, node) => Math.max(maximum, node.orderIndex), -1) + 1;
  const now = currentTime();
  const nodes = drafts.map((draft, index) => ({
    id: newId(),
    profileId,
    ...nodeData(workspaceId, {
      ...draft, type: "schedule_block", width: 280, height: 170, orderIndex: startIndex + index,
    }, now),
  }));
  await insertNodes(nodes.map((node) => toDatabase(node)));
  return {
    nodes,
    recommendations: [
      "Treat these blocks as flexible anchors, not deadlines.",
      "An optional five-minute buffer has been placed between pairs of activities.",
      "Adjust the energy labels to match how each activity feels today.",
    ],
  };
}

function parseSchedule(text: string): JsonRecord[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const match = line.match(/^\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:-|–|to)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*[:,-]?\s*(.*)$/i);
    return match
      ? { start: match[1].trim(), end: match[2].trim(), title: match[3].trim() || "Study block" }
      : { title: line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "") };
  }).filter((block) => typeof block.title === "string" && block.title.length > 0);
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
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 4)
    .map(([term]) => term.charAt(0).toUpperCase() + term.slice(1));
}

function inferEnergy(title: string): "low" | "medium" | "high" {
  if (/\b(break|rest|review|organize|plan|listen|read|light|recap)\b/i.test(title)) return "low";
  if (/\b(exam|presentation|problem|practice|write|project|lab|test|deadline)\b/i.test(title)) return "high";
  return "medium";
}

function energyColor(energy: string): string {
  return energy === "low" ? "mint" : energy === "high" ? "peach" : "lavender";
}

async function dictate(profileId: string, workspaceId: string, input: JsonRecord): Promise<SpatialNode> {
  const text = requiredString(input.text, "Dictation text").replace(/\s+/g, " ").trim();
  const current = await listNodes(profileId, workspaceId);
  const index = current.reduce((maximum, node) => Math.max(maximum, node.orderIndex), -1) + 1;
  const firstSentence = text.split(/[.!?]/)[0]?.trim() ?? "Voice note";
  const title = typeof input.title === "string" ? input.title : firstSentence.length > 80 ? `${firstSentence.slice(0, 77)}...` : firstSentence || "Voice note";
  return createNode(profileId, workspaceId, {
    type: "voice_note",
    title,
    content: text,
    summary: text.length > 120 ? `${text.slice(0, 117)}...` : text,
    x: 80 + (index % 3) * 340,
    y: 80 + Math.floor(index / 3) * 240,
    colorToken: "sky",
    energyLevel: "low",
    orderIndex: index,
  });
}

function parseVoiceCommand(text: string) {
  const normalized = text.trim().replace(/\s+/g, " ");
  const lower = normalized.toLowerCase();
  const createCardMatch = normalized.match(/^(?:please\s+)?create card\b(?:\s+called)?(?::\s*|\s+)?(.*)$/i);
  if (createCardMatch) return { type: "create_card", title: (createCardMatch[1].trim() || "New idea").slice(0, 120), content: "" };
  if (/\b(?:summarize|summary of)\s+(?:(?:the|this)\s+)?(?:workspace|cluster)\b/.test(lower)) return { type: "summarize_workspace" };
  if (/^(?:take a|create a|add a|schedule a) break\b/.test(lower) || /\b(create|add|schedule)\b.*\bbreak\b/.test(lower)) {
    const duration = lower.match(/(\d{1,3})\s*(?:minute|min)/);
    return { type: "create_break_block", durationMinutes: Math.min(Number(duration?.[1] ?? 5), 120) };
  }
  if (/\b(slow down|speak slower|slow the narrator)\b/.test(lower)) return { type: "slow_narrator" };
  if (/\b(next step|what should i do next)\b/.test(lower)) return { type: "next_step" };
  const energyMatch = lower.match(/\b(?:set|switch(?:\s+to)?)\s+(?:(?:the\s+)?energy\s+)?(low|medium|high)(?:\s+energy)?\b/);
  if (energyMatch) return { type: "set_energy", energyLevel: energyMatch[1] as "low" | "medium" | "high" };
  if (/\b(checkpoint|save)\b.*\b(session|progress)\b|\bcheckpoint session\b/.test(lower)) return { type: "checkpoint_session" };
  return { type: "unknown", recognizedText: normalized };
}

async function recordBiometrics(profileId: string, workspaceId: string, input: JsonRecord) {
  const level = input.cognitiveLoadLevel;
  if (level !== "calm" && level !== "focused" && level !== "high_load" && level !== "low_energy") {
    throw new Error("Choose a supported check-in state.");
  }
  const reading = {
    id: newId(),
    profileId,
    workspaceId,
    source: input.source === "simulated" || input.source === "wearable_ble" ? input.source : "self_report",
    ...(typeof input.heartRate === "number" ? { heartRate: input.heartRate } : {}),
    ...(typeof input.hrv === "number" ? { hrv: input.hrv } : {}),
    ...(typeof input.stressScore === "number" ? { stressScore: input.stressScore } : {}),
    cognitiveLoadLevel: level as CognitiveLoad,
    recordedAt: typeof input.recordedAt === "string" ? input.recordedAt : currentTime(),
  };
  const { error: insertError } = await supabase.from("biometric_readings").insert(toDatabase(reading));
  checkError(insertError);
  const { data, error } = await supabase.from("biometric_readings")
    .select("*")
    .eq("profile_id", profileId)
    .eq("workspace_id", workspaceId)
    .limit(100);
  const recent = requiredData(data, error, "Could not load recent check-ins.")
    .map((row) => fromDatabase<JsonRecord>(row))
    .filter((item) => Date.parse(String(item.recordedAt)) >= Date.now() - 30 * 60 * 1000)
    .map((item) => item.cognitiveLoadLevel as CognitiveLoad);
  return { reading, recommendations: recommendationsFor(recent) };
}

function recommendationsFor(levels: CognitiveLoad[]) {
  const highLoadCount = levels.filter((level) => level === "high_load").length;
  const lowEnergyCount = levels.filter((level) => level === "low_energy").length;
  const recommendations: Array<{ type: string; message: string }> = [];
  if (highLoadCount >= 2) {
    recommendations.push(
      { type: "micro_steps", message: "There may be a lot to hold right now. Breaking the next task into smaller steps could help." },
      { type: "sensory_reset", message: "A five-minute sensory reset is available if that feels useful; there is no need to push through." },
      { type: "visual_density", message: "You could reduce visual density or focus on one card at a time." },
    );
  } else if (highLoadCount === 1) {
    recommendations.push({ type: "gentle_pacing", message: "Consider a small pause or a single manageable next step if that would feel supportive." });
  }
  if (lowEnergyCount >= 2) recommendations.push({ type: "low_energy", message: "A lower-energy task or a short rest might fit your current pace." });
  return recommendations;
}

async function createCheckpoint(profileId: string, workspaceId: string, input: JsonRecord) {
  const { data: workspaceData, error: workspaceError } = await supabase.from("workspaces")
    .select("id")
    .eq("profile_id", profileId)
    .eq("id", workspaceId)
    .maybeSingle();
  requiredData(workspaceData, workspaceError, "Workspace not found.");

  const { data: activeData, error: activeError } = await supabase.from("study_sessions")
    .select("*")
    .eq("profile_id", profileId)
    .eq("workspace_id", workspaceId)
    .is("ended_at", null)
    .order("started_at", { ascending: true })
    .limit(1);
  const activeSessions = requiredData(activeData, activeError, "Could not load study sessions.");
  let sessionId: string;
  let mode: string;
  if (activeSessions.length === 0) {
    mode = typeof input.mode === "string" ? input.mode : "brain_dump";
    sessionId = newId();
    const { error } = await supabase.from("study_sessions").insert(toDatabase({
      id: sessionId,
      profileId,
      workspaceId,
      mode,
      startedAt: currentTime(),
      endedAt: null,
    }));
    checkError(error);
  } else {
    const session = fromDatabase<JsonRecord>(activeSessions[0]);
    sessionId = String(session.id);
    mode = String(session.mode ?? "brain_dump");
  }

  const [nodes, connections] = await Promise.all([
    listNodes(profileId, workspaceId),
    listConnections(profileId, workspaceId),
  ]);
  const { data: previousData, error: previousError } = await supabase.from("session_checkpoints")
    .select("checkpoint_index")
    .eq("profile_id", profileId)
    .eq("session_id", sessionId)
    .order("checkpoint_index", { ascending: false })
    .limit(1)
    .maybeSingle();
  checkError(previousError);
  const checkpointIndex = previousData ? Number(previousData.checkpoint_index) + 1 : 0;
  const checkpoint = { createdAt: currentTime(), nodes, connections };
  const { error: checkpointError } = await supabase.from("session_checkpoints").insert(toDatabase({
    profileId,
    sessionId,
    checkpointIndex,
    snapshot: checkpoint,
  }));
  checkError(checkpointError);
  return { sessionId, checkpointIndex, checkpoint, mode } satisfies Checkpoint & { checkpoint: unknown };
}

async function restoreCheckpoint(profileId: string, workspaceId: string, input: JsonRecord) {
  const sessionId = requiredString(input.sessionId, "Session id");
  const checkpointIndex = Number(input.checkpointIndex);
  if (!Number.isInteger(checkpointIndex) || checkpointIndex < 0) throw new Error("Checkpoint index is invalid.");

  const { data: sessionData, error: sessionError } = await supabase.from("study_sessions")
    .select("id")
    .eq("profile_id", profileId)
    .eq("workspace_id", workspaceId)
    .eq("id", sessionId)
    .maybeSingle();
  requiredData(sessionData, sessionError, "Checkpoint not found.");
  const { data, error } = await supabase.from("session_checkpoints")
    .select("snapshot")
    .eq("profile_id", profileId)
    .eq("session_id", sessionId)
    .eq("checkpoint_index", checkpointIndex)
    .maybeSingle();
  const checkpoint = requiredData(data, error, "Checkpoint not found.");
  const snapshot = checkpoint.snapshot as { nodes?: SpatialNode[]; connections?: NodeConnection[] } | undefined;
  if (!snapshot || !Array.isArray(snapshot.nodes) || !Array.isArray(snapshot.connections) ||
      snapshot.nodes.some((node) => node.workspaceId !== workspaceId) ||
      snapshot.connections.some((edge) => edge.workspaceId !== workspaceId)) {
    throw new Error("Stored checkpoint data is invalid.");
  }

  const { error: connectionDeleteError } = await supabase.from("connections")
    .delete()
    .eq("profile_id", profileId)
    .eq("workspace_id", workspaceId);
  checkError(connectionDeleteError);
  const { error: nodeDeleteError } = await supabase.from("spatial_nodes")
    .delete()
    .eq("profile_id", profileId)
    .eq("workspace_id", workspaceId);
  checkError(nodeDeleteError);

  const nodeRows = snapshot.nodes.map((node) => toDatabase({ ...node, profileId }));
  const connectionRows = snapshot.connections.map((connection) => toDatabase({ ...connection, profileId }));
  await insertNodes(nodeRows);
  await insertConnections(connectionRows);
  return {
    restoredNodeCount: snapshot.nodes.length,
    restoredConnectionCount: snapshot.connections.length,
    checkpointIndex,
  };
}
