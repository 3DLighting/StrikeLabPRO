// StrikeLab Pro v7.3 - app.js (Cleaned & Updated)
const STORAGE_KEY = "strikelab_v7_3_state";
const BYOK_KEY = "strikelab_byok_only";

const DEFAULT_STATE = {
  activeTab: "strategy",
  selectedBallId: "b1",
  activePatternId: "p1",
  activeCondition: "fresh",
  profile: {
    name: "Bowler",
    hand: "RH",
    style: "Tweener",
    speed: 16,
    rev: 320,
    pap: ""
  },
  balls: [
    {
      id: "b1",
      name: "Hammer Black Widow 3.0",
      weight: "15 lb",
      cover: "HK22 Solid Reactive",
      specs: "RG 2.50 • Diff 0.058 • Asym",
      color: "#ea580c",
      colors: ["#ea580c", "#1e293b", "#f97316"],
      colorLocked: false,
      pin: "Pin Up",
      layout: "50 x 4.5 x 35",
      logoImg: "",
      layoutImg: ""
    },
    {
      id: "b2",
      name: "Storm Phaze II",
      weight: "15 lb",
      cover: "TX-16 Solid Reactive",
      specs: "RG 2.48 • Diff 0.051 • Sym",
      color: "#7c3aed",
      colors: ["#7c3aed", "#dc2626", "#2563eb"],
      colorLocked: false,
      pin: "Pin Up",
      layout: "45 x 4.5 x 40",
      logoImg: "",
      layoutImg: ""
    },
    {
      id: "b3",
      name: "Roto Grip Hustle M+M",
      weight: "15 lb",
      cover: "VTC Pearl Reactive",
      specs: "RG 2.53 • Diff 0.030 • Sym",
      color: "#db2777",
      colors: ["#db2777", "#6d28d9", "#0284c7"],
      colorLocked: false,
      pin: "Pin Up",
      layout: "55 x 5 x 40",
      logoImg: "",
      layoutImg: ""
    }
  ],
  patterns: [
    {
      id: "p1",
      name: "Typical House Shot (41 ft)",
      specs: "41 ft • 23 mL • 10:1 Ratio • HPL"
    },
    {
      id: "p2",
      name: "Kegel Stone Street (42 ft)",
      specs: "42 ft • 23.15 mL • 10.5:1 Ratio • HPL"
    }
  ],
  recs: {},
  feedback: {}
};

const PIN_OPTIONS = ["Pin Up", "Pin Down", "Neutral / CG Stack", "Short Pin (<2.5\")", "Unknown / Stock"];

const CONDITIONS = [
  { id: "fresh", label: "Fresh Oil (Game 1)" },
  { id: "transition", label: "Early Transition (Game 2)" },
  { id: "carrydown", label: "Carrydown / Push" },
  { id: "burn", label: "Burned Heads / Cliffed" },
  { id: "torched", label: "Heavy Burn (Late)" }
];

const TROUBLE_ITEMS = [
  {
    id: "flat10",
    label: "Flat 10 / Weak 7",
    rh: "Ball is burning up early in friction and deflecting. Move 2 boards LEFT with feet + 1 board LEFT at arrows (or loft 1-2 ft) to save energy for the pins.",
    lh: "Ball is burning up early in friction and deflecting. Move 2 boards RIGHT with feet + 1 board RIGHT at arrows (or loft 1-2 ft) to save energy for the pins."
  },
  {
    id: "ring10",
    label: "Ringing 10 / 7",
    rh: "Ball is driving slightly too late with steep entry angle. Move 1 board RIGHT with feet (or drop hand set from 6:00 to 5:30) to get into a roll earlier.",
    lh: "Ball is driving slightly too late with steep entry angle. Move 1 board LEFT with feet (or drop hand set from 6:00 to 6:30) to get into a roll earlier."
  },
  {
    id: "high",
    label: "Brooklyn / High Flush",
    rh: "Hooking too early in the midlane. Move 3 boards LEFT with feet + 2 boards LEFT at arrows, or switch down to your cleaner/pearl ball.",
    lh: "Hooking too early in the midlane. Move 3 boards RIGHT with feet + 2 boards RIGHT at arrows, or switch down to your cleaner/pearl ball."
  },
  {
    id: "light",
    label: "Light Pocket / Washout",
    rh: "Skidding past the breakpoint. Move 2 boards RIGHT with feet + 1 board RIGHT at arrows, or slow ball speed by ~0.5 mph.",
    lh: "Skidding past the breakpoint. Move 2 boards LEFT with feet + 1 board LEFT at arrows, or slow ball speed by ~0.5 mph."
  },
  {
    id: "split",
    label: "4-9 / 3-6-10 Split",
    rh: "Coming in behind the headpin or hitting flat. Move 2 boards LEFT with feet only (keep target) to soften entry angle.",
    lh: "Coming in behind the headpin or hitting flat. Move 2 boards RIGHT with feet only (keep target) to soften entry angle."
  }
];

