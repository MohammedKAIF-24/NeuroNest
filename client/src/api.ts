import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, setDoc, updateDoc,
  where, writeBatch, type DocumentData, type Firestore, type WriteBatch,
} from "firebase/firestore";
import { getAppDatabase } from "./firebase";
import type {
  Checkpoint, CognitiveLoad, EnergyLevel, NodeConnection, NodeStatus, NodeType, Preferences, SpatialNode, Workspace,
} from "./types";

const profileStorageKey = "intellectual-playground.firebase-profile";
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

function getProfileId(db: Firestore): string {
  const existing = window.localStorage.getItem(profileStorageKey);
  if (existing) return existing;
  const id = doc(collection(db, "localProfiles")).id;
  window.localStorage.setItem(profileStorageKey, id);
  return id;
}

function profileCollections(db: Firestore) {
  const profileId = getProfileId(db);
  return {
    profileId,
    workspaces: collection(db, "localProfiles", profileId, "workspaces"),
    nodes: collection(db, "localProfiles", profileId, "spatialNodes"),
    connections: collection(db, "localProfiles", profileId, "connections"),
    biometrics: collection(db, "localProfiles", profileId, "biometricReadings"),
    preferences: doc(db, "localProfiles", profileId, "preferences", "default"),
  };
}

function documentValue<T>(id: string, data: DocumentData): T {
  return { ...data, id } as T;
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

function firestoreError(error: unknown): Error {
  if (error && typeof error === "object" && "code" in error && error.code === "permission-denied") {
    return new Error("Firestore denied this request. Check the database rules in the Firebase console.");
  }
  return error instanceof Error ? error : new Error("The Firebase request could not be completed.");
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  try {
    const db = getAppDatabase();
    const collections = profileCollections(db);
    const url = new URL(path, "https://intellectual-playground.invalid");
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    const method = (options.method ?? "GET").toUpperCase();
    const body = parseBody(options);
    const result = await dispatch(db, collections, parts, url, method, body);
    return result as T;
  } catch (error) {
    throw firestoreError(error);
  }
}

export function post<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, { method: "POST", body: JSON.stringify(body) });
}

export function patch<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, { method: "PATCH", body: JSON.stringify(body) });
}

async function dispatch(
  db: Firestore,
  collections: ReturnType<typeof profileCollections>,
  parts: string[],
  url: URL,
  method: string,
  body: JsonRecord,
): Promise<unknown> {
  if (parts[0] === "preferences" && parts.length === 1) {
    if (method === "GET") return { preferences: await readPreferences(collections.preferences) };
    if (method === "PATCH") return { preferences: await savePreferences(collections.preferences, body) };
  }

  if (parts[0] === "workspaces" && parts.length === 1 && method === "GET") {
    const result = await getDocs(query(collections.workspaces, orderBy("updatedAt", "desc")));
    return { workspaces: result.docs.map((item) => documentValue<Workspace>(item.id, item.data())) };
  }
  if (parts[0] === "workspaces" && parts.length === 1 && method === "POST") {
    return { workspace: await createWorkspace(collections.workspaces, body) };
  }
  if (parts[0] === "workspaces" && parts.length >= 2) {
    const workspaceId = parts[1];
    if (!workspaceId) throw new Error("Workspace id is required.");
    if (parts.length === 2) {
      if (method === "GET") return { workspace: await loadWorkspace(collections, workspaceId) };
      if (method === "PATCH") return { workspace: await updateWorkspace(collections.workspaces, workspaceId, body) };
      if (method === "DELETE") {
        await deleteWorkspace(db, collections, workspaceId);
        return undefined;
      }
    }
    if (parts[2] === "nodes" && parts.length === 3) {
      if (method === "GET") return { nodes: await listNodes(collections.nodes, workspaceId) };
      if (method === "POST") return { node: await createNode(collections.nodes, workspaceId, body) };
    }
    if (parts[2] === "connections" && parts.length === 3) {
      if (method === "POST") return { connection: await createConnection(collections, workspaceId, body) };
      if (method === "DELETE") {
        await removeConnection(collections.connections, workspaceId, url.searchParams.get("connectionId"));
        return undefined;
      }
    }
    if (parts[2] === "offload" && parts[3] === "lecture" && method === "POST") {
      return offloadLecture(db, collections, workspaceId, body);
    }
    if (parts[2] === "offload" && parts[3] === "schedule" && method === "POST") {
      return offloadSchedule(db, collections, workspaceId, body);
    }
    if (parts[2] === "voice" && parts[3] === "dictate" && method === "POST") {
      return { node: await dictate(collections.nodes, workspaceId, body) };
    }
    if (parts[2] === "voice" && parts[3] === "command" && method === "POST") {
      return { action: parseVoiceCommand(requiredString(body.text, "Text")) };
    }
    if (parts[2] === "biometrics" && method === "POST") {
      return recordBiometrics(collections.biometrics, workspaceId, body);
    }
    if (parts[2] === "sessions" && parts[3] === "checkpoint" && method === "POST") {
      return createCheckpoint(db, collections, workspaceId, body);
    }
    if (parts[2] === "sessions" && parts[3] === "restore" && method === "POST") {
      return restoreCheckpoint(db, collections, workspaceId, body);
    }
  }
  if (parts[0] === "nodes" && parts[1] === "batch-update" && method === "POST") {
    return { nodes: await batchUpdateNodes(db, collections.nodes, body) };
  }
  if (parts[0] === "nodes" && parts.length === 2) {
    const nodeId = parts[1];
    if (method === "PATCH") return { node: await updateNode(collections.nodes, nodeId, body) };
    if (method === "DELETE") {
      await deleteNode(collections, nodeId);
      return undefined;
    }
  }
  throw new Error(`Unsupported Firebase data operation: ${method} ${url.pathname}`);
}

