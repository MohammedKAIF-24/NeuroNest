import {
  Activity, ArrowLeft, ArrowRight, ArrowUpRight, AudioLines, BookOpen, Check, CheckCheck, CircleHelp,
  ChevronRight, Clock3, Focus, Hand, Headphones, Heart, Lightbulb, Link2,
  LoaderCircle, LockKeyhole, Mic, MicOff, Minus, MoreHorizontal, Move, Pause, Play, Plus,
  RotateCcw, Save, Search, Settings2, ShieldCheck, Sparkles, Sprout, Sun, Type, Undo2,
  Upload, Volume2, WandSparkles, Webcam, X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, patch, post } from "./api";
import type {
  Checkpoint, CognitiveLoad, NodeConnection, NodeType, Preferences, Recommendation,
  SpatialNode, Workspace,
} from "./types";

type Page = "board" | "sessions" | "preferences";
type Dialog = "lecture" | "schedule" | "card" | null;
type RecognitionResult = ArrayLike<{ transcript: string }> & { isFinal?: boolean };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type RecognitionErrorEvent = { error: string };
type RecognitionStopReason = "pause" | "manual" | "error" | "unmount" | "discard" | null;
type DictationTarget = "board" | "session";
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  start: () => void;
  stop: () => void;
};
type RecognitionConstructor = new () => Recognition;
type BrowserWithSpeech = Window & {
  SpeechRecognition?: RecognitionConstructor;
  webkitSpeechRecognition?: RecognitionConstructor;
};
interface HeartRateCharacteristic extends EventTarget {
  value: DataView | null;
  startNotifications: () => Promise<HeartRateCharacteristic>;
}
interface BluetoothService {
  getCharacteristic: (name: string) => Promise<HeartRateCharacteristic>;
}
interface BluetoothServer {
  getPrimaryService: (name: string) => Promise<BluetoothService>;
}
interface BluetoothDevice extends EventTarget {
  name?: string;
  gatt: { connect: () => Promise<BluetoothServer>; disconnect: () => void };
}
interface BluetoothAdapter {
  requestDevice: (options: { filters: Array<{ services: string[] }> }) => Promise<BluetoothDevice>;
}
type NavigatorWithBluetooth = Navigator & { bluetooth?: BluetoothAdapter };

const initialPreferences: Preferences = {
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

const palettes = ["soft", "warm", "high-contrast"] as const;
const typeMeta: Record<NodeType, { label: string; icon: typeof BookOpen; color: string }> = {
  lecture_chunk: { label: "Lecture note", icon: BookOpen, color: "lavender" },
  concept: { label: "Concept", icon: Lightbulb, color: "sky" },
  task_microstep: { label: "Tiny next step", icon: Sprout, color: "peach" },
  schedule_block: { label: "Flexible block", icon: Clock3, color: "mint" },
  voice_note: { label: "Voice thought", icon: AudioLines, color: "blue" },
};

const defaultIdeas = [
  { title: "Working memory", content: "A small mental workspace. It keeps information available while we use it, but its capacity is limited.", type: "concept" as NodeType, x: 100, y: 120, colorToken: "lavender", summary: "A small mental workspace with limited capacity." },
  { title: "Make ideas smaller", content: "Chunking groups related information into meaningful units. Fewer, clearer pieces can be easier to hold in mind.", type: "lecture_chunk" as NodeType, x: 450, y: 70, colorToken: "sky", summary: "Chunking makes related ideas easier to handle." },
  { title: "Take the pressure off", content: "Distractions can make details harder to keep active. A quiet reset or a quick brain-dump can create breathing room.", type: "lecture_chunk" as NodeType, x: 470, y: 350, colorToken: "peach", summary: "A brain-dump can make room for the next thought." },
  { title: "Try one tiny recap", content: "Read one idea, look away, and write a one-sentence summary from memory. Stop whenever you need to.", type: "task_microstep" as NodeType, x: 850, y: 210, colorToken: "mint", summary: "Recall one idea in your own words." },
  { title: "Flexible study block", content: "A gentle anchor, not a deadline. Move it, shorten it, or pause whenever that feels helpful.", type: "schedule_block" as NodeType, x: 120, y: 470, colorToken: "butter", summary: "Low energy · move, shorten, or pause." },
];
const demoIdeas: Array<Pick<SpatialNode, "title" | "content" | "summary" | "type" | "energyLevel" | "colorToken">> = [
  { title: "Spaced repetition", content: "Revisit an idea after a short gap, then gradually leave more time between reviews.", summary: "Return to ideas after growing pauses.", type: "concept", energyLevel: "low", colorToken: "lavender" },
  { title: "Active recall", content: "Close your notes and try to explain one idea from memory before rereading.", summary: "Retrieve an idea before you reread.", type: "lecture_chunk", energyLevel: "medium", colorToken: "sky" },
  { title: "Pomodoro pause", content: "After a focused study block, take a short break to stretch, rest, or get water.", summary: "Take a real pause after focused work.", type: "schedule_block", energyLevel: "low", colorToken: "butter" },
  { title: "One retrieval question", content: "Write one question about today's material, then answer it without looking.", summary: "Make one question from today's notes.", type: "task_microstep", energyLevel: "high", colorToken: "peach" },
  { title: "A question to revisit", content: "What do I remember about this topic without looking at my notes?", summary: "Leave yourself a question for later.", type: "voice_note", energyLevel: "medium", colorToken: "blue" },
  { title: "Next step: review one card", content: "Choose one card to revisit tomorrow and see what comes back to mind.", summary: "Pick one card for a gentle review.", type: "task_microstep", energyLevel: "low", colorToken: "mint" },
];
let initialWorkspaceCreation: Promise<Workspace> | null = null;

function createInitialWorkspace(): Promise<Workspace> {
  if (!initialWorkspaceCreation) {
    const creation = (async () => {
      const { workspace: created } = await post<{ workspace: Workspace }>("/workspaces", {
        title: "My Study Playground",
        description: "A calm place for notes, plans, and small next steps.",
        themePreset: "soft",
        lowStimulationMode: true,
      });
      await Promise.all(defaultIdeas.map((idea, index) => post<{ node: SpatialNode }>(`/workspaces/${created.id}/nodes`, {
        ...idea, orderIndex: index,
      })));
      return created;
    })();
    initialWorkspaceCreation = creation;
    creation.then(
      () => { if (initialWorkspaceCreation === creation) initialWorkspaceCreation = null; },
      () => { if (initialWorkspaceCreation === creation) initialWorkspaceCreation = null; },
    );
  }
  return initialWorkspaceCreation;
}

const loadOptions: Array<{ value: CognitiveLoad; title: string; detail: string }> = [
  { value: "calm", title: "Calm", detail: "I'm feeling settled" },
  { value: "focused", title: "Focused", detail: "Ready to explore" },
  { value: "high_load", title: "A lot right now", detail: "My mind feels full" },
  { value: "low_energy", title: "Low energy", detail: "Let's keep it gentle" },
];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something unexpected happened. Please try again.";
}

