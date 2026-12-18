// StrikeLab Pro v7.3 - app.js (Part 1 of 2)
const STORAGE_KEY = "strikelab_v7_3_state";
const BYOK_KEY = "strikelab_byok_only";

const DEFAULT_STATE = {
  activeTab: "strategy",
  selectedBallId: "b1",
  activePatternId: "p1",
  syncPatternId: "p1",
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

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return JSON.parse(JSON.stringify(DEFAULT_STATE));
    const parsed = JSON.parse(raw);
    return {
      ...JSON.parse(JSON.stringify(DEFAULT_STATE)),
      ...parsed,
      profile: { ...DEFAULT_STATE.profile, ...(parsed.profile || {}) },
      balls: Array.isArray(parsed.balls) && parsed.balls.length ? parsed.balls : JSON.parse(JSON.stringify(DEFAULT_STATE.balls)),
      patterns: Array.isArray(parsed.patterns) && parsed.patterns.length ? parsed.patterns : JSON.parse(JSON.stringify(DEFAULT_STATE.patterns)),
      recs: parsed.recs || {},
      feedback: parsed.feedback || {}
    };
  } catch (e) {
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }
}

let state = loadState();
let modalBallColor = "#ea580c";
let modalBallSwatches = ["#ea580c", "#2563eb", "#059669"];
let modalBallColorLocked = false;
let modalBallPin = "Pin Up";
let modalLogoImg = "";
let modalLayoutImg = "";
let currentPhotoSlot = "logo";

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
  root.style.setProperty("--primary-dark", `rgb(${Math.max(0, r - 25)}, ${Math.max(0, g - 25)}, ${Math.max(0, b - 25)})`);
  root.style.setProperty("--bg", `rgba(${r}, ${g}, ${b}, 0.08)`);
  root.style.setProperty("--soft", `rgba(${r}, ${g}, ${b}, 0.14)`);
  root.style.setProperty("--border", `rgba(${r}, ${g}, ${b}, 0.32)`);
}

function switchTab(tab) {
  state.activeTab = tab;
  saveState();
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  const target = document.getElementById(`screen-${tab}`);
  if (target) target.classList.add("active");
  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  applyTheme();
  renderAll();
}

function renderHeader() {
  const sub = document.getElementById("headerSubtitle");
  if (!sub) return;
  const p = state.profile;
  sub.textContent = `${p.hand} ${p.style} • ${p.speed} mph • ${p.rev} RPM`;
}

// PROFILE & ISOLATED BYOK
function renderProfile() {
  const p = state.profile;
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ""; };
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
  a.download = `strikelab-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("JSON backup exported");
}

function triggerImport() {
  document.getElementById("importFileInput").click();
}

function handleImportFile(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (data.profile) state.profile = { ...state.profile, ...data.profile };
      if (Array.isArray(data.balls) && data.balls.length) state.balls = data.balls;
      if (Array.isArray(data.patterns) && data.patterns.length) state.patterns = data.patterns;
      if (data.recs) state.recs = data.recs;
      if (data.feedback) state.feedback = data.feedback;
      state.selectedBallId = state.balls[0].id;
      state.activePatternId = state.patterns[0].id;
      state.syncPatternId = state.patterns[0].id;
      saveState();
      applyTheme();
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
  applyTheme();
  renderAll();
  showToast("Reset to starter defaults");
}

// ARSENAL & PATTERNS
function renderArsenal() {
  const list = document.getElementById("arsenalList");
  if (!list) return;
  list.innerHTML = state.balls.map(b => {
    const sel = b.id === state.selectedBallId ? "selected" : "";
    const thumb = b.logoImg
      ? `<img src="${b.logoImg}" alt="${b.name}" />`
      : `<div class="ball-dot" style="background:${b.color || "#ea580c"}"></div>`;
    return `
      <div class="ball-card ${sel}" onclick="selectBall('${b.id}')">
        <div class="ball-thumb">${thumb}</div>
        <div class="ball-info">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <h3 class="ball-name">${b.name}</h3>
            <button class="btn btn-sm" onclick="event.stopPropagation();openBallModal('${b.id}')">Edit</button>
          </div>
          <div class="ball-meta">${b.weight} • ${b.cover || "Coverstock auto-fills on AI Sync"}</div>
          <div>
            <span class="badge">${b.pin || "Pin Up"}</span>
            ${b.specs ? `<span class="badge">${b.specs}</span>` : ""}
            ${b.layout ? `<span class="badge">${b.layout}</span>` : ""}
          </div>
        </div>
      </div>`;
  }).join("");

  const patList = document.getElementById("patternList");
  if (!patList) return;
  patList.innerHTML = state.patterns.map(p => {
    const hasRecs = state.recs && state.recs[p.id];
    return `
      <div class="ball-card" style="cursor:default;">
        <div class="ball-info">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <h4 class="ball-name" style="font-size:16px;">${p.name}</h4>
            <button class="btn btn-sm" onclick="openPatternModal('${p.id}')">Edit</button>
          </div>
          <div class="ball-meta" style="margin-bottom:6px;">${p.specs || "Lane telemetry auto-fills on AI Sync"}</div>
          <span class="badge">${hasRecs ? "Strategy Cached Offline" : "Not Synced Yet"}</span>
        </div>
      </div>`;
  }).join("");
}

