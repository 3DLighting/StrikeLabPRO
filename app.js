// StrikeLab Pro v8.0 - app.js (Refactored Config, Migration, Engine & Render Layer)
const SCHEMA_VERSION = 8;
const STORAGE_KEY = "strikelab_v7_3_state";
const BYOK_KEY = "strikelab_byok_only";
const BYOK_DEFAULT_MODEL = "gemini-flash-latest";
const BYOK_MAX_ATTEMPTS = 3;
const BYOK_RETRY_BASE_MS = 400;
const BYOK_RETRY_CAP_MS = 1200;
const BYOK_TIMEOUT_MS = 60000;
const BYOK_TEMPERATURE = 0.1;
const BYOK_MODEL_CACHE_KEY = "strikelab_byok_model_cache";
const BYOK_MODEL_TTL_MS = 24 * 60 * 60 * 1000;

const SYNC_PHRASES = [
  "Dialing in your arsenal…",
  "Reading the lane…",
  "Checking the oil chart…",
  "Mapping the break point…",
  "Racking ’em up…",
  "Finding the pocket…"
];
const AI_PROXY_URL = "https://strikelab-proxy.elewis-d8b.workers.dev";

async function callGemini(payload, byokKey) {
  if (AI_PROXY_URL) {
    const res = await fetch(AI_PROXY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Proxy error: ${res.status}`);
    return res.json();
  }

  // Fallback to browser BYOK key (never include in JSON backups)
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(byokKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Gemini error: ${res.status}`);
  return res.json();
}

let byokSyncInFlight = false;
let syncPhraseTimer = null;
let syncPhraseIndex = 0;
let activeSyncMode = "pattern"; // "pattern" | "arsenal" | "strategy"
let refreshBallIds = new Set();
let refreshPatternIds = new Set();

const SYNC_MODES = {
  pattern: {
    label: "Game Plan Sync",
    busyLabel: "Syncing Game Plan…",
    hint: "Fills missing ball/pattern specs and writes/overwrites strategy for the selected lane.",
    allowRecs: true,
    forceEnrich: false,
    landingTab: "strategy",
    buildPrompt: (pat) =>
      buildPatternSyncPrompt({
        includeBalls: state.balls.some((b) => shouldEnrichBall(b)),
        includePattern: patternNeedsLookup(pat)
      })
  },
  arsenal: {
    label: "Arsenal & Pattern Refresh",
    busyLabel: "Refreshing Arsenal…",
    hint: "Refreshes selected balls and oil patterns without overwriting cached strategy.",
    allowRecs: false,
    forceEnrich: true,
    landingTab: "arsenal",
    buildPrompt: (pat) => buildArsenalSyncPrompt(pat)
  },
  strategy: {
    label: "Strategy Update with Notes",
    busyLabel: "Updating Strategy…",
    hint: "Updates 5-condition lines using saved lane notes and shot feedback for the active center.",
    allowRecs: true,
    forceEnrich: false,
    landingTab: "strategy",
    buildPrompt: () =>
      buildPatternSyncPrompt({
        includeBalls: false,
        includePattern: false
      })
  }
};

function getSyncModeConfig(mode = activeSyncMode) {
  return SYNC_MODES[mode] || SYNC_MODES.pattern;
}

function setSyncMode(mode) {
  if (!SYNC_MODES[mode]) return;
  activeSyncMode = mode;
  if (mode === "arsenal") {
    ensureRefreshSelections();
  }
  renderSync();
}

function ensureRefreshSelections() {
  const activePat = state.patterns.find((p) => p.id === state.activePatternId) || state.patterns[0];
  if (!refreshBallIds.size) {
    refreshBallIds = new Set(state.balls.map((b) => b.id));
  }
  if (!refreshPatternIds.size && activePat) {
    refreshPatternIds = new Set([activePat.id]);
  }
}

function openSyncWithMode(mode, { selectAllArsenal = false, ballId = null, patternId = null } = {}) {
  activeSyncMode = SYNC_MODES[mode] ? mode : "pattern";
  if (patternId && state.patterns.some((p) => p.id === patternId)) {
    state.activePatternId = patternId;
  }
  if (ballId && state.balls.some((b) => b.id === ballId)) {
    state.selectedBallId = ballId;
  }
  if (activeSyncMode === "arsenal") {
    refreshBallIds = new Set(
      selectAllArsenal
        ? state.balls.map((b) => b.id)
        : [ballId || state.selectedBallId || state.balls[0]?.id].filter(Boolean)
    );
    refreshPatternIds = new Set(
      selectAllArsenal
        ? state.patterns.map((p) => p.id)
        : [patternId || state.activePatternId || state.patterns[0]?.id].filter(Boolean)
    );
  }
  switchTab("sync");
}

function toggleRefreshSelection(kind, id, checked) {
  const set = kind === "ball" ? refreshBallIds : refreshPatternIds;
  if (checked) set.add(id);
  else set.delete(id);
}

function getPromptForCurrentMode(pat) {
  return getSyncModeConfig().buildPrompt(pat);
}

const DEFAULT_STATE = {
  schemaVersion: SCHEMA_VERSION,
  activeTab: "profile",
  selectedBallId: "b1",
  selectedStrategySlotKey: null,
  activePatternId: "p1",
  activeCondition: "fresh",
  activeTroubleBallId: null,
  profile: {
    name: "Bowler",
    hand: "RH",
    style: "Tweener",
    speed: 16,
    rev: 325,
    pap: ""
  },
  balls: [
    {
      id: "b1",
      name: "Hammer Black Widow 3.0",
      weight: "15 lb",
      cover: "HK22 Solid Reactive",
      specs: "RG 2.50 • Diff 0.058 • Asym",
      enrichmentSource: "default",
      enrichedAt: null,
      color: "#ea580c",
      colors: ["#ea580c", "#1e293b", "#f97316"],
      colorLocked: false,
      pin: "Pin Up",
      layout: "50 x 4.5 x 35",
      logoImg: "",
      layoutImg: ""
    }
  ],
  patterns: [
    {
      id: "p1",
      name: "Typical House Shot (41 ft)",
      specs: "Length: 41 ft | Volume: ~23 mL | Ratio: ~10:1 | Surface: Synthetic Lanes (Standard house shot blend)",
      enrichmentSource: "default",
      enrichedAt: null
    }
  ],
  recs: {},
  matrices: {},
  lastSyncedAt: {},
  shotEvents: {},
  notes: {},
  feedback: {}
};

const STYLE_REV_DEFAULTS = {
  "Stroker": 275,
  "Tweener": 325,
  "Cranker": 425,
  "Two-Handed": 475
};

const PIN_OPTIONS = ["Pin Up", "Pin Down", "Neutral / CG Stack", "Short Pin (<2.5\")", "Unknown / Stock"];

const CONDITIONS = [
  { id: "fresh", label: "Fresh (Game 1)" },
  { id: "transition", label: "Transition (Game 2)" },
  { id: "burn", label: "Burn (Game 3)" },
  { id: "carrydown", label: "Urethane / Carrydown" },
  { id: "crankers", label: "Crankers Burning Line" }
];

const SHOT_REACTIONS = [
  { label: "Strike", logLabel: "Strike / Pure", symptomId: "" },
  { label: "Flat 10", logLabel: "Flat 10", symptomId: "flat10" },
  { label: "Ringing 10", logLabel: "Ringing 10", symptomId: "ring10" },
  { label: "High / Early", logLabel: "Brooklyn / High", symptomId: "high" },
  { label: "Light / Skid", logLabel: "Light / Washout", symptomId: "light" }
];

const SUPPORT_LINKS = {
  paypalQr: "https://www.paypal.com/qrcodes/managed/7f08d56d-e76f-4ede-8eb9-c3da82ea68bb?utm_source=hawk_quick_link",
  cashappUrl: "https://cash.app/$3DLighting"
};

// ============================================================================
// PURE HELPERS, SPECS & PHYSICS ENGINE
// ============================================================================
function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isValidHex(hex) {
  return /^#[0-9a-fA-F]{3,6}$/.test(String(hex || ""));
}

function hexToRgb(hex) {
  const clean = (isValidHex(hex) ? hex : "#ea580c").replace("#", "");
  const full = clean.length === 3 ? clean.split("").map(c => c + c).join("") : clean;
  const num = parseInt(full, 16);
  if (isNaN(num)) return { r: 234, g: 88, b: 12 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function normalizeHexList(colors = [], pinnedColor = "", colorLocked = false) {
  const seen = new Set();
  const out = [];
  const pushHex = c => {
    const s = String(c || "").trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(s) && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  };
  if (colorLocked && isValidHex(pinnedColor)) {
    const p = String(pinnedColor).trim().toLowerCase();
    if (p.length === 7) pushHex(p);
  }
  if (Array.isArray(colors)) colors.forEach(pushHex);
  return out.slice(0, 3);
}

function makeSlotKey(ballId, idx = 0) {
  return `${ballId}__${idx}`;
}

function parseSlotKey(slotKey) {
  const str = String(slotKey || "");
  const parts = str.split("__");
  if (parts.length >= 2) {
    const idx = parseInt(parts[parts.length - 1], 10);
    return {
      ballId: parts.slice(0, -1).join("__"),
      slotIdx: Number.isFinite(idx) ? idx : 0
    };
  }
  return { ballId: str, slotIdx: 0 };
}

function normalizeBallSpecs(ball = {}) {
  const rawSpecs = String(ball.specs || "");
  const rgMatch = rawSpecs.match(/\b(?:rg|min\s*rg)?[:\s-]*([23]\.\d{1,3})\b/i) || rawSpecs.match(/(\d\.\d{1,3})/);

  const diffMatch =
    rawSpecs.match(/\b(?:max\s*diff|total\s*diff|diff)[:\s-]*(\.?0?\.\d{2,3}|0?\.\d{2,3}|\.\d{2,3})\b/i) ||
    rawSpecs.match(/(?<!int(?:ermediate)?\s*(?:diff)?[:\s-]*)(\.?0?\.\d{2,3}|\.\d{2,3})(?!.*\d)/i);

  const rg = rgMatch ? Number(rgMatch[1]) : null;
  let diff = null;
  if (diffMatch) {
    const rawDiff = diffMatch[1].replace(/^0?\./, "0.");
    const parsed = Number(rawDiff.startsWith(".") ? `0${rawDiff}` : rawDiff);
    diff = Number.isFinite(parsed) ? parsed : null;
  }

  const flags = [];
  if (rg !== null && (rg < 2.44 || rg > 2.82)) flags.push("rg_out_of_range");
  if (diff !== null && diff > 0.06) flags.push("diff_exceeds_usbc_max");
  if (rg === null || diff === null) flags.push("specs_incomplete");

  const layoutText = String(ball.layout || "").trim();
  const isLayoutUnknown = !layoutText || layoutText.toLowerCase() === "standard";

  return {
    rg,
    diff,
    layoutStatus: isLayoutUnknown ? "layout_unknown" : "layout_provided",
    flags,
    isVerified: flags.length === 0
  };
}

function classifyBallProfile(ball = {}) {
  const coverText = `${ball.cover || ""} ${ball.name || ""}`.toLowerCase();
  const specsText = String(ball.specs || "").toLowerCase();
  const pinText = String(ball.pin || "").toLowerCase();
  const meta = normalizeBallSpecs(ball);

  let coverType = "hybrid";
  if (/urethane|tank|pitch|purple/.test(coverText)) coverType = "urethane";
  else if (/pearl|shiny|tx-16 pearl|hk22 pearl/.test(coverText)) coverType = "pearl";
  else if (/solid|aggression|invincible/.test(coverText)) coverType = "solid";

  const isAsym = /asym|symmetric\s*=\s*no|flip/.test(specsText) || (meta.diff !== null && meta.diff >= 0.05);
  const isEarlyPin = /pin down|short pin|stacked/.test(pinText);

  return { coverType, isAsym, isEarlyPin, meta };
}

function parseBoardNum(val, fallback) {
  const m = String(val ?? "").match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : fallback;
}

function formatBoard(num, isLH) {
  const clamped = Math.max(1, Math.min(39, Math.round(num * 2) / 2));
  const side = isLH ? (clamped <= 20 ? "L" : "R") : (clamped <= 20 ? "R" : "L");
  return `${clamped} (${side})`;
}

// Provenance helpers (replaces needsEnrich flags)
function getBallProvenance(ball) {
  if (!ball) return { source: null, enrichedAt: null };
  if (ball.enrichmentSource) {
    return { source: ball.enrichmentSource, enrichedAt: ball.enrichedAt || null };
  }
  const hasData = Boolean(ball.cover || ball.specs);
  return { source: hasData ? "default" : null, enrichedAt: null };
}

function getPatternProvenance(pattern) {
  if (!pattern) return { source: null, enrichedAt: null };
  if (pattern.enrichmentSource) {
    return { source: pattern.enrichmentSource, enrichedAt: pattern.enrichedAt || null };
  }
  const specs = String(pattern.specs || "").trim();
  const hasData = specs.length >= 12 && !/pending|unknown/i.test(specs);
  return { source: hasData ? "default" : null, enrichedAt: null };
}

function ballNeedsLookup(ball) {
  if (!ball) return false;
  const prov = getBallProvenance(ball);
  const hasCover = Boolean(String(ball.cover || "").trim()) && ball.cover !== "Unknown";
  const hasSpecs = Boolean(String(ball.specs || "").trim());
  return prov.source === null || !hasCover || !hasSpecs;
}

function patternNeedsLookup(pattern) {
  if (!pattern) return false;
  const prov = getPatternProvenance(pattern);
  const specs = String(pattern.specs || "").trim();
  return prov.source === null || specs.length < 12 || /pending|unknown/i.test(specs);
}

// Axis rotation (-30° to 45°) for AI + hardcoded clock-hand display
function normalizeAxisRotation(rawVal, fallback = 15) {
  if (typeof rawVal === "number" && Number.isFinite(rawVal)) {
    return Math.max(-30, Math.min(45, Math.round(rawVal / 5) * 5));
  }
  const str = String(rawVal ?? "").trim();
  if (!str) return fallback;

  if (/\bthumb\b|watch\s*face|axis\s*tilt/i.test(str)) {
    return fallback;
  }

  const clockMatch = str.match(/\b(\d{1,2}):(\d{2})\b/);
  if (clockMatch) {
    const h = parseInt(clockMatch[1], 10);
    if (h === 6) return 15;
    if (h === 5 || h === 7) return 30;
    if (h === 4 || h === 8) return 45;
  }

  const numMatch = str.match(/-?\d+(?:\.\d+)?/);
  if (!numMatch) return fallback;
  const deg = parseFloat(numMatch[0]);
  if (!Number.isFinite(deg)) return fallback;
  return Math.max(-30, Math.min(45, Math.round(deg / 5) * 5));
}

function axisDegToClockDisplay(deg, hand = "RH") {
  const d = normalizeAxisRotation(deg, 15);
  const isLH = hand === "LH";

  if (d <= -20) return isLH ? "5:00" : "7:00";
  if (d < 0)    return isLH ? "5:30" : "6:30";
  if (d <= 10)  return "6:00";
  if (d <= 25)  return isLH ? "6:30" : "5:30";
  if (d <= 35)  return isLH ? "7:00" : "5:00";
  return isLH ? "7:30" : "4:30";
}

function normalizeHandClock(rawClock, style = "Tweener", fallback = "6:00") {
  const safeFallback = fallback || "6:00";
  const text = String(rawClock ?? "").trim();
  if (!text) return safeFallback;

  if (/\bthumb\b|watch\s*face|axis\s*tilt/i.test(text)) {
    return safeFallback;
  }

  const match = text.match(/\b(\d{1,2}):(\d{2})\b/);
  if (!match) {
    const deg = normalizeAxisRotation(text, NaN);
    return Number.isFinite(deg) ? axisDegToClockDisplay(deg, state.profile.hand) : safeFallback;
  }

  const hour = parseInt(match[1], 10);
  const mins = parseInt(match[2], 10);
  if (mins < 0 || mins > 59) return safeFallback;

  const isWideStyle = style === "Two-Handed" || style === "Cranker";
  const minutes = hour * 60 + mins;

  const minAllowed = isWideStyle ? 210 : 240;
  const maxAllowed = isWideStyle ? 510 : 420;

  if (minutes < minAllowed || minutes > maxAllowed) {
    return safeFallback;
  }

  return `${hour}:${String(mins).padStart(2, "0")}`;
}

function canonicalizeRecRow(row, profile = {}) {
  if (!Array.isArray(row)) return row;
  const isLH = profile.hand === "LH";
  const style = profile.style || "Tweener";
  const next = [...row];

  const feetNum = parseBoardNum(next[1], NaN);
  if (Number.isFinite(feetNum)) next[1] = formatBoard(feetNum, isLH);

  const targetNum = parseBoardNum(next[2], NaN);
  if (Number.isFinite(targetNum)) next[2] = formatBoard(targetNum, isLH);

  const grip = String(next[3] ?? "").trim();
  if (!grip) next[3] = getDefaultFingerGrip(style);

  const release = String(next[4] ?? "").trim();
  if (!release) next[4] = style === "Two-Handed" ? "Smooth/controlled" : "Behind ball";

  next[5] = normalizeAxisRotation(next[5], style === "Two-Handed" || style === "Cranker" ? 30 : 15);
  next[6] = String(next[6] ?? "").trim() || "Keep tempo smooth through the release.";
  return next;
}

function pickSwapBall(currentBall, direction, balls) {
  const others = balls.filter(b => b.id !== currentBall.id);
  if (!others.length) return null;
  const curMeta = normalizeBallSpecs(currentBall);

  const scored = others.map(b => {
    const meta = normalizeBallSpecs(b);
    const cover = String(b.cover || "").toLowerCase();
    let score = 0;

    if (direction === "down") {
      if (/pearl|urethane/.test(cover)) score += 3;
      else if (/hybrid/.test(cover)) score += 2;
      else if (/solid/.test(cover)) score -= 2;
      if (curMeta.diff !== null && meta.diff !== null && meta.diff < curMeta.diff) score += 2;
      if (curMeta.rg !== null && meta.rg !== null && meta.rg > curMeta.rg) score += 1;
    } else {
      if (/solid/.test(cover)) score += 3;
      else if (/hybrid/.test(cover)) score += 2;
      else if (/pearl/.test(cover)) score -= 1;
      if (curMeta.diff !== null && meta.diff !== null && meta.diff > curMeta.diff) score += 2;
      if (curMeta.rg !== null && meta.rg !== null && meta.rg < curMeta.rg) score += 1;
    }
    return { ball: b, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0].ball;
}

function getDefaultFingerGrip(style) {
  if (style === "Two-Handed") return "Index slight spread, pinky relaxed/tucked — smooth off-hand support";
  if (style === "Stroker") return "Index slightly spread, pinky tucked — stay behind the ball";
  return "Index spread, pinky tucked";
}

function buildPatternMatrix(patId, recsObj = {}) {
  const matrix = {};
  state.balls.forEach(ball => {
    const profile = classifyBallProfile(ball);
    matrix[ball.id] = {};

    CONDITIONS.forEach(cond => {
      const rows = Array.isArray(recsObj[cond.id]) ? recsObj[cond.id] : [];
      const row = rows.find(r => r[0] === ball.id) || rows[0] || [];
      const altRow = rows.find(r => r[0] && r[0] !== ball.id);
      const axisDeg = normalizeAxisRotation(row[5], 15);

      matrix[ball.id][cond.id] = {
        feet: parseBoardNum(row[1], 20),
        target: parseBoardNum(row[2], 10),
        grip: row[3] || getDefaultFingerGrip(state.profile.style),
        release: row[4] || "Behind ball",
        axisDeg,
        clock: axisDegToClockDisplay(axisDeg, state.profile.hand),
        tip: row[6] || "",
        bailoutBallId: altRow ? altRow[0] : null,
        coverType: profile.coverType,
        isAsym: profile.isAsym,
        isEarlyPin: profile.isEarlyPin,
        layoutStatus: profile.meta.layoutStatus,
        flags: profile.meta.flags
      };
    });
  });
  return matrix;
}

function refreshAllMatrices() {
  if (!state.matrices || typeof state.matrices !== "object") state.matrices = {};
  Object.keys(state.recs || {}).forEach(patId => {
    if (state.recs[patId]) {
      state.matrices[patId] = buildPatternMatrix(patId, state.recs[patId]);
    }
  });
}

function buildLiveProTip(ball, recRow, patId, condId, slotIdx = 0) {
  const cell = state.matrices?.[patId]?.[ball.id]?.[condId] || null;
  const baseTip = (cell && cell.tip) || recRow[6] || "Keep tempo smooth through the release.";
  const slotKey = makeSlotKey(ball.id, slotIdx);

  const sinceTs = (state.lastSyncedAt && state.lastSyncedAt[patId]) || 0;
  const allEvents = (state.shotEvents && state.shotEvents[patId]) || [];
  const matchesSlot = e => e.condition === condId && (e.slotKey === slotKey || (!e.slotKey && slotIdx === 0 && e.ballId === ball.id));

  const postSyncEvents = allEvents.filter(e => matchesSlot(e) && e.ts >= sinceTs);
  const ballEvents = postSyncEvents.length ? postSyncEvents : allEvents.filter(matchesSlot);

  const lastEvent = ballEvents[ballEvents.length - 1];
  const patNotes = (state.notes && state.notes[patId]) || [];
  const lastNote = [...patNotes].reverse().find(n => n.condition === condId && (n.slotKey === slotKey || (!n.slotKey && slotIdx === 0 && n.ballId === ball.id)));

  if (!lastEvent) {
    const noteSuffix = lastNote ? ` Note: "${lastNote.text}"` : "";
    return { label: "Pro Tip", text: `${baseTip}${noteSuffix}`, badge: "" };
  }

  if (!lastEvent.symptomId || lastEvent.symptomId === "strike") {
    return { label: "Pro Tip • Pure", text: `Stay on this line. ${baseTip}`, badge: "On Track" };
  }

  const prof = state.profile;
  const isLH = prof.hand === "LH";
  const sign = isLH ? -1 : 1;
  const revBoost = (prof.rev >= 400 || prof.style === "Two-Handed" || prof.style === "Cranker") ? 1 : 0;
  const profile = classifyBallProfile(ball);

  let dFeet = 0;
  let dTarget = 0;
  let swapDir = null;
  const notes = [];

  if (lastEvent.symptomId === "flat10") {
    dFeet = -(2 + revBoost);
    dTarget = -1;
    swapDir = "down";
    if (profile.coverType === "pearl") {
      dFeet -= 1;
      notes.push("pearl stores energy—don't under-move");
    } else if (profile.coverType === "urethane") {
      dFeet += 1;
      dTarget = 0;
      notes.push("urethane reads early—keep move compact");
    }
  } else if (lastEvent.symptomId === "high") {
    dFeet = -(3 + revBoost);
    dTarget = -2;
    swapDir = "down";
    if (profile.coverType === "solid" || profile.isEarlyPin) {
      notes.push("early-reading setup—ball down beats chasing left");
    }
  } else if (lastEvent.symptomId === "ring10") {
    dFeet = +(1 + revBoost);
    dTarget = 0;
    notes.push(profile.isAsym ? (isLH ? "set ~6:30" : "set ~5:30") : "smooth rotation");
  } else if (lastEvent.symptomId === "light") {
    dFeet = condId === "carrydown" ? 0 : +(2 + revBoost);
    dTarget = condId === "carrydown" ? 0 : +1;
    swapDir = "up";
    if (profile.coverType === "pearl") notes.push("pearl may be over-skidding—check surface/ball up");
  } else if (lastEvent.symptomId === "split") {
    dFeet = -(2 + revBoost);
    dTarget = 0;
    swapDir = "up";
    notes.push(profile.isAsym ? "soften axis rotation" : "keep target to flatten entry");
  }

  if (condId === "carrydown" && lastEvent.symptomId !== "ring10") {
    dFeet = Math.round(dFeet * 0.5);
    dTarget = 0;
    notes.push("drop ~0.5 mph in carrydown");
  }

  const feet0 = cell ? cell.feet : parseBoardNum(recRow[1], 20);
  const target0 = cell ? cell.target : parseBoardNum(recRow[2], 10);
  const nextFeet = feet0 + dFeet * sign;
  const nextTarget = target0 + dTarget * sign;
  const dirWord = d => (d === 0 ? "hold" : (d < 0 ? `${Math.abs(d)} in` : `${d} out`));

  const repeatCount = ballEvents.filter(e => e.symptomId === lastEvent.symptomId).length;
  const matrixBailout = cell && cell.bailoutBallId ? state.balls.find(b => b.id === cell.bailoutBallId) : null;
  const swapBall = (swapDir ? pickSwapBall(ball, swapDir, state.balls) : null) || matrixBailout;

  let text = `Move feet ${dirWord(dFeet)} → ${formatBoard(nextFeet, isLH)}, target ${dirWord(dTarget)} → ${formatBoard(nextTarget, isLH)}.`;
  if (notes.length) text += ` (${notes.join("; ")})`;

  if (repeatCount >= 2 && swapBall) {
    text += repeatCount >= 3
      ? ` Switch balls now → ${swapBall.name} (${swapBall.weight}).`
      : ` Repeat miss (${repeatCount}x) — consider ${swapBall.name} (${swapBall.weight}).`;
  }
  if (lastNote) text += ` Last note: "${lastNote.text}".`;
  if (profile.meta.layoutStatus === "layout_unknown") text += " [Layout unknown: approximate shift.]";
  if (profile.meta.flags.includes("diff_exceeds_usbc_max")) text += " [Flagged diff >0.060: verify specs.]";

  return {
    label: `Live Calc • ${lastEvent.label} (${profile.coverType}${profile.isAsym ? "/asym" : "/sym"})`,
    text: text.trim(),
    badge: repeatCount >= 3 ? "Switch Ball" : repeatCount === 2 ? "Swap Watch" : `${repeatCount}x`
  };
}

function sliceRootJSON(raw) {
  let s = String(raw || "").trim();
  s = s.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
  const start = s.indexOf("{");
  if (start === -1) return "";
  let depth = 0;
  let inStr = false;
  let esc = false;
  let end = -1;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (esc) { esc = false; continue; }
    if (ch === "\\") { esc = true; continue; }
    if (ch === '"') { inStr = !inStr; continue; }
    if (!inStr) {
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) { end = i; break; }
      }
    }
  }
  const sliced = end !== -1 ? s.slice(start, end + 1) : s.slice(start);
  return sliced.replace(/,\s*([}\]])/g, "$1");
}