function App() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [nodes, setNodes] = useState<SpatialNode[]>([]);
  const [connections, setConnections] = useState<NodeConnection[]>([]);
  const [preferences, setPreferences] = useState<Preferences>(initialPreferences);
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [page, setPage] = useState<Page>("board");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [loadingDemoCards, setLoadingDemoCards] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [filter, setFilter] = useState<NodeType | "all">("all");
  const [zoom, setZoom] = useState(0.82);
  const [pan, setPan] = useState({ x: 18, y: 12 });
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [narrating, setNarrating] = useState(false);
  const [listening, setListening] = useState(false);
  const [dictationMode, setDictationMode] = useState(false);
  const [heardText, setHeardText] = useState("");
  const [voiceReviewOpen, setVoiceReviewOpen] = useState(false);
  const [dictationTarget, setDictationTarget] = useState<DictationTarget>("board");
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraDemo, setCameraDemo] = useState("Camera is off — your space stays yours.");
  const [wearableDevice, setWearableDevice] = useState<BluetoothDevice | null>(null);
  const [wearableStatus, setWearableStatus] = useState("");
  const [sessionMode, setSessionMode] = useState("brain_dump");
  const [sessionNotes, setSessionNotes] = useState("");
  const [narrationText, setNarrationText] = useState("");
  const [narrationPosition, setNarrationPosition] = useState(0);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const viewportRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<Recognition | null>(null);
  const transcriptRef = useRef("");
  const finalSegmentsRef = useRef<string[]>([]);
  const speechBaseTextRef = useRef("");
  const speechPauseTimerRef = useRef<number | null>(null);
  const dictationTargetRef = useRef<DictationTarget>("board");
  const recognitionStopReasonRef = useRef<RecognitionStopReason>(null);
  const panPointerRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const dragRef = useRef<{ id: string; x: number; y: number; nodeX: number; nodeY: number } | null>(null);
  const latestNodesRef = useRef(nodes);
  const latestPanRef = useRef(pan);
  const latestZoomRef = useRef(zoom);
  const wearableLastRecordedRef = useRef(0);
  const reportedLoadRef = useRef<{ level: CognitiveLoad; at: number } | null>(null);
  latestNodesRef.current = nodes;
  latestPanRef.current = pan;
  latestZoomRef.current = zoom;

  const announce = useCallback((text: string) => {
    if (workspace?.lowStimulationMode) return;
    setNotice(text);
    window.setTimeout(() => setNotice((current) => current === text ? "" : current), 3000);
  }, [workspace?.lowStimulationMode]);

  const loadWorkspace = useCallback(async (id: string) => {
    const result = await api<{ workspace: Workspace & { nodes: SpatialNode[]; connections: NodeConnection[] } }>(`/workspaces/${id}`);
    setWorkspace(result.workspace);
    setNodes(result.workspace.nodes);
    setConnections(result.workspace.connections);
    setSelectedId(null);
    setConnectFrom(null);
  }, []);

  const refreshWorkspaces = useCallback(async () => {
    const result = await api<{ workspaces: Workspace[] }>("/workspaces");
    if (result.workspaces.length === 0) {
      const created = await createInitialWorkspace();
      setWorkspaces([created]);
      await loadWorkspace(created.id);
      return;
    }
    setWorkspaces(result.workspaces);
    await loadWorkspace(result.workspaces[0].id);
  }, [loadWorkspace]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<{ workspaces: Workspace[] }>("/workspaces"),
      api<{ preferences: Preferences }>("/preferences"),
    ]).then(async ([workspaceResult, preferenceResult]) => {
      if (!active) return;
      setPreferences(preferenceResult.preferences);
      if (workspaceResult.workspaces.length === 0) {
        const created = await createInitialWorkspace();
        if (!active) return;
        setWorkspaces([created]);
        if (active) await loadWorkspace(created.id);
        return;
      }
      setWorkspaces(workspaceResult.workspaces);
      await loadWorkspace(workspaceResult.workspaces[0].id);
    }).catch((cause: unknown) => { if (active) setError(messageOf(cause)); });
    return () => { active = false; };
  }, [loadWorkspace]);

  useEffect(() => {
    const availableVoices = () => setVoices(window.speechSynthesis?.getVoices() ?? []);
    availableVoices();
    window.speechSynthesis?.addEventListener?.("voiceschanged", availableVoices);
    return () => window.speechSynthesis?.removeEventListener?.("voiceschanged", availableVoices);
  }, []);

  useEffect(() => {
    if (videoRef.current && cameraStream) videoRef.current.srcObject = cameraStream;
  }, [cameraStream]);

  useEffect(() => {
    if (preferences.cameraMode === "simulated") setCameraDemo("Demo mode uses example cues only. No camera is active.");
    else if (preferences.cameraMode === "local_only" && !cameraActive) setCameraDemo("Local preview is off until you choose to enable it.");
    else if (preferences.cameraMode === "off") setCameraDemo("Camera is off — your space stays yours.");
  }, [preferences.cameraMode, cameraActive]);

  useEffect(() => () => cameraStream?.getTracks().forEach((track) => track.stop()), [cameraStream]);

  useEffect(() => () => wearableDevice?.gatt.disconnect(), [wearableDevice]);

  useEffect(() => () => {
    window.speechSynthesis?.cancel();
    if (speechPauseTimerRef.current !== null) window.clearTimeout(speechPauseTimerRef.current);
    recognitionStopReasonRef.current = "unmount";
    recognitionRef.current?.stop();
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--font-scale", String(preferences.fontScale));
    root.style.setProperty("--line-height", String(preferences.lineSpacing));
    root.style.setProperty("--letter-spacing", `${preferences.letterSpacing}px`);
    root.dataset.palette = preferences.sensoryPalette;
    root.dataset.dyslexia = String(preferences.dyslexiaFriendly);
    root.dataset.font = preferences.fontFamily;
    root.dataset.highContrast = String(preferences.sensoryPalette === "high-contrast");
    root.dataset.lowStim = String(workspace?.lowStimulationMode ?? false);
  }, [preferences.fontScale, preferences.sensoryPalette, preferences.lineSpacing, preferences.letterSpacing, preferences.fontFamily, workspace?.lowStimulationMode]);

  const visibleNodes = useMemo(() => nodes.filter((node) =>
    (filter === "all" || node.type === filter) &&
    `${node.title} ${node.summary} ${node.content}`.toLowerCase().includes(search.toLowerCase()),
  ), [nodes, filter, search]);
  const completedCount = nodes.filter((node) => node.status === "completed").length;

  async function createCheckpoint(mode = sessionMode) {
    if (!workspace) return null;
    const result = await post<Checkpoint & { checkpoint: unknown }>(`/workspaces/${workspace.id}/sessions/checkpoint`, { mode });
    setCheckpoints((current) => [...current.slice(-11), result]);
    return result;
  }

  async function restorePrevious() {
    const checkpoint = checkpoints[checkpoints.length - 1];
    if (!workspace || !checkpoint) return;
    setBusy(true);
    try {
      await post(`/workspaces/${workspace.id}/sessions/restore`, {
        sessionId: checkpoint.sessionId,
        checkpointIndex: checkpoint.checkpointIndex,
      });
      setCheckpoints((current) => current.slice(0, -1));
      await loadWorkspace(workspace.id);
      announce("Back to your last checkpoint.");
    } catch (cause) {
      setError(messageOf(cause));
    } finally { setBusy(false); }
  }

  async function changeWorkspace(id: string) {
    setBusy(true);
    try { await loadWorkspace(id); }
    catch (cause) { setError(messageOf(cause)); }
    finally { setBusy(false); }
  }

  async function createWorkspace() {
    setBusy(true);
    try {
      const created = await post<{ workspace: Workspace }>("/workspaces", { title: "A fresh little space", themePreset: "soft" });
      setWorkspaces((current) => [created.workspace, ...current]);
      await loadWorkspace(created.workspace.id);
      announce("A fresh space is ready for ideas.");
    } catch (cause) { setError(messageOf(cause)); }
    finally { setBusy(false); }
  }

  async function updatePreferences(changes: Partial<Preferences>) {
    const next = { ...preferences, ...changes };
    setPreferences(next);
    try {
      const result = await patch<{ preferences: Preferences }>("/preferences", changes);
      setPreferences((current) => ({ ...current, ...result.preferences }));
    } catch (cause) {
      setError(messageOf(cause));
      setPreferences(preferences);
    }
  }

  async function updateNode(id: string, changes: Partial<SpatialNode>, shouldCheckpoint = false) {
    if (!workspace) return;
    if (shouldCheckpoint) await createCheckpoint();
    const result = await patch<{ node: SpatialNode }>(`/nodes/${id}`, changes);
    setNodes((current) => current.map((node) => node.id === id ? result.node : node));
  }

  async function savePositions(ids: string[]) {
    if (!ids.length || !workspace) return;
    const positions = latestNodesRef.current.filter((node) => ids.includes(node.id))
      .map(({ id, x, y }) => ({ id, x, y }));
    try {
      await createCheckpoint();
      const result = await post<{ nodes: SpatialNode[] }>("/nodes/batch-update", { nodes: positions });
      setNodes((current) => current.map((node) => result.nodes.find((updated) => updated.id === node.id) ?? node));
    } catch (cause) { setError(messageOf(cause)); }
  }

  async function removeNode(id: string) {
    if (!workspace) return;
    setBusy(true);
    try {
      await createCheckpoint();
      await api(`/nodes/${id}`, { method: "DELETE" });
      setNodes((current) => current.filter((node) => node.id !== id));
      setConnections((current) => current.filter((edge) => edge.sourceNodeId !== id && edge.targetNodeId !== id));
      setSelectedId(null);
      announce("Card moved out of your space. You can undo that.");
    } catch (cause) { setError(messageOf(cause)); }
    finally { setBusy(false); }
  }

  async function connectNodes(targetId: string) {
    if (!workspace || !connectFrom) return;
    if (connectFrom === targetId) {
      setConnectFrom(null);
      return;
    }
    setBusy(true);
    try {
      await createCheckpoint();
      const result = await post<{ connection: NodeConnection }>(`/workspaces/${workspace.id}/connections`, {
        sourceNodeId: connectFrom, targetNodeId: targetId, relationLabel: "builds on",
      });
      setConnections((current) => [...current, result.connection]);
      setConnectFrom(null);
      announce("A new idea connection is on the board.");
    } catch (cause) { setError(messageOf(cause)); }
    finally { setBusy(false); }
  }

  async function removeConnection(id: string) {
    if (!workspace) return;
    try {
      await createCheckpoint();
      await api(`/workspaces/${workspace.id}/connections?connectionId=${encodeURIComponent(id)}`, { method: "DELETE" });
      setConnections((current) => current.filter((edge) => edge.id !== id));
    } catch (cause) { setError(messageOf(cause)); }
  }

  async function offload(text: string, kind: "lecture" | "schedule") {
    if (!workspace || !text.trim()) return;
    setBusy(true);
    setError("");
    try {
      await createCheckpoint();
      if (kind === "lecture") {
        const result = await post<{ nodes: SpatialNode[]; source: string }>(`/workspaces/${workspace.id}/offload/lecture`, {
          text: text.trim(), useLlm: false,
        });
        setNodes((current) => [...current, ...result.nodes]);
        announce(`${result.nodes.length} gentle-sized idea cards added.`);
      } else {
        const result = await post<{ nodes: SpatialNode[] }>(`/workspaces/${workspace.id}/offload/schedule`, { text: text.trim() });
        setNodes((current) => [...current, ...result.nodes]);
        announce(`${result.nodes.length} flexible blocks added to your board.`);
      }
      setDialog(null);
      setSearch("");
      setFilter("all");
    } catch (cause) { setError(messageOf(cause)); }
    finally { setBusy(false); }
  }

  async function createCard(title: string, content: string) {
    if (!workspace || !title.trim()) return;
    setBusy(true);
    try {
      await createCheckpoint();
      const result = await post<{ node: SpatialNode }>(`/workspaces/${workspace.id}/nodes`, {
        type: "concept",
        title: title.trim(),
        content: content.trim(),
        summary: content.trim().slice(0, 120),
        x: 220 + (nodes.length % 4) * 90,
        y: 140 + (nodes.length % 4) * 60,
        colorToken: "lavender",
        orderIndex: nodes.length,
      });
      setNodes((current) => [...current, result.node]);
      setSelectedId(result.node.id);
      setDialog(null);
      announce("A new idea has a home.");
    } catch (cause) { setError(messageOf(cause)); }
    finally { setBusy(false); }
  }

  async function loadDemoCards() {
    if (!workspace || loadingDemoCards) return;
    setLoadingDemoCards(true);
    setError("");
    const existingTitles = new Set(nodes.map((node) => node.title.trim().toLowerCase()));
    const missingIdeas = demoIdeas.filter((idea) => !existingTitles.has(idea.title.toLowerCase()));
    let addedCount = 0;
    try {
      if (missingIdeas.length) await createCheckpoint();
      for (const [index, idea] of missingIdeas.entries()) {
        const orderIndex = nodes.length + index;
        const result = await post<{ node: SpatialNode }>(`/workspaces/${workspace.id}/nodes`, {
          ...idea,
          x: 100 + (orderIndex % 3) * 350,
          y: 100 + Math.floor(orderIndex / 3) * 250,
          orderIndex,
        });
        existingTitles.add(idea.title.toLowerCase());
        setNodes((current) => [...current, result.node]);
        addedCount += 1;
      }
      const message = addedCount
        ? `Added ${addedCount} demo cards to your board.`
        : "These demo cards are already on your board.";
      setNotice(message);
      window.setTimeout(() => setNotice((current) => current === message ? "" : current), 3000);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setLoadingDemoCards(false);
    }
  }

  function renderDemoCardsButton() {
    return <button className="button button-quiet" onClick={() => void loadDemoCards()} disabled={loadingDemoCards || busy}>
      {loadingDemoCards ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />}
      {loadingDemoCards ? "Loading demo cards…" : "Load Demo Cards"}
    </button>;
  }

  async function startSession(mode: string) {
    setSessionMode(mode);
    setPage("sessions");
    try {
      await post(`/workspaces/${workspace?.id}/sessions/checkpoint`, { mode });
      announce("Session ready. Start anywhere, and pause whenever you like.");
    } catch (cause) { setError(messageOf(cause)); }
  }

  async function saveSessionNote() {
    if (!sessionNotes.trim() || !workspace) return;
    setBusy(true);
    try {
      await createCheckpoint(sessionMode);
      const result = await post<{ node: SpatialNode }>(`/workspaces/${workspace.id}/voice/dictate`, {
        text: sessionNotes.trim(),
        title: "A thought from this session",
      });
      setNodes((current) => [...current, result.node]);
      setSessionNotes("");
      announce("Captured and saved to your idea space.");
    } catch (cause) { setError(messageOf(cause)); }
    finally { setBusy(false); }
  }

  async function recordLoad(
    level: CognitiveLoad,
    source: "self_report" | "simulated" | "wearable_ble" = "self_report",
    heartRate?: number,
  ) {
    if (!workspace) return;
    if (source !== "wearable_ble") reportedLoadRef.current = { level, at: Date.now() };
    try {
      const result = await post<{ recommendations: Recommendation[] }>(`/workspaces/${workspace.id}/biometrics`, {
        cognitiveLoadLevel: level,
        source,
        ...(source === "simulated" ? { heartRate: level === "high_load" ? 98 : 72, hrv: level === "high_load" ? 29 : 54 } : {}),
        ...(source === "wearable_ble" && heartRate ? { heartRate } : {}),
      });
      setRecommendations(result.recommendations);
      if (source !== "wearable_ble") announce(source === "simulated" ? "Demo state recorded locally." : "Check-in saved privately.");
    } catch (cause) { setError(messageOf(cause)); }
  }

  async function connectHeartRateMonitor() {
    const bluetooth = (navigator as NavigatorWithBluetooth).bluetooth;
    if (!bluetooth) {
      setError("Web Bluetooth is not available in this browser. You can still use the simulator.");
      return;
    }
    try {
      wearableDevice?.gatt.disconnect();
      const device = await bluetooth.requestDevice({ filters: [{ services: ["heart_rate"] }] });
      setWearableStatus(`Connecting to ${device.name ?? "heart-rate monitor"}…`);
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService("heart_rate");
      const characteristic = await service.getCharacteristic("heart_rate_measurement");
      await characteristic.startNotifications();
      characteristic.addEventListener("characteristicvaluechanged", () => {
        const measurement = characteristic.value;
        if (!measurement) return;
        const flags = measurement.getUint8(0);
        const uses16BitRate = (flags & 1) !== 0;
        if (measurement.byteLength < (uses16BitRate ? 3 : 2)) return;
        const heartRate = uses16BitRate ? measurement.getUint16(1, true) : measurement.getUint8(1);
        if (heartRate < 25 || heartRate > 240) {
          setWearableStatus("Received an unsupported heart-rate value; no reading was saved.");
          return;
        }
        const reported = reportedLoadRef.current;
        if (!reported || Date.now() - reported.at > 30 * 60 * 1000) {
          setWearableStatus(`Connected locally · ${heartRate} bpm. Choose a check-in before saving readings.`);
          return;
        }
        setWearableStatus(`Connected locally · ${heartRate} bpm. Readings are saved with your self-report.`);
        if (Date.now() - wearableLastRecordedRef.current >= 15000) {
          wearableLastRecordedRef.current = Date.now();
          void recordLoad(reported.level, "wearable_ble", heartRate);
        }
      });
      device.addEventListener("gattserverdisconnected", () => {
        setWearableDevice(null);
        setWearableStatus("Wearable disconnected.");
      });
      setWearableDevice(device);
      await updatePreferences({ biometricsMode: "bluetooth" });
      setWearableStatus(`Connected locally · ${device.name ?? "heart-rate monitor"}.`);
    } catch (cause) {
      setWearableStatus("");
      setError(messageOf(cause));
    }
  }

  async function changeBiometricsMode(mode: Preferences["biometricsMode"]) {
    if (mode === "bluetooth") {
      await connectHeartRateMonitor();
      return;
    }
    wearableDevice?.gatt.disconnect();
    setWearableDevice(null);
    setWearableStatus("");
    await updatePreferences({ biometricsMode: mode });
  }

  async function changeCameraMode(mode: Preferences["cameraMode"]) {
    if (!workspace) return;
    if (mode === "local_only") {
      if (preferences.cameraMode === "local_only" && cameraStream) return;
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Camera preview is not available in this browser.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
        setCameraStream(stream);
        setCameraActive(true);
        await updatePreferences({ cameraMode: "local_only" });
        setCameraDemo("Camera preview stays on this device. No frames are sent or stored.");
      } catch (cause) {
        setError(messageOf(cause));
        setCameraDemo("Camera permission was not granted.");
      }
      return;
    }
    if (cameraStream) {
      cameraStream?.getTracks().forEach((track) => track.stop());
      setCameraStream(null);
      setCameraActive(false);
    }
    await updatePreferences({ cameraMode: mode });
    setCameraDemo(mode === "simulated" ? "Demo mode uses example cues only. No camera is active." : "Camera is off — your space stays yours.");
  }

  function runNarrator(text: string, rate = preferences.narratorRate) {
    if (!("speechSynthesis" in window) || !text.trim()) {
      setError("Narration is not available in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = rate;
    utterance.pitch = preferences.narratorPitch;
    const voice = voices.find((candidate) => candidate.name === preferences.narratorVoice);
    if (voice) utterance.voice = voice;
    setNarrationText(text);
    setNarrationPosition(0);
    utterance.onboundary = (event) => {
      if (preferences.narratorHighlight) setNarrationPosition(event.charIndex);
    };
    utterance.onend = () => { setNarrating(false); setNarrationText(""); };
    utterance.onerror = () => { setNarrating(false); setError("Narration stopped. Please try again."); };
    window.speechSynthesis.speak(utterance);
    setNarrating(true);
  }

  async function processVoice(text: string, isDictation: boolean) {
    if (!workspace || !text.trim()) return;
    setHeardText(text);
    if (isDictation) {
      setBusy(true);
      try {
        const result = await post<{ node: SpatialNode }>(`/workspaces/${workspace.id}/voice/dictate`, { text });
        setNodes((current) => [...current, result.node]);
        setVoiceReviewOpen(false);
        setDictationMode(false);
        transcriptRef.current = "";
        finalSegmentsRef.current = [];
        speechBaseTextRef.current = "";
        announce("Voice thought caught and added to your board.");
      } catch (cause) { setError(messageOf(cause)); }
      finally { setBusy(false); }
      return;
    }
    try {
      const result = await post<{ action: { type: string; title?: string; content?: string; durationMinutes?: number; recognizedText?: string } }>(
        `/workspaces/${workspace.id}/voice/command`, { text },
      );
      const action = result.action;
      if (action.type === "create_card") await createCard(action.title ?? "New idea", action.content ?? "");
      else if (action.type === "create_break_block") await offload(`${action.durationMinutes ?? 5} minute gentle reset break`, "schedule");
      else if (action.type === "checkpoint_session") {
        const checkpoint = await createCheckpoint();
        if (checkpoint) announce("A safe place is saved for your ideas.");
      } else if (action.type === "slow_narrator") {
        const nextRate = Math.max(0.5, preferences.narratorRate - 0.15);
        await updatePreferences({ narratorRate: nextRate });
        if (narrating && narrationText) runNarrator(narrationText, nextRate);
        announce("Narrator pace softened.");
      } else if (action.type === "next_step") {
        const next = nodes.find((node) => node.type === "task_microstep" && node.status !== "completed")
          ?? nodes.find((node) => node.status !== "completed");
        if (next) {
          setSelectedId(next.id);
          setPage("board");
          announce(`A possible next step: ${next.title}. You can change your mind any time.`);
        } else announce("Your board is clear for now. You can pause here.");
      } else if (action.type === "summarize_workspace") {
        const clusterIds = new Set(selectedId ? [selectedId] : []);
        if (selectedId && /\bcluster\b/i.test(text)) {
          for (const connection of connections) {
            if (connection.sourceNodeId === selectedId) clusterIds.add(connection.targetNodeId);
            if (connection.targetNodeId === selectedId) clusterIds.add(connection.sourceNodeId);
          }
        }
        const summaryNodes = clusterIds.size ? nodes.filter((node) => clusterIds.has(node.id)) : nodes;
        runNarrator(summaryNodes.map((node) => `${node.title}. ${node.summary}`).join(". "));
      } else announce(`Heard: “${action.recognizedText ?? text}” — try “create card called…” or “take a break.”`);
    } catch (cause) { setError(messageOf(cause)); }
  }

  function clearSpeechPauseTimer() {
    if (speechPauseTimerRef.current !== null) {
      window.clearTimeout(speechPauseTimerRef.current);
      speechPauseTimerRef.current = null;
    }
  }

  function stopRecognition(reason: Exclude<RecognitionStopReason, null>) {
    clearSpeechPauseTimer();
    recognitionStopReasonRef.current = reason;
    recognitionRef.current?.stop();
  }

  function discardThought() {
    if (listening) stopRecognition("discard");
    else clearSpeechPauseTimer();
    transcriptRef.current = "";
    finalSegmentsRef.current = [];
    speechBaseTextRef.current = "";
    setHeardText("");
    if (dictationTargetRef.current === "session") setSessionNotes("");
    setVoiceReviewOpen(false);
    setDictationMode(false);
  }

  function toggleListening(isDictation: boolean) {
    if (listening) {
      stopRecognition("manual");
      return;
    }
    if (!isDictation && !preferences.voiceCommandsEnabled) {
      setError("Voice commands are turned off. You can still dictate a thought.");
      return;
    }
    const SpeechRecognition = (window as BrowserWithSpeech).SpeechRecognition ?? (window as BrowserWithSpeech).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError("Speech recognition is not available in this browser. You can still add a written note.");
      return;
    }
    const target: DictationTarget = page === "sessions" ? "session" : "board";
    const recognition = new SpeechRecognition();
    recognition.lang = navigator.language;
    recognition.continuous = true;
    recognition.interimResults = true;
    const startingText = isDictation && target === "session" ? sessionNotes.trim() : "";
    dictationTargetRef.current = target;
    setDictationTarget(target);
    setDictationMode(isDictation);
    setVoiceReviewOpen(isDictation && target === "board");
    speechBaseTextRef.current = startingText;
    transcriptRef.current = startingText;
    finalSegmentsRef.current = [];
    recognitionStopReasonRef.current = null;
    setHeardText(startingText);
    recognition.onresult = (event) => {
      let interim = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const phrase = result[0]?.transcript?.trim() ?? "";
        if (result.isFinal) finalSegmentsRef.current[index] = phrase;
        else if (phrase) interim += `${phrase} `;
      }
      const finalText = finalSegmentsRef.current.filter(Boolean).join(" ");
      const transcript = [speechBaseTextRef.current, finalText, interim.trim()]
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      transcriptRef.current = transcript;
      setHeardText(transcript);
      if (isDictation && target === "session") setSessionNotes(transcript);
      clearSpeechPauseTimer();
      speechPauseTimerRef.current = window.setTimeout(() => stopRecognition("pause"), 1500);
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      clearSpeechPauseTimer();
      const reason = recognitionStopReasonRef.current ?? "pause";
      recognitionStopReasonRef.current = null;
      setListening(false);
      if (reason === "unmount" || reason === "discard") return;
      const transcript = transcriptRef.current.trim();
      transcriptRef.current = transcript;
      setHeardText(transcript);
      if (isDictation) {
        if (target === "session") setSessionNotes(transcript);
        else setVoiceReviewOpen(true);
      } else if (reason !== "error" && transcript) {
        void processVoice(transcript, false);
      }
    };
    recognition.onerror = (event) => {
      if (recognitionStopReasonRef.current === "manual" || recognitionStopReasonRef.current === "pause" ||
          recognitionStopReasonRef.current === "unmount" || recognitionStopReasonRef.current === "discard") return;
      const messages: Record<string, string> = {
        "not-allowed": "Microphone access is blocked. Allow it in your browser's site settings.",
        "no-speech": "I didn't hear anything. Try again.",
        network: "Speech recognition couldn't reach its service. Brave often blocks this. Try Chrome or Edge.",
      };
      setError(messages[event.error] ?? "Speech recognition stopped. Check your microphone settings and try again.");
      clearSpeechPauseTimer();
      recognitionStopReasonRef.current = "error";
    };
    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch (cause) {
      recognitionRef.current = null;
      setListening(false);
      setError(messageOf(cause));
    }
  }

  function handleBoardPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    const target = event.target;
    const boardSurface = target === event.currentTarget ||
      (target instanceof Element && Boolean(target.closest(".canvas-stage")) && !target.closest(".idea-card, button, .edge-group"));
    if (!boardSurface || dragRef.current || !viewportRef.current) return;
    panPointerRef.current = { id: event.pointerId, x: event.clientX - latestPanRef.current.x, y: event.clientY - latestPanRef.current.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleBoardPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const pointer = panPointerRef.current;
    if (pointer?.id === event.pointerId) {
      setPan({ x: event.clientX - pointer.x, y: event.clientY - pointer.y });
      return;
    }
    const drag = dragRef.current;
    if (!drag) return;
    const dx = (event.clientX - drag.x) / latestZoomRef.current;
    const dy = (event.clientY - drag.y) / latestZoomRef.current;
    const updated = latestNodesRef.current.map((node) =>
      node.id === drag.id ? { ...node, x: drag.nodeX + dx, y: drag.nodeY + dy } : node,
    );
    latestNodesRef.current = updated;
    setNodes(updated);
  }

  async function handleBoardPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    if (panPointerRef.current?.id === event.pointerId) panPointerRef.current = null;
    if (dragRef.current) {
      const id = dragRef.current.id;
      dragRef.current = null;
      await savePositions([id]);
    }
  }

  function startCardDrag(event: React.PointerEvent<HTMLElement>, node: SpatialNode) {
    if ((event.target as HTMLElement).closest("button")) return;
    event.stopPropagation();
    if (connectFrom) {
      void connectNodes(node.id);
      return;
    }
    setSelectedId(node.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { id: node.id, x: event.clientX, y: event.clientY, nodeX: node.x, nodeY: node.y };
  }

  function zoomBoard(delta: number, anchor?: { x: number; y: number }) {
    const current = latestZoomRef.current;
    const next = Math.max(0.45, Math.min(1.35, current * delta));
    if (anchor && viewportRef.current) {
      const rect = viewportRef.current.getBoundingClientRect();
      const originX = anchor.x - rect.left;
      const originY = anchor.y - rect.top;
      const ratio = next / current;
      setPan({ x: originX - (originX - latestPanRef.current.x) * ratio, y: originY - (originY - latestPanRef.current.y) * ratio });
    }
    setZoom(next);
  }

  function handleWheel(event: React.WheelEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      zoomBoard(event.deltaY < 0 ? 1.06 : 0.94, { x: event.clientX, y: event.clientY });
    } else if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      setPan((current) => ({ ...current, x: current.x - (event.deltaX || event.deltaY) }));
    } else if (event.target === event.currentTarget) {
      setPan((current) => ({ ...current, y: current.y - event.deltaY }));
    }
  }

  function renderBoard() {
    const emptyState = filter === "schedule_block" && !nodes.some((node) => node.type === "schedule_block")
      ? "planner"
      : nodes.length === 0 ? "board" : "filtered";
    return (
      <section className="board-panel" aria-label="Spatial idea board">
        <div className="board-heading">
          <div>
            <div className="eyebrow"><span className="eyebrow-dot" /> {filter === "schedule_block" ? "A flexible plan" : "YOUR THOUGHTS, SPREAD OUT"}</div>
            <h1>{filter === "schedule_block" ? "A plan that can bend." : "A little room to think."}</h1>
            <p>{filter === "schedule_block" ? "Add flexible blocks as gentle anchors, not deadlines." : "Move an idea. Link two thoughts. Leave the rest for later."}</p>
          </div>
          <div className="board-heading-actions">
            <button className="button button-quiet" onClick={restorePrevious} disabled={!checkpoints.length || busy} title="Restore last checkpoint (Ctrl/Cmd + Z)"><Undo2 size={16} /> Undo</button>
            {renderDemoCardsButton()}
            <button className="button button-soft" onClick={() => setDialog("card")}><Plus size={16} /> New thought</button>
          </div>
        </div>
        <div className="board-tools">
          <div className="filter-list" aria-label="Filter idea cards">
            {(["all", "lecture_chunk", "concept", "task_microstep", "schedule_block"] as const).map((item) => (
              <button key={item} className={`filter-chip ${filter === item ? "active" : ""}`} onClick={() => setFilter(item)}>
                {item === "all" ? "Everything" : item === "lecture_chunk" ? "Notes" : item === "task_microstep" ? "Tiny steps" : item === "schedule_block" ? "Flexible blocks" : "Concepts"}
                {item === "all" && <span className="chip-count">{nodes.length}</span>}
              </button>
            ))}
          </div>
          <div className="board-control-group">
            <button className={`icon-button ${connectFrom ? "is-selected" : ""}`} onClick={() => {
              if (!selectedId) { announce("Choose a card first, then connect it to another."); return; }
              setConnectFrom((current) => current ? null : selectedId);
              announce(connectFrom ? "Connection mode off." : "Choose another card to connect these ideas.");
            }} aria-label="Connect selected idea">{connectFrom ? <X size={15} /> : <Link2 size={15} />}</button>
            <button className="icon-button" onClick={() => zoomBoard(0.9)} aria-label="Zoom out"><Minus size={15} /></button>
            <span className="zoom-label">{Math.round(zoom * 100)}%</span>
            <button className="icon-button" onClick={() => zoomBoard(1.1)} aria-label="Zoom in"><Plus size={15} /></button>
            <button className="icon-button" onClick={() => { setZoom(0.82); setPan({ x: 18, y: 12 }); }} aria-label="Reset canvas"><Focus size={15} /></button>
          </div>
        </div>
        {connectFrom && <div className="connection-hint"><Link2 size={14} /> Select a second thought to draw a connection. <button onClick={() => setConnectFrom(null)}>Cancel</button></div>}
        <div
          ref={viewportRef}
          className="board-viewport"
          onPointerDown={handleBoardPointerDown}
          onPointerMove={handleBoardPointerMove}
          onPointerUp={handleBoardPointerUp}
          onPointerCancel={handleBoardPointerUp}
          onWheel={handleWheel}
          onClick={(event) => { if (event.target === event.currentTarget) setSelectedId(null); }}
          role="application"
          aria-label="Drag cards to move them. Hold Ctrl or Command and scroll to zoom."
        >
          <div className="canvas-dust" />
          <div className="canvas-stage" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
            <svg className="connection-layer" width="1800" height="1350" aria-label="Idea connections">
              <defs><marker id="arrowhead" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#9d96ae" /></marker></defs>
              {connections.map((connection) => {
                const source = nodes.find((node) => node.id === connection.sourceNodeId);
                const target = nodes.find((node) => node.id === connection.targetNodeId);
                if (!source || !target) return null;
                const x1 = source.x + source.width / 2;
                const y1 = source.y + source.height / 2;
                const x2 = target.x + target.width / 2;
                const y2 = target.y + target.height / 2;
                return <g key={connection.id} className="edge-group">
                  <path d={`M ${x1} ${y1} C ${x1 + (x2 - x1) / 2} ${y1}, ${x1 + (x2 - x1) / 2} ${y2}, ${x2} ${y2}`} className="edge-line" markerEnd="url(#arrowhead)" />
                  <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 8} className="edge-label">{connection.relationLabel}</text>
                  <foreignObject x={(x1 + x2) / 2 - 10} y={(y1 + y2) / 2 - 22} width="22" height="22">
                    <button className="edge-remove" title="Remove connection" onClick={() => void removeConnection(connection.id)}>×</button>
                  </foreignObject>
                </g>;
              })}
            </svg>
            {visibleNodes.map((node) => {
              const MetaIcon = typeMeta[node.type]?.icon ?? Lightbulb;
              return <article
                key={node.id}
                className={`idea-card card-${node.colorToken} ${selectedId === node.id ? "is-active" : ""} ${node.status === "completed" ? "is-complete" : ""} ${connectFrom === node.id ? "is-source" : ""}`}
                data-node-type={node.type}
                style={{ left: node.x, top: node.y, width: node.width, minHeight: node.height }}
                onPointerDown={(event) => startCardDrag(event, node)}
                onClick={() => {
                  if (connectFrom && connectFrom !== node.id) { void connectNodes(node.id); return; }
                  setSelectedId(node.id);
                }}
                role="button"
                tabIndex={0}
                aria-label={`${node.title}. ${node.summary}`}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") setSelectedId(node.id);
                  if (event.key === "Delete" && selectedId === node.id) void removeNode(node.id);
                }}
              >
                <div className="card-topline">
                  <span className="card-kind"><MetaIcon size={13} /> {typeMeta[node.type]?.label ?? "Idea"}</span>
                  <button className="card-menu" title="Remove this card" aria-label={`Remove ${node.title}`} onClick={(event) => { event.stopPropagation(); void removeNode(node.id); }}><MoreHorizontal size={16} /></button>
                </div>
                <h3>{node.title}</h3>
                <p className="card-summary">{node.summary || node.content}</p>
                <div className="card-footer">
                  <span className={`energy-tag energy-${node.energyLevel}`}><span /> {node.energyLevel} energy</span>
                  <button className="complete-button" aria-label={`Read ${node.title} aloud`} title={`Read ${node.title} aloud`} onClick={(event) => { event.stopPropagation(); runNarrator(`${node.title}. ${node.content || node.summary}`); }}><Volume2 size={12} /></button>
                  <button
                    className={`complete-button ${node.status === "completed" ? "checked" : ""}`}
                    onClick={(event) => { event.stopPropagation(); void updateNode(node.id, { status: node.status === "completed" ? "active" : "completed" }, true); }}
                    title={node.status === "completed" ? "Mark as in progress" : "Mark as complete"}
                  >{node.status === "completed" ? <Check size={12} /> : <CheckCheck size={12} />}</button>
                </div>
              </article>;
            })}
            <button className="canvas-add" style={{ left: 1110, top: 170 }} onClick={() => setDialog("card")}><Plus size={15} /> another thought</button>
          </div>
          {visibleNodes.length === 0 && <div className="canvas-empty-overlay">
            <section className="canvas-empty" role="region" aria-labelledby="canvas-empty-heading">
              <strong id="canvas-empty-heading">{emptyState === "planner" ? "Your plan is open." : emptyState === "board" ? "Your board is empty." : "No cards match this view."}</strong>
              <span>{emptyState === "planner" ? "Add a flexible block as a gentle anchor, not a deadline." : emptyState === "board" ? "Capture a thought, or start with a few examples." : "Show all cards to clear the current search and filter."}</span>
              <div className="canvas-empty-actions">
                {emptyState === "planner"
                  ? <button className="button button-primary" onClick={() => setDialog("schedule")}><Plus size={15} /> Add a block</button>
                  : emptyState === "board"
                    ? <>
                      <button className="button button-quiet" onClick={() => toggleListening(true)}><Mic size={15} /> Say a thought</button>
                      {renderDemoCardsButton()}
                    </>
                    : <button className="button button-quiet" onClick={() => { setFilter("all"); setSearch(""); }}>Show all cards</button>}
              </div>
            </section>
          </div>}
          <div className="canvas-compass"><Move size={13} /> Drag anywhere to explore</div>
        </div>
        <div className="board-footnote"><span><span className="status-dot" /> Saved as you go</span><span><LockKeyhole size={13} /> Your notes stay in your workspace</span><span>{completedCount} of {nodes.length} thoughts gently finished</span></div>
      </section>
    );
  }

  function renderSessions() {
    const sessionModes = [
      { id: "brain_dump", title: "Brain-dump garden", detail: "Let the thoughts out. Sort them later.", icon: Sprout, tone: "lilac" },
      { id: "concept_cluster", title: "Find the connections", detail: "Notice how ideas might fit together.", icon: Link2, tone: "sage" },
      { id: "micro_steps", title: "One tiny next step", detail: "Make a big task feel more approachable.", icon: ArrowRight, tone: "peach" },
      { id: "guided_review", title: "A gentle recap", detail: "Revisit one idea, in your own time.", icon: BookOpen, tone: "butter" },
    ];
    const active = sessionModes.find((mode) => mode.id === sessionMode) ?? sessionModes[0];
    const ActiveIcon = active.icon;
    return <section className="page-panel sessions-panel">
      <div className="board-heading">
        <div><div className="eyebrow"><span className="eyebrow-dot" /> GO AT YOUR OWN PACE</div><h1>A softer kind of session.</h1><p>No timer. No streaks. There isn't one right way to begin.</p></div>
        <button className="button button-quiet" onClick={() => setPage("board")}><ArrowLeft size={15} /> Back to board</button>
      </div>
      <div className="session-layout">
        <div className="session-choice-list">
          <div className="section-kicker">PICK A STARTING POINT</div>
          {sessionModes.map((mode) => {
            const Icon = mode.icon;
            return <button key={mode.id} className={`session-choice ${sessionMode === mode.id ? "selected" : ""}`} onClick={() => void startSession(mode.id)}>
              <span className={`session-choice-icon ${mode.tone}`}><Icon size={19} /></span><span><strong>{mode.title}</strong><small>{mode.detail}</small></span><ChevronRight size={16} />
            </button>;
          })}
          <div className="session-reassurance"><Heart size={16} /><span>Pause, change direction, or stop whenever you'd like.</span></div>
        </div>
        <div className={`session-workspace session-${active.tone}`}>
          <div className="session-workspace-top"><span className="live-session"><span /> SESSION SPACE</span><button className="icon-button" aria-label="Session settings"><Settings2 size={16} /></button></div>
          <span className="session-big-icon"><ActiveIcon size={25} /></span>
          <h2>{sessionMode === "brain_dump" ? "What’s taking up space?" : sessionMode === "concept_cluster" ? "What feels connected?" : sessionMode === "micro_steps" ? "What would a gentler first step be?" : "Which idea feels ready to revisit?"}</h2>
          <p>Write in fragments, make a list, or just leave yourself a small reminder. You don't need to make it neat.</p>
          <p className="session-save-hint">Keep this thought will save it as a card on your idea board.</p>
          <label className="sr-only" htmlFor="session-notes">Your thought</label>
          <textarea id="session-notes" className="session-textarea" placeholder="Let it land here, just as it is…" value={sessionNotes} onChange={(event) => {
            setSessionNotes(event.target.value);
            if (dictationTargetRef.current === "session") transcriptRef.current = event.target.value;
          }} />
          <div className="session-actions">
            <button className="button button-quiet" onClick={() => toggleListening(true)}><Mic size={15} /> Say a thought</button>
            {sessionNotes.trim() && <button className="button button-quiet" onClick={discardThought} disabled={busy}>Discard</button>}
            <button className="button button-soft" onClick={() => void saveSessionNote()} disabled={!sessionNotes.trim() || busy}><Save size={15} /> Keep this thought</button>
          </div>
          <div className="session-footer"><ShieldCheck size={14} /> Nothing is timed or scored. This is your space.</div>
        </div>
      </div>
    </section>;
  }

  function renderPreferences() {
    return <section className="page-panel preferences-panel">
      <div className="board-heading"><div><div className="eyebrow"><span className="eyebrow-dot" /> MAKE THE SPACE YOURS</div><h1>Small comforts, your way.</h1><p>Change anything here, and keep only what feels useful.</p></div></div>
      <div className="preferences-grid">
        <section className="settings-card">
          <div className="settings-heading"><span className="settings-icon lilac"><Sun size={18} /></span><div><h2>Light & colour</h2><p>Set the tone of your space.</p></div></div>
          <div className="setting-row"><div><strong>Colour palette</strong><small>Warm, quiet tones with soft edges.</small></div><div className="palette-options">
            {palettes.map((palette) => <button key={palette} className={`palette-option palette-${palette} ${preferences.sensoryPalette === palette ? "active" : ""}`} onClick={() => void updatePreferences({ sensoryPalette: palette })} aria-pressed={preferences.sensoryPalette === palette}>{palette === "high-contrast" ? "Clear" : palette === "warm" ? "Warm" : "Soft"}{preferences.sensoryPalette === palette && <Check size={13} />}</button>)}
          </div></div>
          <div className="setting-row"><div><strong>Low-stimulation mode</strong><small>Less movement, fewer visual distractions.</small></div><button className={`switch ${workspace?.lowStimulationMode ? "on" : ""}`} aria-checked={workspace?.lowStimulationMode ?? false} role="switch" onClick={async () => {
            if (!workspace) return;
            const next = !workspace.lowStimulationMode;
            setWorkspace({ ...workspace, lowStimulationMode: next });
            try { await patch(`/workspaces/${workspace.id}`, { lowStimulationMode: next }); }
            catch (cause) { setWorkspace(workspace); setError(messageOf(cause)); }
          }}><span /></button></div>
          <div className="setting-row"><div><strong>High contrast details</strong><small>A little more definition for text and cards.</small></div><button className={`switch ${preferences.sensoryPalette === "high-contrast" ? "on" : ""}`} role="switch" aria-checked={preferences.sensoryPalette === "high-contrast"} onClick={() => void updatePreferences({ sensoryPalette: preferences.sensoryPalette === "high-contrast" ? "soft" : "high-contrast" })}><span /></button></div>
        </section>
        <section className="settings-card">
          <div className="settings-heading"><span className="settings-icon peach"><Type size={18} /></span><div><h2>Reading comfort</h2><p>Adjust the page to meet you where you are.</p></div></div>
          <div className="slider-setting"><div className="setting-label"><strong>Text size</strong><span>{Math.round(preferences.fontScale * 100)}%</span></div><input type="range" min="0.85" max="1.3" step="0.05" value={preferences.fontScale} onChange={(event) => void updatePreferences({ fontScale: Number(event.target.value) })} /></div>
          <div className="slider-setting"><div className="setting-label"><strong>Line spacing</strong><span>{preferences.lineSpacing.toFixed(2)}</span></div><input type="range" min="1.4" max="2.1" step="0.05" value={preferences.lineSpacing} onChange={(event) => void updatePreferences({ lineSpacing: Number(event.target.value) })} /></div>
          <div className="slider-setting"><div className="setting-label"><strong>Letter spacing</strong><span>{preferences.letterSpacing.toFixed(1)} px</span></div><input type="range" min="0" max="1.5" step="0.1" value={preferences.letterSpacing} onChange={(event) => void updatePreferences({ letterSpacing: Number(event.target.value) })} /></div>
          <div className="setting-row"><div><strong>Font style</strong><small>Choose the shape that feels most comfortable.</small></div><select className="voice-select" value={preferences.fontFamily} onChange={(event) => void updatePreferences({ fontFamily: event.target.value as Preferences["fontFamily"] })}><option value="system">System sans</option><option value="humanist">Humanist sans</option><option value="serif">Soft serif</option></select></div>
          <div className="setting-row"><div><strong>Dyslexia-friendly spacing</strong><small>Use distinct letter shapes and wider spacing.</small></div><button className={`switch ${preferences.dyslexiaFriendly ? "on" : ""}`} role="switch" aria-checked={preferences.dyslexiaFriendly} onClick={() => void updatePreferences({ dyslexiaFriendly: !preferences.dyslexiaFriendly })}><span /></button></div>
        </section>
        <section className="settings-card">
          <div className="settings-heading"><span className="settings-icon sage"><Headphones size={18} /></span><div><h2>Listen along</h2><p>Set up a narrator that feels comfortable.</p></div></div>
          <div className="slider-setting"><div className="setting-label"><strong>Speaking pace</strong><span>{preferences.narratorRate.toFixed(2)}×</span></div><input type="range" min="0.5" max="1.6" step="0.05" value={preferences.narratorRate} onChange={(event) => void updatePreferences({ narratorRate: Number(event.target.value) })} /></div>
          <div className="slider-setting"><div className="setting-label"><strong>Voice pitch</strong><span>{preferences.narratorPitch.toFixed(2)}</span></div><input type="range" min="0.6" max="1.4" step="0.05" value={preferences.narratorPitch} onChange={(event) => void updatePreferences({ narratorPitch: Number(event.target.value) })} /></div>
          <div className="setting-row"><div><strong>Voice</strong><small>Choose an available voice on your device.</small></div><select className="voice-select" value={preferences.narratorVoice} onChange={(event) => void updatePreferences({ narratorVoice: event.target.value })}><option value="default">Default voice</option>{voices.map((voice) => <option value={voice.name} key={voice.name}>{voice.name}</option>)}</select></div>
          <div className="setting-row"><div><strong>Highlight words as they speak</strong><small>Follow along with the active word.</small></div><button className={`switch ${preferences.narratorHighlight ? "on" : ""}`} role="switch" aria-checked={preferences.narratorHighlight} onClick={() => void updatePreferences({ narratorHighlight: !preferences.narratorHighlight })}><span /></button></div>
          <button className="button button-quiet narrator-test" onClick={() => runNarrator("You are allowed to take this one idea at a time.")}><Play size={14} /> Hear a gentle preview</button>
        </section>
        <section className="settings-card privacy-settings">
          <div className="settings-heading"><span className="settings-icon blue"><ShieldCheck size={18} /></span><div><h2>Your private signals</h2><p>Everything optional. Everything in your control.</p></div></div>
          <div className="privacy-setting-row"><div><span className="privacy-mini-icon"><Mic size={16} /></span><div><strong>Hands-free commands</strong><small>Mic stays off until you ask it to listen.</small></div></div><button className={`switch ${preferences.voiceCommandsEnabled ? "on" : ""}`} role="switch" aria-checked={preferences.voiceCommandsEnabled} onClick={() => void updatePreferences({ voiceCommandsEnabled: !preferences.voiceCommandsEnabled })}><span /></button></div>
          <div className="slider-setting"><div className="setting-label"><strong>Gesture sensitivity</strong><span>{Math.round(preferences.gestureSensitivity * 100)}%</span></div><input type="range" min="0" max="1" step="0.05" value={preferences.gestureSensitivity} onChange={(event) => void updatePreferences({ gestureSensitivity: Number(event.target.value) })} /></div>
          <div className="privacy-setting-row"><div><span className="privacy-mini-icon"><Webcam size={16} /></span><div><strong>Camera mode</strong><small>{cameraActive ? "On this device only · no frames stored" : preferences.cameraMode === "simulated" ? "Example cues · no camera active" : preferences.cameraMode === "local_only" ? "Preview is off until you enable it" : "Off unless you choose to turn it on"}</small></div></div><select className="voice-select" value={preferences.cameraMode} onChange={(event) => void changeCameraMode(event.target.value as Preferences["cameraMode"])}><option value="off">Off</option><option value="local_only">Local preview</option><option value="simulated">Simulated demo</option></select></div>
          {preferences.cameraMode === "local_only" && !cameraActive && <button className="button button-quiet simulator-button" onClick={() => void changeCameraMode("local_only")}>Enable local camera preview</button>}
          {cameraActive && <video ref={videoRef} className="camera-preview" autoPlay muted playsInline aria-label="Local camera preview" />}
          <div className="camera-note"><LockKeyhole size={14} /> {cameraDemo}</div>
          <button className="button button-quiet simulator-button" onClick={() => { void changeCameraMode("simulated").then(() => { setCameraDemo("Demo: a brief screen break can help. No camera needed."); announce("Camera-free demo cue shown. No camera is active."); }); }}>Try a camera-free demo cue</button>
          <div className="privacy-setting-row"><div><span className="privacy-mini-icon"><Heart size={16} /></span><div><strong>State check-ins</strong><small>Manual or simulated. No wearable required.</small></div></div><select className="voice-select" value={preferences.biometricsMode} onChange={(event) => void changeBiometricsMode(event.target.value as Preferences["biometricsMode"])}><option value="off">Off</option><option value="simulated">Simulator</option><option value="bluetooth">Heart-rate wearable</option></select></div>
          {preferences.biometricsMode === "bluetooth" && <button className="button button-quiet simulator-button" onClick={() => void connectHeartRateMonitor()}>{wearableDevice ? "Reconnect heart-rate monitor" : "Connect heart-rate monitor"}</button>}
          {wearableStatus && <div className="camera-note"><Activity size={14} /> {wearableStatus}</div>}
          <div className="camera-note"><Hand size={14} /> Touch and trackpad gestures stay on your device.</div>
        </section>
      </div>
      <div className="privacy-footer"><ShieldCheck size={16} /><span>Privacy by default</span><p>Your camera stays off until you choose otherwise. State check-ins are optional. No raw speech, camera frames, or biometric data is sent to external services by this app.</p></div>
    </section>;
  }

  function renderSidePanel() {
    return <aside className="support-rail">
      <section className="rail-card feeling-card">
        <div className="rail-title-row"><div><div className="rail-eyebrow">HOW DOES IT FEEL?</div><h2>Quick check-in</h2></div><span className="rail-sun"><Sun size={17} /></span></div>
        <p>No score. No pressure. Just a little information for you.</p>
        <div className="mood-options">
          {loadOptions.map((option) => <button key={option.value} className={`mood-option mood-${option.value}`} title={option.detail} onClick={() => void recordLoad(option.value)}>
            <span className="mood-face">{option.value === "calm" ? "☁" : option.value === "focused" ? "✿" : option.value === "high_load" ? "〰" : "◡"}</span><span>{option.title}</span>
          </button>)}
        </div>
        {recommendations.length > 0 && <div className="gentle-prompt"><Sparkles size={14} /><span>{recommendations[0].message}</span></div>}
        <div className="sim-state-grid">{loadOptions.map((option) => <button key={option.value} onClick={() => void recordLoad(option.value, "simulated")}>{option.title}</button>)}</div>
      </section>
      <section className="rail-card next-card">
        <div className="rail-title-row"><div><div className="rail-eyebrow">A GENTLE NUDGE</div><h2>Pick what fits</h2></div><span className="rail-sprout"><Sprout size={18} /></span></div>
        <p>Your board has <strong>{nodes.length - completedCount} unfinished ideas</strong>. There's no need to do all of them.</p>
        {nodes.filter((node) => node.status !== "completed").slice(0, 2).map((node) => <button className="rail-idea" key={node.id} onClick={() => { setSelectedId(node.id); setPage("board"); }}>
          <span className={`rail-idea-dot dot-${node.colorToken}`} /><span><strong>{node.title}</strong><small>{node.energyLevel} energy</small></span><ArrowUpRight size={14} />
        </button>)}
        <button className="rail-start-session" onClick={() => void startSession("micro_steps")}><Sparkles size={14} /> Make a tiny first step</button>
      </section>
      <section className="rail-card tools-card">
        <div className="rail-title-row"><div><div className="rail-eyebrow">A FEW HELPERS</div><h2>Right when you need them</h2></div><CircleHelp size={17} className="muted-icon" /></div>
        <button className="quick-tool" onClick={() => toggleListening(true)}><Mic size={15} /><span><strong>Say what's on your mind</strong><small>Turn a thought into a card</small></span><ChevronRight size={15} /></button>
        <button className="quick-tool" onClick={() => runNarrator(nodes.map((node) => `${node.title}. ${node.summary || node.content}`).join(". "))}><Headphones size={15} /><span><strong>Listen to your board</strong><small>Hear your ideas out loud</small></span><ChevronRight size={15} /></button>
        <button className="quick-tool" onClick={() => void createCheckpoint()}><Save size={15} /><span><strong>Save a checkpoint</strong><small>Keep a safe place to return to</small></span><ChevronRight size={15} /></button>
      </section>
      <div className="rail-privacy-note"><LockKeyhole size={13} /><span>Your space belongs to you. You can change privacy options any time.</span></div>
    </aside>;
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        void restorePrevious();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      } else if (event.key === "Escape") {
        setDialog(null);
        setConnectFrom(null);
      } else if (event.key === "+" || event.key === "=") zoomBoard(1.08);
      else if (event.key === "-") zoomBoard(0.92);
      else if (event.key.toLowerCase() === "n" && !(event.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName))) setDialog("card");
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [checkpoints, workspace, nodes, sessionMode]);

  if (!workspace) {
    return <main className="loading-screen">
      {error ? <div className="startup-error"><span className="startup-mark"><Sprout size={23} /></span><h1>Your ideas are waiting for you.</h1><p>{error}</p><button className="button button-soft" onClick={() => { setError(""); void refreshWorkspaces().catch((cause: unknown) => setError(messageOf(cause))); }}><RotateCcw size={15} /> Try again</button></div> : <><span className="startup-mark"><Sprout size={23} /></span><p>Making a little room for your thoughts…</p><LoaderCircle className="spin" size={18} /></>}
    </main>;
  }

  return <main className="app-shell">
    <aside className="left-sidebar">
      <button className="brand-lockup" onClick={() => setPage("board")} aria-label="NeuroNest home">
        <span className="brand-mark"><Sprout size={20} /></span>
        <span><strong>Neuro</strong><small>Nest</small></span>
      </button>
      <div className="workspace-picker">
        <span className="workspace-avatar">P</span>
        <span className="workspace-names"><strong>{workspace.title}</strong><small>Personal space</small></span>
        <button className="workspace-create" title="Create another workspace" aria-label="Create another workspace" onClick={(event) => { event.stopPropagation(); void createWorkspace(); }}><Plus size={15} /></button>
        <select value={workspace.id} onChange={(event) => void changeWorkspace(event.target.value)} aria-label="Choose a workspace">
          {workspaces.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}
        </select>
      </div>
      <div className="side-label">YOUR SPACE</div>
      <nav className="main-nav" aria-label="Main navigation">
        <button className={`nav-item ${page === "board" && filter !== "schedule_block" ? "current" : ""}`} onClick={() => { setPage("board"); setFilter("all"); setSearch(""); }}><span className="nav-icon"><Move size={17} /></span><span>Idea board</span><span className="nav-count">{nodes.length}</span></button>
        <button className={`nav-item ${page === "sessions" ? "current" : ""}`} onClick={() => setPage("sessions")}><span className="nav-icon"><Focus size={17} /></span><span>Gentle sessions</span></button>
        <button className={`nav-item ${page === "board" && filter === "schedule_block" ? "current" : ""}`} onClick={() => { setPage("board"); setFilter("schedule_block"); setSearch(""); }}><span className="nav-icon"><Clock3 size={17} /></span><span>Flexible planner</span></button>
      </nav>
      <div className="side-label tools-label">MAKE SOME ROOM</div>
      <div className="offload-actions">
        <button onClick={() => setDialog("lecture")}><span className="offload-icon icon-lilac"><Upload size={15} /></span><span><strong>Offload notes</strong><small>Let a big page become cards</small></span></button>
        <button onClick={() => void startSession("brain_dump")}><span className="offload-icon icon-peach"><Sparkles size={15} /></span><span><strong>Start a brain-dump</strong><small>Capture first, sort whenever</small></span></button>
      </div>
      <div className="sidebar-progress">
        <div className="progress-heading"><span>A SMALL MOMENTUM</span><Sprout size={14} /></div>
        <div className="progress-track"><span style={{ width: `${nodes.length ? Math.max(6, completedCount / nodes.length * 100) : 0}%` }} /></div>
        <div className="progress-copy">{completedCount ? `${completedCount} little thing${completedCount === 1 ? "" : "s"} finished` : "There is no rush to finish."}</div>
      </div>
      <div className="sidebar-bottom">
        <div className="low-stim-card"><div className="low-stim-top"><span><Sun size={15} /></span><strong>Low-stimulation</strong><button className={`tiny-switch ${workspace.lowStimulationMode ? "on" : ""}`} role="switch" aria-label="Toggle low-stimulation mode" aria-checked={workspace.lowStimulationMode} onClick={async () => {
          const next = !workspace.lowStimulationMode;
          setWorkspace({ ...workspace, lowStimulationMode: next });
          try { await patch(`/workspaces/${workspace.id}`, { lowStimulationMode: next }); }
          catch (cause) { setWorkspace(workspace); setError(messageOf(cause)); }
        }}><span /></button></div><p>Keep this space quiet and steady.</p></div>
        <button className={`nav-item settings-nav ${page === "preferences" ? "current" : ""}`} onClick={() => setPage("preferences")}><span className="nav-icon"><Settings2 size={17} /></span><span>Comfort & privacy</span></button>
        <button className="sidebar-profile" onClick={() => setPage("preferences")}><span className="profile-avatar">M</span><span><strong>Your space</strong><small>Private by default</small></span><MoreHorizontal size={17} /></button>
      </div>
    </aside>
    <div className="main-column">
      <header className="topbar">
        <div className="breadcrumb"><span>My space</span><ChevronRight size={13} /><strong>{page === "board" ? "Idea board" : page === "sessions" ? "Gentle sessions" : "Comfort & privacy"}</strong></div>
        <div className="topbar-actions">
          <label className="search-box"><Search size={15} /><input ref={searchInputRef} placeholder="Find a thought…" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search your thoughts" /><kbd>⌘ K</kbd></label>
          <button className={`icon-button narrator-button ${narrating ? "is-selected" : ""}`} title={narrating ? "Stop narrator" : "Listen to all thoughts"} onClick={() => {
            if (narrating) { window.speechSynthesis.cancel(); setNarrating(false); }
            else runNarrator(nodes.map((node) => `${node.title}. ${node.summary || node.content}`).join(". "));
          }}>{narrating ? <Pause size={15} /> : <Volume2 size={15} />}</button>
          <button className="profile-avatar top-avatar" aria-label="Open accessibility and privacy settings" onClick={() => setPage("preferences")}>M</button>
        </div>
      </header>
      <div className="workspace-content">
        {page === "board" ? renderBoard() : page === "sessions" ? renderSessions() : renderPreferences()}
        {page === "board" && renderSidePanel()}
      </div>
    </div>
    <nav className="mobile-nav" aria-label="Mobile navigation">
      <button className={page === "board" && filter !== "schedule_block" ? "current" : ""} onClick={() => { setPage("board"); setFilter("all"); setSearch(""); }}><Move size={17} /><span>Board</span></button>
      <button className={page === "sessions" ? "current" : ""} onClick={() => void startSession("brain_dump")}><Focus size={17} /><span>Sessions</span></button>
      <button className={page === "board" && filter === "schedule_block" ? "current" : ""} onClick={() => { setPage("board"); setFilter("schedule_block"); setSearch(""); }}><Clock3 size={17} /><span>Plan</span></button>
      <button onClick={() => setDialog("lecture")}><Upload size={17} /><span>Notes</span></button>
      <button className={page === "preferences" ? "current" : ""} onClick={() => setPage("preferences")}><Settings2 size={17} /><span>Comfort</span></button>
    </nav>
    {narrating && narrationText && <aside className="narration-caption" aria-live="polite">
      <span className="caption-label"><AudioLines size={13} /> READING ALONG</span>
      <p>{narrationText.slice(0, narrationPosition)}<mark>{narrationText.slice(
        narrationText.lastIndexOf(" ", Math.max(0, narrationPosition - 1)) + 1,
        narrationText.indexOf(" ", narrationPosition) < 0 ? narrationText.length : narrationText.indexOf(" ", narrationPosition),
      )}</mark>{narrationText.slice(narrationText.indexOf(" ", narrationPosition) < 0 ? narrationText.length : narrationText.indexOf(" ", narrationPosition))}</p>
      <button className="icon-button" aria-label="Stop narration" onClick={() => { window.speechSynthesis.cancel(); setNarrating(false); setNarrationText(""); }}><Pause size={15} /></button>
    </aside>}
    {dialog && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
      <section className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
        <button className="dialog-close" onClick={() => setDialog(null)} aria-label="Close dialog"><X size={18} /></button>
        <div className="dialog-icon">{dialog === "lecture" ? <BookOpen size={19} /> : dialog === "schedule" ? <Clock3 size={19} /> : <Lightbulb size={19} />}</div>
        <div className="eyebrow">{dialog === "lecture" ? "LET THE NOTES LAND" : dialog === "schedule" ? "MAKE THE DAY MORE FLEXIBLE" : "GIVE AN IDEA A LITTLE ROOM"}</div>
        <h2 id="dialog-title">{dialog === "lecture" ? "A whole page, made gentler." : dialog === "schedule" ? "A plan that can bend." : "Start with one small thought."}</h2>
        <p>{dialog === "lecture" ? "Paste notes or a transcript. We'll separate the ideas into small, movable cards — all processed locally unless you configure an AI service." : dialog === "schedule" ? "Add one activity per line. Times are optional; every block is a flexible anchor, not a deadline." : "Give your thought a name, then add as much or as little as you like."}</p>
        {dialog === "card" ? <CardForm onSave={createCard} busy={busy} /> : <OffloadForm kind={dialog} onSubmit={offload} busy={busy} />}
        <div className="dialog-privacy"><LockKeyhole size={13} /> Your words stay in your local workspace.</div>
      </section>
    </div>}
    {error && <div className="toast toast-error" role="alert"><span>{error}</span><button onClick={() => setError("")} aria-label="Dismiss error"><X size={15} /></button></div>}
    {!error && notice && <div className="toast toast-success" role="status"><Check size={15} /><span>{notice}</span></div>}
    {dictationMode && dictationTarget === "board" && voiceReviewOpen && <section className="voice-review-panel" aria-labelledby="voice-review-title">
      <div className="voice-review-heading"><strong id="voice-review-title">Say a thought</strong>{listening && <span>Listening…</span>}</div>
      <label htmlFor="voice-review-text">Your thought</label>
      <textarea id="voice-review-text" value={heardText} onChange={(event) => {
        transcriptRef.current = event.target.value;
        setHeardText(event.target.value);
      }} placeholder="Speak or edit your thought here…" />
      <div className="voice-review-actions">
        {listening
          ? <button className="button button-quiet" onClick={() => stopRecognition("manual")}><MicOff size={15} /> Stop</button>
          : <>
            <button className="button button-primary" onClick={() => void processVoice(transcriptRef.current.trim(), true)} disabled={!heardText.trim() || busy}>Post card</button>
            <button className="button button-quiet" onClick={discardThought}>Discard</button>
          </>}
      </div>
    </section>}
    {listening && (!dictationMode || dictationTarget === "session") && <div className="listening-bar"><span className="listening-pulse"><Mic size={17} /></span><div><strong>{dictationMode ? "Listening for a thought…" : "Listening for a voice command…"}</strong><span>{heardText || "Your microphone is on only while you speak."}</span></div><button className="button button-quiet" onClick={() => stopRecognition("manual")}><MicOff size={15} /> Stop</button></div>}
  </main>;
}