function selectBall(id) {
  state.selectedBallId = id;
  saveState();
  applyTheme();
  renderArsenal();
}

// BALL MODAL (2-FIELD ENTRY + DUAL PHOTOS + AI SWATCHES)
const PIN_OPTIONS = ["Pin Up", "Pin Down", "Neutral / CG Stack", "Short Pin (<2.5\")", "Unknown / Stock"];
const DEFAULT_SWATCHES = ["#ea580c", "#2563eb", "#7c3aed", "#059669", "#dc2626", "#db2777", "#d97706", "#1e293b"];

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
    modalBallSwatches = Array.isArray(b.colors) && b.colors.length ? b.colors : DEFAULT_SWATCHES;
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
    modalBallSwatches = DEFAULT_SWATCHES;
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
  const combined = Array.from(new Set([...modalBallSwatches, ...DEFAULT_SWATCHES])).slice(0, 8);
  swRow.innerHTML = combined.map(hex => `
    <button type="button" class="swatch-btn ${hex.toLowerCase() === modalBallColor.toLowerCase() ? "active" : ""}"
      style="background:${hex};" onclick="pickBallSwatch('${hex}')"></button>
  `).join("") + `<input type="color" value="${modalBallColor}" onchange="pickBallSwatch(this.value)" style="width:36px;height:36px;border:none;background:none;cursor:pointer;" title="Custom Color" />`;

  const pinRow = document.getElementById("pinPosPills");
  pinRow.innerHTML = PIN_OPTIONS.map(p => `
    <button type="button" class="pill ${p === modalBallPin ? "active" : ""}" onclick="pickBallPin('${p.replace(/"/g, "&quot;")}')">${p}</button>
  `).join("");

  document.getElementById("logoPreview").innerHTML = modalLogoImg ? `<img src="${modalLogoImg}" alt="Ball Logo" />` : "No Logo Photo";
  document.getElementById("layoutPreview").innerHTML = modalLayoutImg ? `<img src="${modalLayoutImg}" alt="Drill Layout" />` : "No Layout Photo";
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

function triggerBallPhoto(slot, isCam) {
  currentPhotoSlot = slot;
  document.getElementById(isCam ? "ballPhotoCamInput" : "ballPhotoFileInput").click();
}

function clearBallPhoto(slot) {
  if (slot === "logo") modalLogoImg = "";
  else modalLayoutImg = "";
  renderBallModalControls();
}

function handleBallPhotoFile(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const maxDim = 420;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
      if (currentPhotoSlot === "logo") modalLogoImg = dataUrl;
      else modalLayoutImg = dataUrl;
      renderBallModalControls();
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
  e.target.value = "";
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
  if (!name) {
    showToast("Enter a ball name");
    return;
  }
  const weight = document.getElementById("ballWeightInput").value;
  const layout = document.getElementById("ballLayoutInput").value.trim();
  if (id) {
    const idx = state.balls.findIndex(b => b.id === id);
    if (idx !== -1) {
      state.balls[idx] = {
        ...state.balls[idx],
        name,
        weight,
        layout,
        color: modalBallColor,
        colorLocked: modalBallColorLocked,
        pin: modalBallPin,
        logoImg: modalLogoImg,
        layoutImg: modalLayoutImg
      };
    }
  } else {
    const newId = "b" + Date.now();
    state.balls.push({
      id: newId,
      name,
      weight,
      cover: "",
      specs: "",
      color: modalBallColor,
      colors: [modalBallColor],
      colorLocked: modalBallColorLocked,
      pin: modalBallPin,
      layout,
      logoImg: modalLogoImg,
      layoutImg: modalLayoutImg
    });
    state.selectedBallId = newId;
  }
  saveState();
  closeBallModal();
  applyTheme();
  renderAll();
  showToast("Ball saved");
}

function deleteCurrentBall() {
  const id = document.getElementById("editBallId").value;
  if (!id || state.balls.length <= 1) return;
  state.balls = state.balls.filter(b => b.id !== id);
  if (state.selectedBallId === id) state.selectedBallId = state.balls[0].id;
  saveState();
  closeBallModal();
  applyTheme();
  renderAll();
  showToast("Ball deleted");
}

// PATTERN MODAL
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
  if (!name) {
    showToast("Enter a center or pattern name");
    return;
  }
  const specs = document.getElementById("patternSpecsInput").value.trim();
  if (id) {
    const idx = state.patterns.findIndex(p => p.id === id);
    if (idx !== -1) state.patterns[idx] = { ...state.patterns[idx], name, specs };
  } else {
    const newId = "p" + Date.now();
    state.patterns.push({ id: newId, name, specs });
    state.activePatternId = newId;
    state.syncPatternId = newId;
  }
  saveState();
  closePatternModal();
  renderAll();
  showToast("Pattern saved");
}

function deleteCurrentPattern() {
  const id = document.getElementById("editPatternId").value;
  if (!id || state.patterns.length <= 1) return;
  state.patterns = state.patterns.filter(p => p.id !== id);
  delete state.recs[id];
  delete state.feedback[id];
  if (state.activePatternId === id) state.activePatternId = state.patterns[0].id;
  if (state.syncPatternId === id) state.syncPatternId = state.patterns[0].id;
  saveState();
  closePatternModal();
  renderAll();
  showToast("Pattern deleted");
}