// ============================================================================
// STORAGE & MIGRATION
// ============================================================================
function migrateState(rawObj) {
  const base = JSON.parse(JSON.stringify(DEFAULT_STATE));
  const merged = {
    ...base,
    ...(rawObj || {}),
    schemaVersion: SCHEMA_VERSION,
    activeTab: (["profile", "arsenal", "sync", "strategy", "support"].includes(rawObj?.activeTab)
      ? rawObj.activeTab
      : DEFAULT_STATE.activeTab),
    profile: { ...base.profile, ...((rawObj && rawObj.profile) || {}) },
    balls: Array.isArray(rawObj?.balls) && rawObj.balls.length ? rawObj.balls : base.balls,
    patterns: Array.isArray(rawObj?.patterns) && rawObj.patterns.length ? rawObj.patterns : base.patterns,
    recs: rawObj?.recs && typeof rawObj.recs === "object" ? rawObj.recs : {},
    matrices: rawObj?.matrices && typeof rawObj.matrices === "object" ? rawObj.matrices : {},
    lastSyncedAt: rawObj?.lastSyncedAt && typeof rawObj.lastSyncedAt === "object" ? rawObj.lastSyncedAt : {},
    shotEvents: rawObj?.shotEvents && typeof rawObj.shotEvents === "object" ? rawObj.shotEvents : {},
    notes: rawObj?.notes && typeof rawObj.notes === "object" ? rawObj.notes : {},
    feedback: rawObj?.feedback && typeof rawObj.feedback === "object" ? rawObj.feedback : {}
  };

  if (!merged.balls.some(b => b.id === merged.selectedBallId)) merged.selectedBallId = merged.balls[0].id;
  if (!merged.patterns.some(p => p.id === merged.activePatternId)) merged.activePatternId = merged.patterns[0].id;
  if (!CONDITIONS.some(c => c.id === merged.activeCondition)) merged.activeCondition = "fresh";
  return merged;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return JSON.parse(JSON.stringify(DEFAULT_STATE));
    return migrateState(JSON.parse(raw));
  } catch (e) {
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }
}