// HELPERS
function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function copyText(text, successMsg = "Copied to clipboard") {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text)
      .then(() => showToast(successMsg))
      .catch(() => fallbackCopy(text, successMsg));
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

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return JSON.parse(JSON.stringify(DEFAULT_STATE));
    const parsed = JSON.parse(raw);
    const merged = {
      ...JSON.parse(JSON.stringify(DEFAULT_STATE)),
      ...parsed,
      profile: { ...DEFAULT_STATE.profile, ...(parsed.profile || {}) },
      balls: Array.isArray(parsed.balls) && parsed.balls.length ? parsed.balls : JSON.parse(JSON.stringify(DEFAULT_STATE.balls)),
      patterns: Array.isArray(parsed.patterns) && parsed.patterns.length ? parsed.patterns : JSON.parse(JSON.stringify(DEFAULT_STATE.patterns)),
      recs: parsed.recs && typeof parsed.recs === "object" ? parsed.recs : {},
      feedback: parsed.feedback && typeof parsed.feedback === "object" ? parsed.feedback : {}
    };
    if (!merged.balls.some(b => b.id === merged.selectedBallId)) {
      merged.selectedBallId = merged.balls[0].id;
    }
    if (!merged.patterns.some(p => p.id === merged.activePatternId)) {
      merged.activePatternId = merged.patterns[0].id;
    }
    if (!CONDITIONS.some(c => c.id === merged.activeCondition)) {
      merged.activeCondition = "fresh";
    }
    return merged;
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
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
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

function hexToRgb(hex) {
  const clean = (hex || "#ea580c").replace("#", "");
  const full = clean.length === 3 ? clean.split("").map(c => c + c).join("") : clean;
  const num = parseInt(full, 16);
  if (isNaN(num)) return { r: 234, g: 88, b: 12 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function applyTheme() {
  if (state.activeTab === "support") {
    document.body.classList.add("support-theme");
    return;
  }
  document.body.classList.remove("support-theme");
  const activeBall = state.balls.find(b => b.id === state.selectedBallId) || state.balls[0];
  const hex = (activeBall && activeBall.color) || "#ea580c";
  const { r, g, b } = hexToRgb(hex);
  const root = document.documentElement;
  root.style.setProperty("--primary", hex);
  root.style.setProperty("--primary-dark", `rgb(${Math.max(0, r - 25)}, ${Math.max(0, g - 25)},${Math.max(0, b - 25)})`);
  root.style.setProperty("--bg", `rgba(${r},${g}, ${b}, 0.08)`); root.style.setProperty("--soft", `rgba(${r}, ${g},${b}, 0.14)`);
  root.style.setProperty("--border", `rgba(${r},${g}, ${b}, 0.32)`); }  function switchTab(tab) { state.activeTab = tab; saveState(); document.querySelectorAll(".screen").forEach(s => s.classList.remove("active")); const target = document.getElementById(`screen-${tab}`);
  if (target) target.classList.add("active");
  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  renderAll();
}

function renderHeader() {
  const sub = document.getElementById("headerSubtitle");
  if (!sub) return;
  const p = state.profile;
  sub.textContent = `${p.hand}${p.style} • ${p.speed} mph • ${p.rev} RPM`;
}

// PROFILE & ISOLATED BYOK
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

function saveProfile() {
  state.profile = {
    name: document.getElementById("profName").value.trim() || "Bowler",
    hand: document.getElementById("profHand").value,
    style: document.getElementById("profStyle").value,
    speed: parseFloat(document.getElementById("profSpeed").value) || 16,
    rev: parseInt(document.getElementById("profRev").value, 10) || 320,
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

// BACKUP / IMPORT / RESET
function exportBackup() {
  const cleanExport = {
    version: "7.3",
    exportedAt: new Date().toISOString(),
    profile: state.profile,
    balls: state.balls,
    patterns: state.patterns,
    recs: state.recs,
    feedback: state.feedback
  };
  const blob = new Blob([JSON.stringify(cleanExport, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `st