async function readPreferences(reference: ReturnType<typeof profileCollections>["preferences"]): Promise<Preferences> {
  const snapshot = await getDoc(reference);
  const preferences = { ...defaultPreferences, ...(snapshot.exists() ? snapshot.data() : {}) };
  if (!snapshot.exists()) await setDoc(reference, { ...preferences, updatedAt: currentTime() });
  return preferences as Preferences;
}

async function savePreferences(
  reference: ReturnType<typeof profileCollections>["preferences"],
  changes: JsonRecord,
): Promise<Preferences> {
  const snapshot = await getDoc(reference);
  const current = { ...defaultPreferences, ...(snapshot.exists() ? snapshot.data() : {}) };
  const next = { ...current, ...changes, updatedAt: currentTime() };
  await setDoc(reference, next, { merge: true });
  return next as Preferences;
}

async function createWorkspace(
  workspaces: ReturnType<typeof profileCollections>["workspaces"],
  input: JsonRecord,
): Promise<Workspace> {
  const now = currentTime();
  const reference = doc(workspaces);
  const data = {
    title: requiredString(input.title, "Workspace title"),
    description: typeof input.description === "string" ? input.description : "",
    themePreset: typeof input.themePreset === "string" ? input.themePreset : "soft",
    lowStimulationMode: typeof input.lowStimulationMode === "boolean" ? input.lowStimulationMode : false,
    createdAt: now,
    updatedAt: now,
  };
  await setDoc(reference, data);
  return { ...data, id: reference.id };
}

async function updateWorkspace(
  workspaces: ReturnType<typeof profileCollections>["workspaces"],
  id: string,
  changes: JsonRecord,
): Promise<Workspace> {
  const reference = doc(workspaces, id);
  const snapshot = await getDoc(reference);
  if (!snapshot.exists()) throw new Error("Workspace not found.");
  const patch: JsonRecord = { updatedAt: currentTime() };
  for (const key of ["title", "description", "themePreset", "lowStimulationMode"]) {
    if (key in changes) patch[key] = changes[key];
  }
  await updateDoc(reference, patch);
  return { ...documentValue<Workspace>(id, snapshot.data()), ...patch } as Workspace;
}