let state = loadState();
let modalBallColor = "#ea580c";
let modalBallSwatches = ["#ea580c"];
let modalBallColorLocked = false;
let modalBallPin = "Pin Up";
let modalLogoImg = "";
let modalLayoutImg = "";

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, schemaVersion: SCHEMA_VERSION }));
  } catch (e) {
    showToast("Storage full — remove a large photo or export JSON");
  }
}

function showToast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

function copyText(text, successMsg = "Copied to clipboard") {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(successMsg)).catch(() => fallbackCopy(text, successMsg));
  } else {
    fallbackCopy(text, successMsg);
  }
}

function fallbackCopy(text, successMsg) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
    showToast(successMsg);
  } catch (e) {
    showToast("Copy failed — select text manually");
  }
  ta.remove();
}

// ============================================================================
// THEME & NAVIGATION
// ============================================================================
function setMetaThemeColor(color) {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", color);
}

function applyTheme() {
  if (state.activeTab === "support") {
    document.body.classList.add("support-theme");
    setMetaThemeColor("#059669");
    return;
  }
  document.body.classList.remove("support-theme");
  const activeBall = state.balls.find(b => b.id === state.selectedBallId) || state.balls[0];
  const hex = isValidHex(activeBall?.color) ? activeBall.color : "#ea580c";
  const { r, g, b } = hexToRgb(hex);
  const root = document.documentElement;
  root.style.setProperty("--primary", hex);
  root.style.setProperty("--primary-dark", `rgb(${Math.max(0, r - 25)}, ${Math.max(0, g - 25)}, ${Math.max(0, b - 25)})`);
  root.style.setProperty("--bg", `rgba(${r}, ${g}, ${b}, 0.08)`);
  root.style.setProperty("--soft", `rgba(${r}, ${g}, ${b}, 0.14)`);
  root.style.setProperty("--border", `rgba(${r}, ${g}, ${b}, 0.32)`);
  setMetaThemeColor(hex);
}

function syncStrategyCardSelectionInDom() {
  const cardsEl = document.getElementById("strategyCards");
  if (!cardsEl) return;
  cardsEl.querySelectorAll(".strategy-card").forEach(card => {
    const isSynced = card.dataset.slotKey === state.selectedStrategySlotKey;
    const hex = isValidHex(card.dataset.ballColor) ? card.dataset.ballColor : "#ea580c";
    const { r, g, b } = hexToRgb(hex);
    card.classList.toggle("synced", isSynced);
    card.setAttribute("aria-pressed", isSynced ? "true" : "false");
    card.style.setProperty("--card-accent", hex);
    card.style.setProperty("--card-glow", `rgba(${r}, ${g}, ${b}, 0.22)`);
  });
}

function selectStrategyCard(slotKey, ballId) {
  const { ballId: parsedBallId } = parseSlotKey(slotKey);
  const resolvedBallId = ballId || parsedBallId;
  if (!state.balls.some(b => b.id === resolvedBallId)) return;

  state.selectedStrategySlotKey = slotKey;
  state.selectedBallId = resolvedBallId;
  saveState();
  applyTheme();
  renderArsenal();
  syncStrategyCardSelectionInDom();
}