function OffloadForm({ kind, onSubmit, busy }: { kind: "lecture" | "schedule"; onSubmit: (text: string, kind: "lecture" | "schedule") => Promise<void>; busy: boolean }) {
  const [text, setText] = useState("");
  const examples = kind === "lecture"
    ? "Working memory holds information temporarily. It has limited capacity, and distractions can make details harder to keep active.\nChunking groups related information into meaningful units. Retrieval practice means recalling an idea instead of rereading it.\nTry reviewing one idea and writing a short summary."
    : "9:00 Review biology notes\n10:00 Practice a few questions\n11:00 Take a proper break\n1:00 Plan the next study session";
  return <form onSubmit={(event) => { event.preventDefault(); void onSubmit(text, kind); }}>
    <textarea autoFocus className="offload-textarea" placeholder={kind === "lecture" ? "Paste those notes here — messy is completely fine…" : "One flexible block on each line…"} value={text} onChange={(event) => setText(event.target.value)} />
    <div className="offload-form-bottom"><button type="button" className="text-button" onClick={() => setText(examples)}><WandSparkles size={13} /> Try a sample</button><button type="submit" className="button button-primary" disabled={!text.trim() || busy}>{busy ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />}{kind === "schedule" ? "Make flexible blocks" : "Make small idea cards"}</button></div>
  </form>;
}

function CardForm({ onSave, busy }: { onSave: (title: string, content: string) => Promise<void>; busy: boolean }) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  return <form onSubmit={(event) => { event.preventDefault(); void onSave(title, content); }}>
    <label className="form-label" htmlFor="new-card-title">A few words for a title</label>
    <input id="new-card-title" autoFocus className="text-input" placeholder="An idea I want to remember…" value={title} onChange={(event) => setTitle(event.target.value)} />
    <label className="form-label" htmlFor="new-card-content">Whatever else you'd like to keep</label>
    <textarea id="new-card-content" className="offload-textarea card-form-textarea" placeholder="A phrase, a question, a half-formed thought…" value={content} onChange={(event) => setContent(event.target.value)} />
    <div className="offload-form-bottom"><span className="text-soft">You can always come back to this.</span><button className="button button-primary" disabled={!title.trim() || busy}>{busy ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />} Add to my board</button></div>
  </form>;
}

export default App;