async function loadWorkspace(
  collections: ReturnType<typeof profileCollections>,
  id: string,
): Promise<Workspace & { nodes: SpatialNode[]; connections: NodeConnection[] }> {
  const snapshot = await getDoc(doc(collections.workspaces, id));
  if (!snapshot.exists()) throw new Error("Workspace not found.");
  const [nodes, connections] = await Promise.all([
    listNodes(collections.nodes, id),
    listConnections(collections.connections, id),
  ]);
  return { ...documentValue<Workspace>(id, snapshot.data()), nodes, connections };
}

async function listNodes(
  nodes: ReturnType<typeof profileCollections>["nodes"],
  workspaceId: string,
): Promise<SpatialNode[]> {
  const result = await getDocs(query(nodes, where("workspaceId", "==", workspaceId)));
  return result.docs.map((item) => documentValue<SpatialNode>(item.id, item.data()))
    .sort((left, right) => left.orderIndex - right.orderIndex);
}

async function listConnections(
  connections: ReturnType<typeof profileCollections>["connections"],
  workspaceId: string,
): Promise<NodeConnection[]> {
  const result = await getDocs(query(connections, where("workspaceId", "==", workspaceId)));
  return result.docs.map((item) => documentValue<NodeConnection>(item.id, item.data()));
}