function switchTab(tab) {
  state.activeTab = tab;
  saveState();
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  const target = document.getElementById(`screen-${tab}`);
  if (target) target.classList.add("active");
  document.querySelectorAll(".nav-btn").forEach(btn => {
    const isActive = btn.dataset.tab === tab;
    btn.classList.toggle("active", isActive);
    if (isActive) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  renderAll();
}

function renderHeader() {
  const sub = document.getElementById("headerSubtitle");
  if (!sub) return;
  const p = state.profile;
  const namePart = p.name && p.name !== "Bowler" ? `${p.name} • ` : "";
  sub.textContent = `${namePart}${p.hand} ${p.style} • ${p.speed} mph • ${p.rev} RPM`;
}

// ============================================================================
// PROFILE, BYOK & BACKUP
// ============================================================================
function renderProfile() {
  const p = state.profile;
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v ?? "";
  };
  setVal("profName", p.name);
  setVal("profHand", p.hand);
  setVal("profStyle", p.style);
  setVal("profSpeed", p.speed);
  setVal("profRev", p.rev);
  setVal("profPap", p.pap);
  const keyEl = document.getElementById("byokKeyInput");
  if (keyEl) keyEl.value = localStorage.getItem(BYOK_KEY) || "";
}

function onStyleChange() {
  const styleEl = document.getElementById("profStyle");
  const revEl = document.getElementById("profRev");
  if (!styleEl || !revEl) return;
  const defaultRev = STYLE_REV_DEFAULTS[styleEl.value];
  if (defaultRev) {
    revEl.value = defaultRev;
    showToast(`Default rev rate set to ${defaultRev} RPM for ${styleEl.value}`);
  }
}

function saveProfile() {
  state.profile = {
    name: document.getElementById("profName").value.trim() || "Bowler",
    hand: document.getElementById("profHand").value,
    style: document.getElementById("profStyle").value,
    speed: parseFloat(document.getElementById("profSpeed").value) || 16,
    rev: parseInt(document.getElementById("profRev").value, 10) || 325,
    pap: document.getElementById("profPap").value.trim()
  };
  saveState();
  renderHeader();
  showToast("Profile saved");
}

function saveByokKey() {
  const val = (document.getElementById("byokKeyInput").value || "").trim();
  if (!val) {
    localStorage.removeItem(BYOK_KEY);
    showToast("API key cleared");
  } else {
    localStorage.setItem(BYOK_KEY, val);
    showToast("API key saved locally (excluded from backups)");
  }
  renderSync();
}

function clearByokKey() {
  localStorage.removeItem(BYOK_KEY);
  const el = document.getElementById("byokKeyInput");
  if (el) el.value = "";
  renderSync();
  showToast("API key removed");
}

function exportBackup() {
  const cleanExport = {
    version: "8.0",
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    profile: state.profile,
    balls: state.balls,
    patterns: state.patterns,
    recs: state.recs,
    lastSyncedAt: state.lastSyncedAt,
    shotEvents: state.shotEvents,
    notes: state.notes,
    feedback: state.feedback
  };
  const blob = new Blob([JSON.stringify(cleanExport, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `strikelab-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("JSON backup exported");
}

function triggerImport() {
  const input = document.getElementById("importFileInput");
  if (input) input.click();
}

function handleImportFile(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!Array.isArray(data.balls) || !data.balls.length || !data.balls[0].id) {
        throw new Error("Missing balls");
      }
      state = migrateState({ ...state, ...data, selectedStrategySlotKey: null });
      refreshAllMatrices();
      saveState();
      renderAll();
      showToast("Backup restored");
    } catch (err) {
      showToast("Invalid JSON backup file");
    }
  };
  reader.readAsText(file);
  e.target.value = "";
}

function resetAppDefaults() {
  if (!confirm("Reset StrikeLab Pro back to starter balls, patterns, and settings?")) return;
  state = JSON.parse(JSON.stringify(DEFAULT_STATE));
  saveState();
  renderAll();
  showToast("Reset to starter defaults");
}

// ============================================================================
// ARSENAL, PATTERNS & MODALS
// ============================================================================
function renderArsenal() {
  const list = document.getElementById("arsenalList");
  if (list) {
    list.innerHTML = state.balls.map(b => {
      const sel = b.id === state.selectedBallId ? "selected" : "";
      const safeName = escapeHtml(b.name);
      const safeId = escapeHtml(b.id);
      const safeColor = isValidHex(b.color) ? b.color : "#ea580c";
      const thumb = b.logoImg
        ? `<img src="${b.logoImg}" alt="${safeName}" />`
        : `<div class="ball-dot" style="background:${safeColor}"></div>`;
      const meta = normalizeBallSpecs(b);
      const warnBadge = meta.flags.includes("diff_exceeds_usbc_max")
        ? `<span class="badge" style="background:#fee2e2;color:#b91c1c;">Check Diff (&gt;0.060)</span>`
        : "";
      const layoutBadge = meta.layoutStatus === "layout_unknown"
        ? `<span class="badge" style="opacity:0.75;">Layout unknown</span>`
        : `<span class="badge">${escapeHtml(b.layout)}</span>`;
      return `
        <div class="ball-card ${sel}" onclick="selectBall('${safeId}')">
          <div class="ball-thumb">${thumb}</div>
          <div class="ball-info">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
              <h3 class="ball-name">${safeName}</h3>
              <button type="button" class="btn btn-sm" onclick="event.stopPropagation();openBallModal('${safeId}')">Edit</button>
            </div>
            <div class="ball-meta">${escapeHtml(b.weight)} • ${escapeHtml(b.cover || "Coverstock auto-fills on AI Sync")}</div>
            <div>
              <span class="badge">${escapeHtml(b.pin || "Pin Up")}</span>
              ${b.specs ? `<span class="badge">${escapeHtml(b.specs)}</span>` : ""}
              ${layoutBadge}${warnBadge}
            </div>
          </div>
        </div>`;
    }).join("");
  }

  const patList = document.getElementById("patternList");
  if (patList) {
    patList.innerHTML = state.patterns.map(p => {
      const hasRecs = state.recs && state.recs[p.id];
      const safeId = escapeHtml(p.id);
      return `
        <div class="ball-card" style="cursor:default;">
          <div class="ball-info">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <h4 class="ball-name" style="font-size:16px;">${escapeHtml(p.name)}</h4>
              <button type="button" class="btn btn-sm" onclick="openPatternModal('${safeId}')">Edit</button>
            </div>
            <div class="ball-meta" style="margin-bottom:6px;">${escapeHtml(p.specs || "Lane telemetry auto-fills on AI Sync")}</div>
            <span class="badge">${hasRecs ? "Strategy Cached Offline" : "Not Synced Yet"}</span>
          </div>
        </div>`;
    }).join("");
  }
}

function selectBall(id) {
  state.selectedBallId = id;
  state.selectedStrategySlotKey = null;
  saveState();
  applyTheme();
  renderArsenal();
}

function openBallModal(ballId) {
  const modal = document.getElementById("ballModal");
  const delBtn = document.getElementById("deleteBallBtn");
  if (ballId) {
    const b = state.balls.find(x => x.id === ballId);
    if (!b) return;
    document.getElementById("ballModalTitle").textContent = "Edit Bowling Ball";
    document.getElementById("editBallId").value = b.id;
    document.getElementById("ballNameInput").value = b.name;
    document.getElementById("ballWeightInput").value = b.weight || "15 lb";
    document.getElementById("ballLayoutInput").value = b.layout || "";
    modalBallColor = b.color || "#ea580c";
    modalBallSwatches = Array.isArray(b.colors) && b.colors.length ? b.colors : [modalBallColor];
    modalBallColorLocked = !!b.colorLocked;
    modalBallPin = b.pin || "Pin Up";
    modalLogoImg = b.logoImg || "";
    modalLayoutImg = b.layoutImg || "";
    delBtn.style.display = state.balls.length > 1 ? "inline-flex" : "none";
  } else {
    document.getElementById("ballModalTitle").textContent = "Add Bowling Ball";
    document.getElementById("editBallId").value = "";
    document.getElementById("ballNameInput").value = "";
    document.getElementById("ballWeightInput").value = "15 lb";
    document.getElementById("ballLayoutInput").value = "";
    modalBallColor = "#ea580c";
    modalBallSwatches = ["#ea580c"];
    modalBallColorLocked = false;
    modalBallPin = "Pin Up";
    modalLogoImg = "";
    modalLayoutImg = "";
    delBtn.style.display = "none";
  }
  renderBallModalControls();
  modal.classList.add("open");
}

function closeBallModal() {
  document.getElementById("ballModal").classList.remove("open");
}

function renderBallModalControls() {
  const swRow = document.getElementById("ballSwatchRow");
  const syncedColors = Array.from(new Set(
    (Array.isArray(modalBallSwatches) && modalBallSwatches.length ? modalBallSwatches : [modalBallColor]).filter(Boolean)
  ));

  swRow.innerHTML = syncedColors.map(hex => `
    <button type="button" class="swatch-btn ${hex.toLowerCase() === modalBallColor.toLowerCase() ? "active" : ""}"
      style="background:${hex};" onclick="pickBallSwatch('${hex}')"></button>
  `).join("");

  const pinRow = document.getElementById("pinPosPills");
  pinRow.innerHTML = "";
  PIN_OPTIONS.forEach(p => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `pill ${p === modalBallPin ? "active" : ""}`;
    btn.textContent = p;
    btn.onclick = () => pickBallPin(p);
    pinRow.appendChild(btn);
  });

  document.getElementById("logoPreview").innerHTML = modalLogoImg
    ? `<img src="${modalLogoImg}" alt="Ball Logo" />`
    : `<span style="font-size:12px;color:var(--muted);">No Logo Photo</span>`;
  document.getElementById("layoutPreview").innerHTML = modalLayoutImg
    ? `<img src="${modalLayoutImg}" alt="Drill Layout" />`
    : `<span style="font-size:12px;color:var(--muted);">No Layout Photo</span>`;
}

function pickBallSwatch(hex) {
  modalBallColor = hex;
  modalBallColorLocked = true;
  renderBallModalControls();
}

function pickBallPin(pin) {
  modalBallPin = pin;
  renderBallModalControls();
}

function triggerBallPhoto(slot, mode) {
  const input = document.getElementById(`${slot}${mode === "cam" ? "Cam" : "File"}Input`);
  if (input) input.click();
}

function clearBallPhoto(slot) {
  if (slot === "logo") modalLogoImg = "";
  else modalLayoutImg = "";
  renderBallModalControls();
}

function handleBallPhoto(e, slot) {
  const file = e.target.files && e.target.files[0];
  e.target.value = "";
  if (!file) return;

  const reader = new FileReader();
  reader.onerror = () => showToast("Could not read photo file");
  reader.onload = () => {
    const img = new Image();
    img.onerror = () => showToast("Unsupported phone photo format (try JPG/PNG)");
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const maxDim = 420;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      canvas.width = Math.max(1, Math.round((img.width || 1) * scale));
      canvas.height = Math.max(1, Math.round((img.height || 1) * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return showToast("Canvas unavailable");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
      if (slot === "logo") modalLogoImg = dataUrl;
      else modalLayoutImg = dataUrl;
      renderBallModalControls();
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

function copyVisionLayoutPrompt() {
  const name = document.getElementById("ballNameInput").value.trim() || "this bowling ball";
  const hand = state.profile.hand;
  const prompt = `Inspect my bowling ball drill layout photo for my ${name} (${hand} bowler). Identify whether the pin is Pin Up, Pin Down, Neutral/CG Stack, or Short Pin relative to the finger holes, and estimate the dual-angle or VLS layout numbers in 2 concise bullet points.`;
  copyText(prompt, "Vision Layout Prompt copied — paste with your photo in Google AI Mode");
}

function saveBall() {
  const id = document.getElementById("editBallId").value;
  const name = document.getElementById("ballNameInput").value.trim();
  if (!name) return showToast("Enter a ball name");
  const weight = document.getElementById("ballWeightInput").value;
  const layout = document.getElementById("ballLayoutInput").value.trim();

  if (id) {
    const idx = state.balls.findIndex(b => b.id === id);
    if (idx !== -1) {
      const prev = state.balls[idx];
      const nameChanged = prev.name.toLowerCase() !== name.toLowerCase();
      state.balls[idx] = {
        ...prev,
        name,
        weight,
        layout,
        cover: nameChanged ? "" : prev.cover,
        specs: nameChanged ? "" : prev.specs,
        enrichmentSource: nameChanged ? null : (prev.enrichmentSource || "manual"),
        enrichedAt: nameChanged ? null : (prev.enrichedAt || null),
        color: modalBallColor,
        colorLocked: modalBallColorLocked,
        pin: modalBallPin,
        logoImg: modalLogoImg,
        layoutImg: modalLayoutImg
      };
    }
  } else {
    const targetId = "b" + Date.now();
    state.balls.push({
      id: targetId,
      name,
      weight,
      cover: "",
      specs: "",
      enrichmentSource: null,
      enrichedAt: null,
      color: modalBallColor,
      colors: [modalBallColor],
      colorLocked: modalBallColorLocked,
      pin: modalBallPin,
      layout,
      logoImg: modalLogoImg,
      layoutImg: modalLayoutImg
    });
    state.selectedBallId = targetId;
    state.selectedStrategySlotKey = null;
  }
  refreshAllMatrices();
  saveState();
  closeBallModal();
  renderAll();
  showToast("Ball saved");
}

function deleteBall() {
  const id = document.getElementById("editBallId").value;
  if (!id) return;
  if (state.balls.length <= 1) return showToast("Keep at least 1 ball in your arsenal");
  const ball = state.balls.find(b => b.id === id);
  if (!confirm(`Delete "${ball ? ball.name : "this ball"}"?`)) return;
  state.balls = state.balls.filter(b => b.id !== id);
  refreshBallIds.delete(id);
  if (state.selectedBallId === id) {
    state.selectedBallId = state.balls[0].id;
    state.selectedStrategySlotKey = null;
  }
  refreshAllMatrices();
  saveState();
  closeBallModal();
  renderAll();
  showToast("Ball deleted");
}

function openPatternModal(patId) {
  const modal = document.getElementById("patternModal");
  const delBtn = document.getElementById("deletePatternBtn");
  if (patId) {
    const p = state.patterns.find(x => x.id === patId);
    if (!p) return;
    document.getElementById("patternModalTitle").textContent = "Edit Oil Pattern / Center";
    document.getElementById("editPatternId").value = p.id;
    document.getElementById("patternNameInput").value = p.name;
    document.getElementById("patternSpecsInput").value = p.specs || "";
    delBtn.style.display = state.patterns.length > 1 ? "inline-flex" : "none";
  } else {
    document.getElementById("patternModalTitle").textContent = "Add Oil Pattern / Center";
    document.getElementById("editPatternId").value = "";
    document.getElementById("patternNameInput").value = "";
    document.getElementById("patternSpecsInput").value = "";
    delBtn.style.display = "none";
  }
  modal.classList.add("open");
}

function closePatternModal() {
  document.getElementById("patternModal").classList.remove("open");
}

function savePattern() {
  const id = document.getElementById("editPatternId").value;
  const name = document.getElementById("patternNameInput").value.trim();
  if (!name) return showToast("Enter a center or pattern name");
  const specs = document.getElementById("patternSpecsInput").value.trim();

  if (id) {
    const idx = state.patterns.findIndex(p => p.id === id);
    if (idx !== -1) {
      const prev = state.patterns[idx];
      const nameChanged = prev.name.toLowerCase() !== name.toLowerCase();
      state.patterns[idx] = {
        ...prev,
        name,
        specs: nameChanged ? "" : specs,
        enrichmentSource: nameChanged ? null : (specs ? (prev.enrichmentSource || "manual") : null),
        enrichedAt: nameChanged ? null : (prev.enrichedAt || null)
      };
    }
  } else {
    const targetId = "p" + Date.now();
    state.patterns.push({
      id: targetId,
      name,
      specs,
      enrichmentSource: specs ? "manual" : null,
      enrichedAt: null
    });
    state.activePatternId = targetId;
  }
  saveState();
  closePatternModal();
  renderAll();
  showToast("Pattern saved");
}

function deletePattern() {
  const id = document.getElementById("editPatternId").value;
  if (!id) return;
  if (state.patterns.length <= 1) return showToast("Keep at least 1 oil pattern");
  const pat = state.patterns.find(p => p.id === id);
  if (!confirm(`Delete "${pat ? pat.name : "this pattern"}"?`)) return;
  state.patterns = state.patterns.filter(p => p.id !== id);
  refreshPatternIds.delete(id);
  ["recs", "matrices", "lastSyncedAt", "shotEvents", "notes", "feedback"].forEach(k => delete state[k][id]);
  if (state.activePatternId === id) state.activePatternId = state.patterns[0].id;
  saveState();
  closePatternModal();
  renderAll();
  showToast("Pattern deleted");
}

// ============================================================================
// STRATEGY RENDER & FEEDBACK
// ============================================================================
function renderStrategy() {
  const patPills = document.getElementById("strategyPatternPills");
  if (!patPills) return;
  patPills.innerHTML = "";
  state.patterns.forEach(p => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill" + (p.id === state.activePatternId ? " active" : "");
    btn.textContent = p.name;
    btn.onclick = () => {
      state.activePatternId = p.id;
      state.selectedStrategySlotKey = null;
      saveState();
      renderAll();
    };
    patPills.appendChild(btn);
  });

  const activePat = state.patterns.find(p => p.id === state.activePatternId) || state.patterns[0];
  document.getElementById("activePatternSpecs").textContent = activePat
    ? (activePat.specs || "Tap Sync to fetch lane telemetry & game plans.")
    : "";

  const condPills = document.getElementById("strategyCondPills");
  condPills.innerHTML = "";
  CONDITIONS.forEach(c => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill" + (c.id === state.activeCondition ? " active" : "");
    btn.textContent = c.label;
    btn.onclick = () => {
      state.activeCondition = c.id;
      state.selectedStrategySlotKey = null;
      saveState();
      renderStrategy();
    };
    condPills.appendChild(btn);
  });

  const logs = (activePat && state.feedback[activePat.id]) || [];
  const fbBox = document.getElementById("patternFeedbackBox");
  if (logs.length > 0) {
    fbBox.style.display = "block";
    document.getElementById("patternFeedbackText").textContent = logs.join(" | ");
  } else {
    fbBox.style.display = "none";
  }

  const cardsEl = document.getElementById("strategyCards");
  cardsEl.innerHTML = "";
  const patRecs = activePat ? state.recs[activePat.id] : null;
  const rows = patRecs && Array.isArray(patRecs[state.activeCondition]) ? patRecs[state.activeCondition] : [];
  const fallbackGrip = getDefaultFingerGrip(state.profile.style);

  if (!rows.length) {
    cardsEl.innerHTML = `<div class="card"><h3 class="card-title" style="font-size:18px;">No Synced Plan for ${escapeHtml(activePat ? activePat.name : "Pattern")} Yet</h3><p class="card-sub">Open Sync to generate tailored board lines, hand positions, and ball rankings for this pattern.</p><button type="button" class="btn btn-primary" onclick="openSyncWithMode('pattern')">Go to Sync</button></div>`;
    return;
  }

  const defaultSlotKey = makeSlotKey((state.balls.find(b => b.id === rows[0][0]) || state.balls[0] || { id: "b1" }).id, 0);
  const activeSlotKey = state.selectedStrategySlotKey || defaultSlotKey;

  rows.forEach((r, idx) => {
    const ball = state.balls.find(b => b.id === r[0]) || state.balls[0];
    if (!ball) return;
    const slotKey = makeSlotKey(ball.id, idx);
    const safeSlotKey = escapeHtml(slotKey);
    const accentHex = isValidHex(ball.color) ? ball.color : "#ea580c";
    const { r: cr, g: cg, b: cb } = hexToRgb(accentHex);
    const isSelectedCard = slotKey === activeSlotKey;
    const rankLabel = state.balls.length === 1 ? `Line Option #${idx + 1}` : `#${idx + 1} Recommended Ball`;
    const tipInfo = buildLiveProTip(ball, r, activePat.id, state.activeCondition, idx);
    const matrixCell = state.matrices?.[activePat.id]?.[ball.id]?.[state.activeCondition];
    const axisDeg = normalizeAxisRotation(r[5], matrixCell?.axisDeg ?? 15);
    const clockDisplay = axisDegToClockDisplay(axisDeg, state.profile.hand);

    const reactionButtonsHtml = SHOT_REACTIONS.map(rx => `
      <button type="button" class="pill" onclick="logShotReaction('${safeSlotKey}','${escapeHtml(rx.logLabel)}','${rx.symptomId}')">${escapeHtml(rx.label)}</button>
    `).join("");

    const card = document.createElement("div");
    card.className = `card strategy-card${isSelectedCard ? " synced" : ""}`;
    card.dataset.slotKey = slotKey;
    card.dataset.ballColor = accentHex;
    card.setAttribute("role", "button");
    card.setAttribute("tabindex", "0");
    card.setAttribute("aria-pressed", isSelectedCard ? "true" : "false");
    card.style.setProperty("--card-accent", accentHex);
    card.style.setProperty("--card-glow", `rgba(${cr}, ${cg}, ${cb}, 0.22)`);

    card.onclick = e => {
      if (e.target.closest("input, button, textarea, select, label")) return;
      selectStrategyCard(slotKey, ball.id);
    };
    card.onkeydown = e => {
      if (e.target !== card) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectStrategyCard(slotKey, ball.id);
      }
    };

    card.innerHTML = `
      <span class="rank-badge">${rankLabel}</span>
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;">
        <div class="ball-thumb" style="width:44px;height:44px;">
          ${ball.logoImg ? `<img src="${ball.logoImg}" alt="${escapeHtml(ball.name)}" />` : `<div class="ball-dot" style="background:${escapeHtml(accentHex)};"></div>`}
        </div>
        <div>
          <div class="ball-name">${escapeHtml(ball.name)}</div>
          <div style="font-size:13px;color:var(--muted);">${escapeHtml(ball.weight)}</div>
        </div>
      </div>
      <ul class="setup-list">
        <li><strong>Feet Alignment</strong><span>${escapeHtml(r[1] || "20 Board")}</span></li>
        <li><strong>Target / Arrows</strong><span>${escapeHtml(r[2] || "10 Board")}</span></li>
        <li><strong>Finger / Grip</strong><span>${escapeHtml(r[3] || fallbackGrip)}</span></li>
        <li><strong>Hand Release</strong><span>${escapeHtml(r[4] || "Behind ball")}</span></li>
        <li><strong>Hand Set Position</strong><span>${escapeHtml(clockDisplay)} (${axisDeg}°)</span></li>
      </ul>
      <div class="note-row">
        <input
          id="freeformFeedbackInput-${safeSlotKey}"
          class="note-input"
          type="text"
          placeholder="Lane/shot note for ${escapeHtml(ball.name)}..."
          onkeydown="if(event.key==='Enter'){event.preventDefault();addFreeformFeedback('${safeSlotKey}');}"
        />
        <button type="button" class="btn btn-sm" onclick="addFreeformFeedback('${safeSlotKey}')">Save Note</button>
      </div>
      <hr class="card-divider" />
      <div>
        <span class="section-label">Shot Troubleshooter &amp; Reaction Log</span>
        <div class="pill-row" style="margin-bottom:0;">${reactionButtonsHtml}</div>
      </div>
      <div class="pro-tip-box">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
          <strong>${escapeHtml(tipInfo.label)}:</strong>
          ${tipInfo.badge ? `<span class="badge">${escapeHtml(tipInfo.badge)}</span>` : ""}
        </div>
        <div>${escapeHtml(tipInfo.text)}</div>
      </div>
    `;
    cardsEl.appendChild(card);
  });
}

function addFreeformFeedback(slotKey) {
  const activePat = state.patterns.find(p => p.id === state.activePatternId);
  const input = document.getElementById(`freeformFeedbackInput-${slotKey}`);
  if (!activePat || !input) return;

  const text = input.value.trim();
  if (!text) return showToast("Type a lane or shot note first");

  const { ballId, slotIdx } = parseSlotKey(slotKey);
  const patId = activePat.id;
  const condId = state.activeCondition || "fresh";
  const ball = state.balls.find(b => b.id === ballId) || state.balls[0];

  state.notes[patId] = [...(state.notes[patId] || []), {
    ballId: ball ? ball.id : null,
    slotKey: makeSlotKey(ball ? ball.id : ballId, slotIdx),
    condition: condId,
    text,
    ts: Date.now()
  }].slice(-20);

  const ballPrefix = ball ? `${ball.name} ` : "";
  state.feedback[patId] = [...(state.feedback[patId] || []), `${ballPrefix}(${condId}) Note: ${text}`].slice(-15);

  input.value = "";
  saveState();
  renderStrategy();
  showToast("Note saved for next sync");
}

function logShotReaction(slotKey, label, troubleId) {
  const activePat = state.patterns.find(p => p.id === state.activePatternId);
  const { ballId, slotIdx } = parseSlotKey(slotKey);
  const ball = state.balls.find(b => b.id === ballId);
  if (!activePat || !ball) return;

  const patId = activePat.id;
  const condId = state.activeCondition || "fresh";

  state.feedback[patId] = [...(state.feedback[patId] || []), `${ball.name} (${condId}): ${label}`].slice(-15);
  state.shotEvents[patId] = [...(state.shotEvents[patId] || []), {
    ballId,
    slotKey: makeSlotKey(ballId, slotIdx),
    condition: condId,
    symptomId: troubleId || "strike",
    label,
    ts: Date.now()
  }].slice(-40);

  state.activeTroubleBallId = ballId;
  saveState();
  renderStrategy();
  showToast(`Logged: ${label}`);
}

function clearPatternFeedback() {
  const activePat = state.patterns.find(p => p.id === state.activePatternId);
  if (!activePat) return;
  delete state.feedback[activePat.id];
  delete state.shotEvents[activePat.id];
  delete state.notes[activePat.id];
  saveState();
  renderStrategy();
  showToast("Pattern feedback cleared");
}

function syncStrategyFromFeedback() {
  const hasKey = Boolean((localStorage.getItem(BYOK_KEY) || "").trim());
  openSyncWithMode("strategy", { patternId: state.activePatternId });
  if (hasKey) {
    runByokAutoSync();
  } else {
    copyPromptOnly();
  }
}

// ============================================================================
// AI SYNC, ENRICHMENT & SUPPORT
// ============================================================================
function renderSyncSubmenus(activePat) {
  const isPattern = activeSyncMode === "pattern";
  const isArsenal = activeSyncMode === "arsenal";
  const isStrategy = activeSyncMode === "strategy";

  const subPattern = document.getElementById("syncSubPattern");
  const subArsenal = document.getElementById("syncSubArsenal");
  const subStrategy = document.getElementById("syncSubStrategy");

  if (subPattern) subPattern.style.display = isPattern ? "block" : "none";
  if (subArsenal) subArsenal.style.display = isArsenal ? "block" : "none";
  if (subStrategy) subStrategy.style.display = isStrategy ? "block" : "none";

  const centerLabel = document.getElementById("syncActiveCenterLabel");
  if (centerLabel) centerLabel.textContent = activePat ? activePat.name : "None";

  if (isStrategy) {
    const patBox = document.getElementById("strategyPatternList");
    if (patBox) {
      patBox.innerHTML = state.patterns.map((p) => {
        const isActive = activePat && p.id === activePat.id;
        const noteCount = Array.isArray(state.notes?.[p.id]) ? state.notes[p.id].length : 0;
        const fbCount = Array.isArray(state.feedback?.[p.id]) ? state.feedback[p.id].length : 0;
        const countText = (noteCount || fbCount)
          ? `${noteCount} note${noteCount === 1 ? "" : "s"} • ${fbCount} log${fbCount === 1 ? "" : "s"}`
          : "No notes yet";
        return `
          <label class="check-row">
            <span>
              <input
                type="radio"
                name="strategySyncPattern"
                ${isActive ? "checked" : ""}
                onchange="selectStrategySyncPattern('${escapeHtml(p.id)}')"
              />
              <span>${escapeHtml(p.name)}</span>
            </span>
            <span class="badge">${isActive ? "Active • " : ""}${escapeHtml(countText)}</span>
          </label>
        `;
      }).join("");
    }
    return;
  }

  if (!isArsenal) return;
  ensureRefreshSelections();

  const ballBox = document.getElementById("refreshBallChecklist");
  if (ballBox) {
    ballBox.innerHTML = state.balls.map((b) => `
      <label class="check-row">
        <span>
          <input type="checkbox" ${refreshBallIds.has(b.id) ? "checked" : ""} onchange="toggleRefreshSelection('ball','${escapeHtml(b.id)}',this.checked)" />
          <span>${escapeHtml(b.name)} (${escapeHtml(b.weight)})</span>
        </span>
      </label>
    `).join("");
  }

  const patBox = document.getElementById("refreshPatternChecklist");
  if (patBox) {
    patBox.innerHTML = state.patterns.map((p) => `
      <label class="check-row">
        <span>
          <input type="checkbox" ${refreshPatternIds.has(p.id) ? "checked" : ""} onchange="toggleRefreshSelection('pattern','${escapeHtml(p.id)}',this.checked)" />
          <span>${escapeHtml(p.name)}</span>
        </span>
      </label>
    `).join("");
  }
}

function renderSync() {
  const sel = document.getElementById("syncPatternSelect");
  if (sel) {
    sel.innerHTML = "";
    state.patterns.forEach(p => {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.name;
      if (p.id === state.activePatternId) opt.selected = true;
      sel.appendChild(opt);
    });
  }

  const modeSel = document.getElementById("syncModeSelect");
  if (modeSel) modeSel.value = activeSyncMode;

  const hintEl = document.getElementById("syncModeHint");
  if (hintEl) hintEl.textContent = getSyncModeConfig().hint;

  const activePat = state.patterns.find(p => p.id === state.activePatternId) || state.patterns[0];
  renderSyncSubmenus(activePat);

  const badge = document.getElementById("syncStatusBadge");
  if (badge) badge.textContent = activePat && state.recs[activePat.id] ? "Synced & Cached Offline" : "Needs Sync";

  const byokKey = (localStorage.getItem(BYOK_KEY) || "").trim();
  const wrap = document.getElementById("byokSyncWrap");
  if (wrap) wrap.style.display = byokKey ? "block" : "none";
}

function onSyncPatternChange() {
  state.activePatternId = document.getElementById("syncPatternSelect").value;
  state.selectedStrategySlotKey = null;
  saveState();
  renderSync();
}

function clearAiJsonInput() {
  const el = document.getElementById("aiJsonInput");
  if (!el) return;
  el.value = "";
  showToast("Paste box cleared");
}

function isBallEnriched(ball) {
  if (!ball) return false;
  const prov = getBallProvenance(ball);
  const hasCover = Boolean(String(ball.cover || "").trim()) && ball.cover !== "Unknown";
  const hasSpecs = Boolean(String(ball.specs || "").trim());
  const hasColors = Array.isArray(ball.colors) && ball.colors.length > 0;
  return prov.source === "ai" && hasCover && hasSpecs && hasColors;
}

function shouldEnrichBall(ball, { force = false } = {}) {
  if (!ball) return false;
  if (force) return true;
  return ballNeedsLookup(ball);
}

function mergeBallEnrichment(target, incoming, { force = false } = {}) {
  if (!target || !incoming) return false;
  let unverifiedSpec = false;
  let appliedAny = false;

  if (incoming.name && (force || !target.name)) {
    target.name = String(incoming.name).trim();
    appliedAny = true;
  }
  if (incoming.cover && (force || !target.cover || target.cover === "Unknown")) {
    target.cover = String(incoming.cover).trim();
    appliedAny = true;
  }
  if (typeof incoming.specs === "string" && incoming.specs.trim() && (force || !target.specs)) {
    const meta = normalizeBallSpecs({ specs: incoming.specs });
    if (!meta.flags.includes("diff_exceeds_usbc_max")) {
      target.specs = incoming.specs.trim();
      appliedAny = true;
    } else {
      unverifiedSpec = true;
    }
  }
  if (Array.isArray(incoming.colors) && incoming.colors.length) {
    const hasExistingPalette = Array.isArray(target.colors) && target.colors.length > 0;
    if (force || !hasExistingPalette) {
      const merged = normalizeHexList(incoming.colors, target.color, target.colorLocked);
      if (merged.length) {
        target.colors = merged;
        if (!target.colorLocked) target.color = merged[0];
        appliedAny = true;
      }
    }
  }

  if (appliedAny) {
    target.enrichmentSource = "ai";
    target.enrichedAt = Date.now();
  }
  return unverifiedSpec;
}

function isPatternEnriched(pattern) {
  if (!pattern) return false;
  const prov = getPatternProvenance(pattern);
  const specs = String(pattern.specs || "").trim();
  return prov.source === "ai" && specs.length >= 12 && !/pending|unknown/i.test(specs);
}

function stopSyncPhraseRotator() {
  if (syncPhraseTimer) {
    clearInterval(syncPhraseTimer);
    syncPhraseTimer = null;
  }
}

function setSyncBusyUi(busy, message = "") {
  const btn = document.getElementById("byokAutoSyncBtn");
  const statusEl = document.getElementById("aiSyncStatus");

  if (btn) {
    if (!btn.dataset.origLabel) {
      btn.dataset.origLabel = btn.textContent?.trim() || "Auto-Sync Now";
    }
    btn.disabled = Boolean(busy);
    btn.setAttribute("aria-busy", busy ? "true" : "false");
    btn.textContent = busy ? (message || "Syncing…") : btn.dataset.origLabel;
  }

  stopSyncPhraseRotator();
  if (!statusEl) return;

  if (busy) {
    syncPhraseIndex = 0;
    statusEl.innerHTML = `
      <span class="ball-return-track" aria-hidden="true">
        <span class="ball-return-sphere"></span>
      </span>
      <span class="sync-status-text"></span>
      <div class="sync-time-note">May take between 1-3 minutes to complete sync.</div>
    `;
    const label = statusEl.querySelector(".sync-status-text");
    const updatePhrase = () => {
      const phrase = SYNC_PHRASES[syncPhraseIndex % SYNC_PHRASES.length];
      syncPhraseIndex += 1;
      if (label) label.textContent = phrase;
    };
    updatePhrase();
    syncPhraseTimer = setInterval(updatePhrase, 2400);
  } else if (message) {
    statusEl.textContent = message;
  }
}

function sleepWithJitter(attempt) {
  const exp = Math.min(BYOK_RETRY_CAP_MS, BYOK_RETRY_BASE_MS * Math.pow(2, attempt));
  const jitter = Math.floor(Math.random() * 250);
  return new Promise(resolve => setTimeout(resolve, exp + jitter));
}

function isTransientHttpError(status) {
  return status === 429 || status === 503;
}

function isTransientNetworkError(err) {
  if (!err) return false;
  if (err.name === "AbortError" || err.name === "TimeoutError") return true;
  if (err instanceof TypeError) return true;
  return /network|timeout|fetch|econnreset|etimedout/i.test(String(err.message || ""));
}

function renderByokFallbackAction(containerId = "aiSyncStatus") {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = `
    <span class="sync-err">Auto-sync failed. Your pasted text is preserved.</span>
    <button type="button" class="btn btn-soft btn-sm" onclick="copyAndOpenAI()">
      Copy Prompt &amp; Open AI
    </button>
  `;
}

function buildArsenalSyncPrompt(activePat = null) {
  ensureRefreshSelections();
  const pat = activePat || state.patterns.find(p => p.id === state.activePatternId) || state.patterns[0];
  const selectedBalls = state.balls.filter(b => refreshBallIds.has(b.id));
  const selectedPatterns = state.patterns.filter(p => refreshPatternIds.has(p.id));

  const ballList = selectedBalls.length ? selectedBalls : state.balls;
  const patternList = selectedPatterns.length ? selectedPatterns : (pat ? [pat] : []);

  const ballLines = ballList.map(b => {
    const prov = getBallProvenance(b);
    return `- id:"${b.id}", name:"${b.name}", weight:"${b.weight}", cover:"${b.cover || "unknown"}", specs:"${b.specs || "unknown"}", source:"${prov.source || "none"}"`;
  }).join("\n");

  const patternLines = patternList.map(p => {
    const prov = getPatternProvenance(p);
    return `- id:"${p.id}", name:"${p.name}", currentSpecs:"${p.specs || "lookup"}", source:"${prov.source || "none"}"`;
  }).join("\n");

  const schemaObj = {
    balls: [{ id: "b1", name: "Official Name", cover: "Coverstock", specs: "RG • Diff • Sym/Asym", colors: ["#hex1", "#hex2", "#hex3"] }],
    patterns: patternList.map(p => ({
      id: p.id,
      name: "Official Pattern Name",
      specs: "Length: <ft> ft | Volume: <total> mL (<fwd> mL Fwd / <rev> mL Rev) | Ratio: <ratio> | Surface: <Lane Surface Type & Behavior>"
    })),
    pattern: pat ? { id: pat.id, name: "Official Pattern Name", specs: "Length: <ft> ft | Volume: <total> mL (<fwd> mL Fwd / <rev> mL Rev) | Ratio: <ratio> | Surface: <Lane Surface Type & Behavior>" } : undefined
  };

  return `You are an expert USBC bowling equipment and oil pattern specialist. Output ONLY valid minified JSON with NO markdown fences, NO commentary, and NO trailing text.

Selected Oil Patterns to Refresh:
${patternLines}
Selected Balls to Refresh:
${ballLines}

Rules:
1. No unescaped double quotes inside string values.
2. Enrich cover & specs: Return official ball name, coverstock, and specs ("RG • Diff • Sym/Asym") for every ball listed.
3. Enrich cover & palette: Return 2 to 3 hexes in "colors" (never 4), starting with the engraved logo/pin color followed by distinct coverstock colors. Include at most one dark neutral (lightness under 25%)—do NOT return 3 black/near-black shades—and do not pad if 2 hexes are accurate.
4. Format pattern specs: Return "specs" as "Length: <ft> ft | Volume: <total> mL (<fwd> mL Fwd / <rev> mL Rev) | Ratio: <ratio> | Surface: <Lane Surface Type & Behavior>" (no addresses, phone numbers, or venue contact info) for every pattern listed in "patterns" (and mirror active pattern in "pattern").
5. Standardize names & center format: Auto-spellcheck ball/pattern names; if a center is included, format as "Pattern Name - Center Name".

Exact JSON Schema:
${JSON.stringify(schemaObj)}`;
}

function syncArsenalFromPage() {
  const hasKey = Boolean((localStorage.getItem(BYOK_KEY) || "").trim());
  openSyncWithMode("arsenal", { selectAllArsenal: true, ballId: state.selectedBallId, patternId: state.activePatternId });
  if (hasKey) {
    runByokArsenalSync();
  } else {
    const pat = state.patterns.find(p => p.id === state.activePatternId) || state.patterns[0];
    copyText(buildArsenalSyncPrompt(pat), "Arsenal & Pattern Refresh prompt copied! Paste into AI, then paste JSON back here.");
  }
}

async function runByokSync(mode = activeSyncMode) {
  if (byokSyncInFlight) {
    return showToast("Sync already in progress");
  }

  const key = (localStorage.getItem(BYOK_KEY) || "").trim();
  if (!key) {
    renderByokFallbackAction();
    return showToast("Save a Gemini API key in Profile first");
  }

  const targetPat = state.patterns.find(p => p.id === state.activePatternId) || state.patterns[0];
  if (!targetPat) return showToast("Select an oil pattern first");

  const cfg = getSyncModeConfig(mode);
  byokSyncInFlight = true;
  setSyncBusyUi(true, cfg.busyLabel);

  const inputEl = document.getElementById("aiJsonInput");
  const prompt = cfg.buildPrompt(targetPat);

  try {
    const result = await callGeminiJsonWithRetry(prompt, null, {
      requireKey: true,
      onAttempt: (attempt) => {
        setSyncBusyUi(true, attempt === 0 ? cfg.busyLabel : "Retrying…");
      }
    });

    if (inputEl && result?.rawText) inputEl.value = result.rawText;

    const check = validateAiPayload(result?.parsed, targetPat, state.balls);
    if (!check.ok) {
      setSyncBusyUi(false);
      renderByokFallbackAction();
      showToast(`${cfg.label} rejected: ${check.reason}`);
      return;
    }

    commitValidatedAiPayload(check.data, targetPat, {
      clearInput: true,
      forceEnrich: cfg.forceEnrich,
      allowRecs: cfg.allowRecs,
      landingTab: cfg.landingTab,
      allowedBallIds: mode === "arsenal" ? refreshBallIds : null,
      allowedPatternIds: mode === "arsenal" ? refreshPatternIds : null
    });
    setSyncBusyUi(false);
  } catch (err) {
    console.error(`BYOK ${cfg.label} error:`, err);
    if (err?.rawText && inputEl) inputEl.value = err.rawText;
    setSyncBusyUi(false);
    renderByokFallbackAction();
    const msg = err?.status === 401 || err?.status === 403
      ? "Invalid API key (not retried)"
      : err?.status === 400
        ? "Bad request/schema (not retried)"
        : (err?.name === "AbortError" || err?.name === "TimeoutError")
          ? "Request timed out"
          : (err?.message || `${cfg.label} failed`);
    showToast(`${cfg.label} failed: ${msg}`);
  } finally {
    byokSyncInFlight = false;
  }
}

function runByokAutoSync() {
  return runByokSync(activeSyncMode);
}

function runByokArsenalSync() {
  return runByokSync("arsenal");
}

function buildPatternSyncPrompt({ includeBalls = true, includePattern = true } = {}) {
  const pat = state.patterns.find(p => p.id === state.activePatternId) || state.patterns[0];
  const prof = state.profile;
  const ballLines = state.balls.map(b => {
    const meta = normalizeBallSpecs(b);
    const prov = getBallProvenance(b);
    return `- id:"${b.id}", name:"${b.name}", weight:"${b.weight}", cover:"${b.cover || "unknown"}", specs:"${b.specs || "unknown"}", source:"${prov.source || "none"}", pin:"${b.pin}", layout:"${meta.layoutStatus === "layout_unknown" ? "layout_unknown" : b.layout}", specFlags:[${meta.flags.map(f => `"${f}"`).join(",")}]`;
  }).join("\n");
  const fbLogs = (pat && state.feedback[pat.id]) || [];
  const fbSection = fbLogs.length
    ? `\nSession Feedback on This Pattern (reevaluate lines & ball order to fix these reactions):\n${fbLogs.join("; ")}`
    : "";

  const countRule = state.balls.length === 1
    ? "Since the bowler has 1 ball, return 3 distinct line/angle options for that ball in each condition array."
    : "Rank up to Top 3 balls from the arsenal for each condition.";

  const gripRule = prof.style === "Two-Handed"
    ? 'For "fingerGrip", give a two-handed index and pinky cue plus off-hand support guidance (e.g. "Index slight spread, pinky tucked, steady off-hand support").'
    : 'For "fingerGrip", specifically state index finger and pinky finger position (e.g. "Index spread, pinky tucked" or "Index & pinky spread").';

  const schemaObj = {
    recs: {
      fresh: [["b1", "<feet>", "<target>", "<finger/grip>", "<hand release>", 15, "<tip>"]],
      transition: [],
      burn: [],
      carrydown: [],
      crankers: []
    },
    ...(includeBalls ? { balls: [{ id: "b1", name: "Official Name", cover: "Coverstock", specs: "RG • Diff", colors: ["#hex1", "#hex2", "#hex3"] }] } : {}),
    ...(includePattern ? { pattern: { id: pat.id, name: "Official Pattern Name", specs: "Length: <ft> ft | Volume: <total> mL (<fwd> mL Fwd / <rev> mL Rev) | Ratio: <ratio> | Surface: <Lane Surface Type & Behavior>" } } : {})
  };

  const rules = [
    "No unescaped double quotes inside string values.",
    `Scope & tuple contract: ${countRule} Up to 3 distinct options per condition (including a bailout/control option on transition). Every item MUST be a 7-element array: ["ballId","feetBoard","targetBoard","fingerGrip","handRelease","axisRotationDeg","proTip"]. ${gripRule}`,
    'Axis rotation (index 5) MUST be a number from -30 to 45 (degrees of axis rotation; -30 = opposite/inside tilt, 0 = straight up the back, 45 = strong rotation). NEVER return clock times.',
    "Match & rank by physics hierarchy: Match oil (volume, length, transition) and bowler profile/feedback first; tie-break by RG/diff, weight, and pin/layout.",
    'Honor data-integrity flags: Respect specFlags—flag impossible specs (e.g., diff > 0.060) as unverified, and treat "layout_unknown" as approximate rather than tuned.',
    ...(includePattern
      ? [
          'Format pattern specs: Return "specs" as "Length: <ft> ft | Volume: <total> mL (<fwd> mL Fwd / <rev> mL Rev) | Ratio: <ratio> | Surface: <Lane Surface Type & Behavior>" (no addresses, phone numbers, or venue contact info).'
        ]
      : []),
    ...(includeBalls
      ? [
          'Enrich cover & palette: Fill missing coverstock/specs and return 2 to 3 hexes in "colors" (never 4), starting with the engraved logo/pin color followed by distinct coverstock colors. Include at most one dark neutral (lightness under 25%)—do NOT return 3 black/near-black shades—and do not pad if 2 hexes are accurate.',
          'Standardize names & center format: Auto-spellcheck ball/pattern names; if a center is included (e.g., "stone street AMF woodstock"), format as "Pattern Name - Center Name".'
        ]
      : [])
  ];

  const rulesText = rules.map((r, i) => `${i + 1}. ${r}`).join("\n");

  return `You are an expert USBC Silver/Gold bowling coach. Output ONLY valid minified JSON with NO markdown fences, NO commentary, and NO trailing text.

Bowler: ${prof.hand} ${prof.style}, ${prof.speed} mph, ${prof.rev} RPM${prof.pap ? `, PAP ${prof.pap}` : ""}
Target Oil Pattern: id="${pat.id}", name="${pat.name}", currentSpecs="${pat.specs || "lookup"}"
Arsenal:
${ballLines}${fbSection}

Rules:
${rulesText}

Exact JSON Schema:
${JSON.stringify(schemaObj)}`;
}

function copyPromptOnly() {
  const pat = state.patterns.find(p => p.id === state.activePatternId) || state.patterns[0];
  const prompt = getPromptForCurrentMode(pat);
  copyText(prompt, "Prompt copied to clipboard");
}

function copyAndOpenAI(provider) {
  const pat = state.patterns.find(p => p.id === state.activePatternId) || state.patterns[0];
  const prompt = getPromptForCurrentMode(pat);
  state.activeTab = "sync";
  saveState();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(prompt).catch(() => {});
  }
  const url = provider === "chatgpt" ? "https://chatgpt.com/" : "https://www.google.com/search?udm=50";
  const a = document.createElement("a");
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  document.body.appendChild(a);
  a.click();
  a.remove();
  showToast("Prompt copied! Paste into AI tab, then return here.");
}

function getCachedByokModel() {
  try {
    const raw = JSON.parse(localStorage.getItem(BYOK_MODEL_CACHE_KEY) || "null");
    if (raw?.model && Date.now() - raw.ts < BYOK_MODEL_TTL_MS) return raw.model;
  } catch (_) {}
  return null;
}

function setCachedByokModel(model) {
  try {
    localStorage.setItem(BYOK_MODEL_CACHE_KEY, JSON.stringify({ model, ts: Date.now() }));
  } catch (_) {}
}

async function fetchWithTimeout(url, options, timeoutMs = BYOK_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new DOMException("Auto-Sync timed out", "TimeoutError")),
    timeoutMs
  );
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiJsonOnce(model, key, prompt, inlineImage = null, timeoutMs = BYOK_TIMEOUT_MS) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const parts = [{ text: prompt }];
  if (inlineImage?.data && inlineImage?.mimeType) {
    parts.push({ inline_data: { mime_type: inlineImage.mimeType, data: inlineImage.data } });
  }

  const payload = JSON.stringify({
    contents: [{ parts }],
    generationConfig: { responseMimeType: "application/json", temperature: BYOK_TEMPERATURE }
  });

  const res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: payload
    },
    timeoutMs
  );

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) detail = `${res.status}: ${errJson.error.message}`;
    } catch (_) {}
    const err = new Error(`${model} -> ${detail}`);
    err.status = res.status;
    err.retryable = isTransientHttpError(res.status);
    throw err;
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  if (!rawText) {
    const err = new Error(`${model} -> Empty response`);
    err.retryable = false;
    throw err;
  }

  const cleaned = sliceRootJSON(rawText);
  if (!cleaned) {
    const err = new Error(`${model} -> No JSON object found`);
    err.retryable = false;
    err.rawText = rawText;
    throw err;
  }

  try {
    return { parsed: JSON.parse(cleaned), rawText };
  } catch (parseErr) {
    const err = new Error(`${model} -> Invalid JSON: ${parseErr.message}`);
    err.retryable = false;
    err.rawText = rawText;
    throw err;
  }
}