async function createNode(
  nodes: ReturnType<typeof profileCollections>["nodes"],
  workspaceId: string,
  input: JsonRecord,
): Promise<SpatialNode> {
  const now = currentTime();
  const reference = doc(nodes);
  const data = nodeData(workspaceId, input, now);
  await setDoc(reference, data);
  return { ...data, id: reference.id };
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

async function updateNode(
  nodes: ReturnType<typeof profileCollections>["nodes"],
  id: string,
  changes: JsonRecord,
): Promise<SpatialNode> {
  const reference = doc(nodes, id);
  const snapshot = await getDoc(reference);
  if (!snapshot.exists()) throw new Error("Card not found.");
  const allowed = ["type", "title", "content", "summary", "x", "y", "width", "height", "colorToken", "energyLevel", "status", "orderIndex"];
  const patch: JsonRecord = { updatedAt: currentTime() };
  for (const key of allowed) {
    if (key in changes) patch[key] = changes[key];
  }
  await updateDoc(reference, patch);
  return { ...documentValue<SpatialNode>(id, snapshot.data()), ...patch } as SpatialNode;
}

async function batchUpdateNodes(
  db: Firestore,
  nodes: ReturnType<typeof profileCollections>["nodes"],
  input: JsonRecord,
): Promise<SpatialNode[]> {
  if (!Array.isArray(input.nodes) || input.nodes.length < 1 || input.nodes.length > 500) {
    throw new Error("A batch must include between 1 and 500 card updates.");
  }
  const updates = input.nodes as Array<JsonRecord>;
  const snapshots = await Promise.all(updates.map((entry) => {
    const id = requiredString(entry.id, "Card id");
    return getDoc(doc(nodes, id));
  }));
  if (snapshots.some((snapshot) => !snapshot.exists())) throw new Error("One or more cards were not found.");
  const batch = writeBatch(db);
  const now = currentTime();
  const results = updates.map((entry, index) => {
    const id = requiredString(entry.id, "Card id");
    const patch: JsonRecord = { updatedAt: now };
    for (const key of ["x", "y", "width", "height", "orderIndex"]) {
      if (key in entry) patch[key] = entry[key];
    }
    batch.update(doc(nodes, id), patch);
    return { ...documentValue<SpatialNode>(id, snapshots[index].data() ?? {}), ...patch } as SpatialNode;
  });
  await batch.commit();
  return results;
}

async function deleteNode(
  collections: ReturnType<typeof profileCollections>,
  id: string,
): Promise<void> {
  const reference = doc(collections.nodes, id);
  const snapshot = await getDoc(reference);
  if (!snapshot.exists()) throw new Error("Card not found.");
  const workspaceId = String(snapshot.data().workspaceId);
  const connections = await listConnections(collections.connections, workspaceId);
  const related = connections.filter((connection) => connection.sourceNodeId === id || connection.targetNodeId === id);
  const batch = writeBatch(getAppDatabase());
  related.forEach((connection) => batch.delete(doc(collections.connections, connection.id)));
  batch.delete(reference);
  await batch.commit();
}

async function createConnection(
  collections: ReturnType<typeof profileCollections>,
  workspaceId: string,
  input: JsonRecord,
): Promise<NodeConnection> {
  const sourceNodeId = requiredString(input.sourceNodeId, "Source card");
  const targetNodeId = requiredString(input.targetNodeId, "Target card");
  if (sourceNodeId === targetNodeId) throw new Error("A card cannot connect to itself.");
  const [source, target] = await Promise.all([
    getDoc(doc(collections.nodes, sourceNodeId)),
    getDoc(doc(collections.nodes, targetNodeId)),
  ]);
  if (!source.exists() || !target.exists() ||
      source.data().workspaceId !== workspaceId || target.data().workspaceId !== workspaceId) {
    throw new Error("Both connected cards must belong to this workspace.");
  }
  const reference = doc(collections.connections);
  const data = {
    workspaceId,
    sourceNodeId,
    targetNodeId,
    relationLabel: typeof input.relationLabel === "string" ? input.relationLabel : "related idea",
    createdAt: currentTime(),
  };
  await setDoc(reference, data);
  return { ...data, id: reference.id };
}

async function removeConnection(
  connections: ReturnType<typeof profileCollections>["connections"],
  workspaceId: string,
  id: string | null,
): Promise<void> {
  if (!id) throw new Error("A connection id is required.");
  const reference = doc(connections, id);
  const snapshot = await getDoc(reference);
  if (!snapshot.exists() || snapshot.data().workspaceId !== workspaceId) throw new Error("Connection not found.");
  await deleteDoc(reference);
}

async function deleteWorkspace(
  db: Firestore,
  collections: ReturnType<typeof profileCollections>,
  id: string,
): Promise<void> {
  const reference = doc(collections.workspaces, id);
  if (!(await getDoc(reference)).exists()) throw new Error("Workspace not found.");
  const [nodes, connections] = await Promise.all([
    getDocs(query(collections.nodes, where("workspaceId", "==", id))),
    getDocs(query(collections.connections, where("workspaceId", "==", id))),
  ]);
  await deleteDocuments(db, [...nodes.docs.map((item) => item.ref), ...connections.docs.map((item) => item.ref)]);
  const sessions = await getDocs(collection(db, "localProfiles", collections.profileId, "workspaces", id, "sessions"));
  for (const session of sessions.docs) {
    const checkpoints = await getDocs(collection(session.ref, "checkpoints"));
    await deleteDocuments(db, [...checkpoints.docs.map((item) => item.ref), session.ref]);
  }
  await deleteDoc(reference);
}

async function deleteDocuments(db: Firestore, references: Array<ReturnType<typeof doc>>): Promise<void> {
  for (let start = 0; start < references.length; start += 450) {
    const batch = writeBatch(db);
    references.slice(start, start + 450).forEach((reference) => batch.delete(reference));
    await batch.commit();
  }
}

async function offloadLecture(
  db: Firestore,
  collections: ReturnType<typeof profileCollections>,
  workspaceId: string,
  input: JsonRecord,
) {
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
  const existing = await listNodes(collections.nodes, workspaceId);
  const startIndex = existing.reduce((maximum, node) => Math.max(maximum, node.orderIndex), -1) + 1;
  const now = currentTime();
  const batch = writeBatch(db);
  const nodes = plan.map((item, index) => {
    const reference = doc(collections.nodes);
    const data = {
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
    };
    batch.set(reference, data);
    return { ...data, id: reference.id };
  });
  const connections: NodeConnection[] = [];
  for (let index = 0; index < firstChunkCount - 1; index += 1) {
    connections.push(addOffloadConnection(batch, collections.connections, workspaceId, nodes[index].id, nodes[index + 1].id, "builds on", now));
  }
  for (let index = firstChunkCount; index < nodes.length; index += 1) {
    if (firstChunkCount > 0) connections.push(addOffloadConnection(batch, collections.connections, workspaceId, nodes[0].id, nodes[index].id, "related idea", now));
  }
  await batch.commit();
  return { nodes, connections, source: "deterministic", ...(input.useLlm ? { fallbackReason: "AI processing is not configured in the Firebase client." } : {}) };
}

function addOffloadConnection(
  batch: WriteBatch,
  collectionRef: ReturnType<typeof profileCollections>["connections"],
  workspaceId: string,
  sourceNodeId: string,
  targetNodeId: string,
  relationLabel: string,
  createdAt: string,
): NodeConnection {
  const reference = doc(collectionRef);
  const data = { workspaceId, sourceNodeId, targetNodeId, relationLabel, createdAt };
  batch.set(reference, data);
  return { ...data, id: reference.id };
}

async function offloadSchedule(
  db: Firestore,
  collections: ReturnType<typeof profileCollections>,
  workspaceId: string,
  input: JsonRecord,
) {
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
  const existing = await listNodes(collections.nodes, workspaceId);
  const startIndex = existing.reduce((maximum, node) => Math.max(maximum, node.orderIndex), -1) + 1;
  const now = currentTime();
  const batch = writeBatch(db);
  const nodes = drafts.map((draft, index) => {
    const reference = doc(collections.nodes);
    const data = nodeData(workspaceId, {
      ...draft, type: "schedule_block", width: 280, height: 170, orderIndex: startIndex + index,
    }, now);
    batch.set(reference, data);
    return { ...data, id: reference.id };
  });
  await batch.commit();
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

async function dictate(
  nodes: ReturnType<typeof profileCollections>["nodes"],
  workspaceId: string,
  input: JsonRecord,
): Promise<SpatialNode> {
  const text = requiredString(input.text, "Dictation text").replace(/\s+/g, " ").trim();
  const current = await listNodes(nodes, workspaceId);
  const index = current.reduce((maximum, node) => Math.max(maximum, node.orderIndex), -1) + 1;
  const firstSentence = text.split(/[.!?]/)[0]?.trim() ?? "Voice note";
  const title = typeof input.title === "string" ? input.title : firstSentence.length > 80 ? `${firstSentence.slice(0, 77)}...` : firstSentence || "Voice note";
  return createNode(nodes, workspaceId, {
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

async function recordBiometrics(
  readings: ReturnType<typeof profileCollections>["biometrics"],
  workspaceId: string,
  input: JsonRecord,
) {
  const level = input.cognitiveLoadLevel;
  if (level !== "calm" && level !== "focused" && level !== "high_load" && level !== "low_energy") {
    throw new Error("Choose a supported check-in state.");
  }
  const reference = doc(readings);
  const reading = {
    workspaceId,
    source: input.source === "simulated" || input.source === "wearable_ble" ? input.source : "self_report",
    ...(typeof input.heartRate === "number" ? { heartRate: input.heartRate } : {}),
    ...(typeof input.hrv === "number" ? { hrv: input.hrv } : {}),
    ...(typeof input.stressScore === "number" ? { stressScore: input.stressScore } : {}),
    cognitiveLoadLevel: level as CognitiveLoad,
    recordedAt: typeof input.recordedAt === "string" ? input.recordedAt : currentTime(),
  };
  await setDoc(reference, reading);
  const recent = await getDocs(query(readings, where("workspaceId", "==", workspaceId), limit(100)));
  const cutoff = Date.now() - 30 * 60 * 1000;
  const levels = recent.docs
    .map((item) => item.data())
    .filter((item) => Date.parse(String(item.recordedAt)) >= cutoff)
    .map((item) => item.cognitiveLoadLevel as CognitiveLoad);
  return { reading: { ...reading, id: reference.id }, recommendations: recommendationsFor(levels) };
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

async function createCheckpoint(
  db: Firestore,
  collections: ReturnType<typeof profileCollections>,
  workspaceId: string,
  input: JsonRecord,
) {
  const workspace = await getDoc(doc(collections.workspaces, workspaceId));
  if (!workspace.exists()) throw new Error("Workspace not found.");
  const sessions = collection(db, "localProfiles", collections.profileId, "workspaces", workspaceId, "sessions");
  const activeSessions = await getDocs(query(sessions, where("endedAt", "==", null), limit(1)));
  let sessionId: string;
  let mode: string;
  if (activeSessions.empty) {
    const session = doc(sessions);
    mode = typeof input.mode === "string" ? input.mode : "brain_dump";
    await setDoc(session, { mode, startedAt: currentTime(), endedAt: null });
    sessionId = session.id;
  } else {
    const session = activeSessions.docs[0];
    sessionId = session.id;
    mode = String(session.data().mode ?? "brain_dump");
  }
  const [nodes, connections] = await Promise.all([
    listNodes(collections.nodes, workspaceId),
    listConnections(collections.connections, workspaceId),
  ]);
  const checkpointCollection = collection(sessions, sessionId, "checkpoints");
  const previous = await getDocs(query(checkpointCollection, orderBy("checkpointIndex", "desc"), limit(1)));
  const checkpointIndex = previous.empty ? 0 : Number(previous.docs[0].data().checkpointIndex) + 1;
  const checkpoint = { createdAt: currentTime(), nodes, connections };
  await setDoc(doc(checkpointCollection, String(checkpointIndex)), { checkpointIndex, snapshot: checkpoint });
  return { sessionId, checkpointIndex, checkpoint, mode } satisfies Checkpoint & { checkpoint: unknown };
}

async function restoreCheckpoint(
  db: Firestore,
  collections: ReturnType<typeof profileCollections>,
  workspaceId: string,
  input: JsonRecord,
) {
  const sessionId = requiredString(input.sessionId, "Session id");
  const checkpointIndex = Number(input.checkpointIndex);
  if (!Number.isInteger(checkpointIndex) || checkpointIndex < 0) throw new Error("Checkpoint index is invalid.");
  const checkpointReference = doc(
    db,
    "localProfiles", collections.profileId, "workspaces", workspaceId, "sessions", sessionId, "checkpoints", String(checkpointIndex),
  );
  const checkpoint = await getDoc(checkpointReference);
  if (!checkpoint.exists()) throw new Error("Checkpoint not found.");
  const snapshot = checkpoint.data().snapshot as { nodes?: SpatialNode[]; connections?: NodeConnection[] } | undefined;
  if (!snapshot || !Array.isArray(snapshot.nodes) || !Array.isArray(snapshot.connections) ||
      snapshot.nodes.some((node) => node.workspaceId !== workspaceId) ||
      snapshot.connections.some((edge) => edge.workspaceId !== workspaceId)) {
    throw new Error("Stored checkpoint data is invalid.");
  }
  const [existingNodes, existingConnections] = await Promise.all([
    getDocs(query(collections.nodes, where("workspaceId", "==", workspaceId))),
    getDocs(query(collections.connections, where("workspaceId", "==", workspaceId))),
  ]);
  await deleteDocuments(db, [...existingNodes.docs.map((item) => item.ref), ...existingConnections.docs.map((item) => item.ref)]);
  const writes: Array<{ reference: ReturnType<typeof doc>; data: JsonRecord }> = [];
  for (const node of snapshot.nodes) {
    const { id, ...data } = node;
    if (!id) throw new Error("Stored checkpoint contains a card without an id.");
    writes.push({ reference: doc(collections.nodes, id), data: data as JsonRecord });
  }
  for (const connection of snapshot.connections) {
    const { id, ...data } = connection;
    if (!id) throw new Error("Stored checkpoint contains a connection without an id.");
    writes.push({ reference: doc(collections.connections, id), data: data as JsonRecord });
  }
  for (let start = 0; start < writes.length; start += 450) {
    const batch = writeBatch(db);
    writes.slice(start, start + 450).forEach(({ reference, data }) => batch.set(reference, data));
    await batch.commit();
  }
  return {
    restoredNodeCount: snapshot.nodes.length,
    restoredConnectionCount: snapshot.connections.length,
    checkpointIndex,
  };
}