async function callGeminiJsonWithRetry(prompt, inlineImage = null, { requireKey = false, onAttempt = null } = {}) {
  const key = (localStorage.getItem(BYOK_KEY) || "").trim();
  if (!key) {
    if (requireKey) throw new Error("Missing Gemini API key.");
    return null;
  }

  const model = getCachedByokModel() || BYOK_DEFAULT_MODEL;
  let lastErr = null;

  for (let attempt = 0; attempt < BYOK_MAX_ATTEMPTS; attempt++) {
    if (typeof onAttempt === "function") onAttempt(attempt, model);
    try {
      const out = await callGeminiJsonOnce(model, key, prompt, inlineImage);
      setCachedByokModel(model);
      return out;
    } catch (err) {
      lastErr = err;
      const status = err?.status;

      if (status === 400 || status === 401 || status === 403) {
        throw err;
      }

      const canRetry = err?.retryable || isTransientNetworkError(err);
      if (!canRetry || attempt === BYOK_MAX_ATTEMPTS - 1) {
        throw err;
      }

      await sleepWithJitter(attempt);
    }
  }

  throw lastErr || new Error("BYOK request failed.");
}

async function enrichBallOnSave(ballId, { force = false } = {}) {
  const ball = state.balls.find(b => b.id === ballId);
  if (!ball || !(localStorage.getItem(BYOK_KEY) || "").trim()) return;
  if (!shouldEnrichBall(ball, { force })) return;

  try {
    const prompt = `Bowling ball lookup for "${ball.name}" (${ball.weight}, pin: "${ball.pin}"). Return ONLY JSON: {"name":"Official Name","cover":"Coverstock","specs":"RG • Diff • Sym/Asym","colors":["#hex1","#hex2","#hex3"]}. Enrich cover & palette: Return 2 to 3 hexes in "colors" (never 4), starting with the engraved logo/pin color followed by distinct coverstock colors. Include at most one dark neutral (lightness under 25%)—do NOT return 3 black/near-black shades—and do not pad if 2 hexes are accurate.`;
    const result = await callGeminiJsonWithRetry(prompt);
    const data = result?.parsed;
    const target = state.balls.find(b => b.id === ballId);
    if (!target || !data) return;R

    mergeBallEnrichment(target, data, { force });

    refreshAllMatrices();
    saveState();
    renderArsenal();
    showToast(`Enriched ${target.name}`);
  } catch (err) {
    console.warn("Ball auto-enrich skipped:", err);
  }
}

async function enrichPatternOnSave(patternId, { force = false } = {}) {
  const pat = state.patterns.find(p => p.id === patternId);
  if (!pat || !(localStorage.getItem(BYOK_KEY) || "").trim()) return;
  if (!force && !patternNeedsLookup(pat)) return;

  try {
    const prompt = `Bowling oil pattern lookup for "${pat.name}". Return ONLY JSON: {"name":"Official Pattern Name","specs":"Length: <ft> ft | Volume: <total> mL (<fwd> mL Fwd / <rev> mL Rev) | Ratio: <ratio> | Surface: <Lane Surface Type & Behavior>"}`;
    const result = await callGeminiJsonWithRetry(prompt);
    const data = result?.parsed;
    const target = state.patterns.find(p => p.id === patternId);
    if (!target || !data) return;

    let applied = false;
    if (data.name && (force || !target.name)) {
      target.name = String(data.name).trim();
      applied = true;
    }
    if (data.specs && (force || patternNeedsLookup(target))) {
      target.specs = String(data.specs).trim();
      applied = true;
    }
    if (applied) {
      target.enrichmentSource = "ai";
      target.enrichedAt = Date.now();
    }

    saveState();
    renderArsenal();
    renderStrategy();
    showToast(`Enriched ${target.name}`);
  } catch (err) {
    console.warn("Pattern auto-enrich skipped:", err);
  }
}

function validateAiPayload(rawOrParsed, targetPattern, balls = []) {
  let parsed = rawOrParsed;
  if (typeof rawOrParsed === "string") {
    const cleaned = sliceRootJSON(rawOrParsed);
    if (!cleaned) return { ok: false, reason: "No JSON object found in response." };
    try {
      parsed = JSON.parse(cleaned);
    } catch (err) {
      return { ok: false, reason: `Invalid JSON: ${err.message}` };
    }
  }

  if (!parsed || typeof parsed !== "object") {
    return { ok: false, reason: "Payload root must be a JSON object." };
  }
  if (!targetPattern) {
    return { ok: false, reason: "No active oil pattern selected." };
  }

  if (parsed.balls !== undefined && !Array.isArray(parsed.balls)) {
    return { ok: false, reason: "Malformed balls array." };
  }

  const recs = parsed.recs;
  const hasRecsObj = recs && typeof recs === "object";
  const validConditions = hasRecsObj
    ? CONDITIONS.map(c => c.id).filter(key => Array.isArray(recs[key]) && recs[key].length > 0)
    : [];

  const normalizedRecs = {};
  for (const key of validConditions) {
    normalizedRecs[key] = recs[key].slice(0, 7).map(row => canonicalizeRecRow(row, state.profile));
  }

  const ballUpdates = [];
  if (Array.isArray(parsed.balls)) {
    for (const incoming of parsed.balls) {
      if (!incoming || typeof incoming !== "object") continue;
      const match = balls.find(
        b => b.id === incoming.id ||
          (incoming.name && b.name.toLowerCase() === String(incoming.name).trim().toLowerCase())
      );
      if (match) ballUpdates.push({ target: match, incoming });
    }
  }

  const patternUpdates = [];
  if (Array.isArray(parsed.patterns)) {
    for (const incoming of parsed.patterns) {
      if (!incoming || typeof incoming !== "object") continue;
      const match = state.patterns.find(
        p => p.id === incoming.id ||
          (incoming.name && p.name.toLowerCase() === String(incoming.name).trim().toLowerCase())
      );
      if (match) patternUpdates.push({ target: match, incoming });
    }
  }
  if (parsed.pattern && typeof parsed.pattern === "object") {
    const match = state.patterns.find(p => p.id === parsed.pattern.id) || targetPattern;
    if (match && !patternUpdates.some(u => u.target.id === match.id)) {
      patternUpdates.push({ target: match, incoming: parsed.pattern });
    }
  }

  if (validConditions.length === 0 && ballUpdates.length === 0 && patternUpdates.length === 0) {
    return { ok: false, reason: "No strategy recs, balls, or pattern updates found." };
  }

  return {
    ok: true,
    data: {
      parsed,
      recs: normalizedRecs,
      hasRecs: validConditions.length > 0,
      ballUpdates,
      patternUpdates
    }
  };
}

function commitValidatedAiPayload(
  checkData,
  targetPat,
  {
    clearInput = false,
    forceEnrich = false,
    allowRecs = true,
    landingTab = null,
    allowedBallIds = null,
    allowedPatternIds = null
  } = {}
) {
  const { recs, hasRecs: payloadHasRecs, ballUpdates, patternUpdates = [] } = checkData;
  const hasRecs = allowRecs && payloadHasRecs;
  let unverifiedSpecCount = 0;
  let updatedBallsCount = 0;
  let updatedPatternsCount = 0;

  for (const { target, incoming } of ballUpdates) {
    if (allowedBallIds && allowedBallIds.size && !allowedBallIds.has(target.id)) continue;
    const beforeName = target.name;
    const beforeCover = target.cover;
    const beforeSpecs = target.specs;
    const beforeColors = JSON.stringify(target.colors || []);
    if (mergeBallEnrichment(target, incoming, { force: forceEnrich })) {
      unverifiedSpecCount += 1;
    }
    const afterColors = JSON.stringify(target.colors || []);
    if (
      target.name !== beforeName ||
      target.cover !== beforeCover ||
      target.specs !== beforeSpecs ||
      afterColors !== beforeColors
    ) {
      updatedBallsCount += 1;
    }
  }

  for (const { target, incoming } of patternUpdates) {
    if (allowedPatternIds && allowedPatternIds.size && !allowedPatternIds.has(target.id)) continue;
    let patApplied = false;
    if (incoming.name && (forceEnrich || !target.name)) {
      target.name = String(incoming.name).trim();
      patApplied = true;
    }
    if (incoming.specs && (forceEnrich || patternNeedsLookup(target))) {
      target.specs = String(incoming.specs).trim();
      patApplied = true;
    }
    if (patApplied) {
      target.enrichmentSource = "ai";
      target.enrichedAt = Date.now();
      updatedPatternsCount += 1;
    }
  }

  if (hasRecs) {
    state.recs[targetPat.id] = { ...(state.recs[targetPat.id] || {}), ...recs };
    state.matrices[targetPat.id] = buildPatternMatrix(targetPat.id, state.recs[targetPat.id]);
    state.lastSyncedAt[targetPat.id] = Date.now();
  } else {
    refreshAllMatrices();
  }

  state.activePatternId = targetPat.id;
  state.selectedStrategySlotKey = null;

  if (clearInput) {
    const inputEl = document.getElementById("aiJsonInput");
    if (inputEl) inputEl.value = "";
  }

  saveState();
  switchTab(landingTab || (hasRecs ? "strategy" : "arsenal"));
  if (hasRecs) {
    showToast(
      unverifiedSpecCount
        ? `Synced ${targetPat.name} (${unverifiedSpecCount} unverified spec skipped)`
        : `Synced & cached ${targetPat.name}!`
    );
  } else {
    const parts = [];
    if (updatedBallsCount) parts.push(`${updatedBallsCount} ball${updatedBallsCount === 1 ? "" : "s"}`);
    if (updatedPatternsCount) parts.push(`${updatedPatternsCount} pattern${updatedPatternsCount === 1 ? "" : "s"}`);
    const summary = parts.length ? parts.join(" + ") : "selections";
    showToast(
      unverifiedSpecCount
        ? `Refresh updated ${summary} (${unverifiedSpecCount} unverified spec skipped)`
        : `Refresh updated ${summary}!`
    );
  }
}

function applyAIJson() {
  const inputEl = document.getElementById("aiJsonInput");
  const raw = inputEl ? inputEl.value : "";
  const patIdMatch = (() => {
    const cleaned = sliceRootJSON(raw);
    if (!cleaned) return null;
    try {
      const obj = JSON.parse(cleaned);
      return obj?.pattern?.id || obj?.patterns?.[0]?.id || state.activePatternId;
    } catch (_) {
      return state.activePatternId;
    }
  })();

  const cfg = getSyncModeConfig();
  const targetPat = state.patterns.find(p => p.id === patIdMatch) || state.patterns.find(p => p.id === state.activePatternId);
  const check = validateAiPayload(raw, targetPat, state.balls);
  if (!check.ok) {
    renderByokFallbackAction();
    showToast(`Could not apply JSON: ${check.reason}`);
    return false;
  }

  commitValidatedAiPayload(check.data, targetPat, {
    clearInput: true,
    forceEnrich: cfg.forceEnrich,
    allowRecs: cfg.allowRecs,
    landingTab: cfg.landingTab,
    allowedBallIds: activeSyncMode === "arsenal" ? refreshBallIds : null,
    allowedPatternIds: activeSyncMode === "arsenal" ? refreshPatternIds : null
  });
  return true;
}

function toggleQrGrid() {
  const grid = document.getElementById("qrGridWrap");
  if (!grid) return;
  const isHidden = grid.style.display === "none";
  grid.style.display = isHidden ? "grid" : "none";
  if (isHidden) {
    const ppEl = document.getElementById("paypalQrImg");
    const caEl = document.getElementById("cashappQrImg");
    if (ppEl && !ppEl.src) {
      ppEl.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(SUPPORT_LINKS.paypalQr)}`;
    }
    if (caEl && !caEl.src) {
      caEl.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(SUPPORT_LINKS.cashappUrl)}`;
    }
  }
}

function shareApp() {
  const shareData = {
    title: "StrikeLab Pro",
    text: "Check out StrikeLab Pro — free AI bowling arsenal & oil pattern line assistant!",
    url: window.location.href
  };
  if (navigator.share) navigator.share(shareData).catch(() => {});
  else copyText(window.location.href, "App link copied to share!");
}

function bindModalKeyboardLift() {
  const vv = window.visualViewport;
  if (!vv) return;

  let rafId = 0;
  const update = () => {
    rafId = 0;
    const rawKb = Math.round(window.innerHeight - vv.height - vv.offsetTop);
    const kbHeight = rawKb > 40 ? rawKb : 0;
    document.documentElement.style.setProperty("--kb-offset", `${kbHeight}px`);
    document.documentElement.style.setProperty("--vvh", `${(vv.height * 0.01).toFixed(3)}px`);
  };

  const schedule = () => {
    if (!rafId) rafId = requestAnimationFrame(update);
  };

  vv.addEventListener("resize", schedule);
  vv.addEventListener("scroll", schedule);
  update();
}

function renderAll() {
  applyTheme();
  renderHeader();
  renderProfile();
  renderArsenal();
  renderSync();
  renderStrategy();
}

document.addEventListener("DOMContentLoaded", () => {
  const profStyleEl = document.getElementById("profStyle");
  if (profStyleEl) profStyleEl.addEventListener("change", onStyleChange);
  bindModalKeyboardLift();
  switchTab(state.activeTab || DEFAULT_STATE.activeTab);
});
