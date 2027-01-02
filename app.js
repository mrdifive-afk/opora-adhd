(function () {
  "use strict";

  const G = window.ADHD_GUIDES;
  const LOCAL_STORAGE_KEY = "opora_adhd_state_v1";
  const SYNC_CONFIG_KEY = "opora_adhd_sync_v1";
  const DEFAULT_SYNC_REPO = "mrdifive-afk/opora-adhd-data";
  const PUBLIC_APP_URL = "https://mrdifive-afk.github.io/opora-adhd/";
  const RING_CIRCUMFERENCE = 2 * Math.PI * 96; // 603.1858

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function genId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatMMSS(totalSec) {
    const s = Math.max(0, Math.floor(totalSec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
    }
    return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  }

  function formatShortDate(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  }

  function defaultTheme() {
    try {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    } catch {
      return "light";
    }
  }

  function createDefaultState() {
    return {
      version: 1,
      uiVersion: 2,
      updatedAt: "",
      theme: defaultTheme(),
      soundEnabled: true,
      activeTab: "start",
      attentionCheckIn: {
        enabled: false,
        intervalMin: 25,
      },
      focusTaskId: null,
      focusDraft: {
        title: "",
        microStep: "",
        whereStopped: "",
        innerSpeech: "",
        reward: "",
        estimateMin: "",
      },
      tasks: [],
      timeLogs: [],
      wins: [],
      zabota: {
        date: todayISO(),
        checks: { z: false, a: false, b: false, o: false, ta: false },
      },
      decisionHelper: {
        topic: "",
        optionA: "",
        optionB: "",
        prosA: [],
        consA: [],
        prosB: [],
        consB: [],
      },
      impulseTimer: {
        note: "",
        endAt: null,
      },
    };
  }

  function mergeState(raw) {
    const base = createDefaultState();
    if (!raw || typeof raw !== "object") return base;

    base.theme = raw.theme === "dark" ? "dark" : raw.theme === "light" ? "light" : base.theme;
    base.updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : "";
    base.soundEnabled = typeof raw.soundEnabled === "boolean" ? raw.soundEnabled : true;
    const isOldUi = !raw.uiVersion || Number(raw.uiVersion) < 2;
    base.uiVersion = 2;
    if (isOldUi) {
      base.activeTab = "start";
    } else {
      base.activeTab = ["start", "focus", "stuck", "inbox", "pause", "care"].includes(raw.activeTab)
        ? raw.activeTab
        : "start";
    }

    if (raw.attentionCheckIn && typeof raw.attentionCheckIn === "object") {
      const iv = Number(raw.attentionCheckIn.intervalMin);
      base.attentionCheckIn = {
        enabled: Boolean(raw.attentionCheckIn.enabled),
        intervalMin: [15, 25, 45].includes(iv) ? iv : 25,
      };
    }

    base.focusTaskId = typeof raw.focusTaskId === "string" ? raw.focusTaskId : null;

    if (raw.focusDraft && typeof raw.focusDraft === "object") {
      for (const k of Object.keys(base.focusDraft)) {
        if (typeof raw.focusDraft[k] === "string" || typeof raw.focusDraft[k] === "number") {
          base.focusDraft[k] = String(raw.focusDraft[k]);
        }
      }
    }

    if (Array.isArray(raw.tasks)) {
      base.tasks = raw.tasks.filter((t) => t && typeof t.id === "string" && typeof t.title === "string");
    }
    if (Array.isArray(raw.timeLogs)) {
      base.timeLogs = raw.timeLogs.slice(0, 120);
    }
    if (Array.isArray(raw.wins)) {
      base.wins = raw.wins.slice(0, 200);
    }

    if (raw.zabota && typeof raw.zabota === "object") {
      const today = todayISO();
      if (raw.zabota.date === today && raw.zabota.checks && typeof raw.zabota.checks === "object") {
        base.zabota = {
          date: today,
          checks: {
            z: Boolean(raw.zabota.checks.z),
            a: Boolean(raw.zabota.checks.a),
            b: Boolean(raw.zabota.checks.b),
            o: Boolean(raw.zabota.checks.o),
            ta: Boolean(raw.zabota.checks.ta),
          },
        };
      }
    }

    if (raw.decisionHelper && typeof raw.decisionHelper === "object") {
      const d = raw.decisionHelper;
      base.decisionHelper = {
        topic: String(d.topic || ""),
        optionA: String(d.optionA || ""),
        optionB: String(d.optionB || ""),
        prosA: Array.isArray(d.prosA) ? d.prosA : [],
        consA: Array.isArray(d.consA) ? d.consA : [],
        prosB: Array.isArray(d.prosB) ? d.prosB : [],
        consB: Array.isArray(d.consB) ? d.consB : [],
      };
    }

    if (raw.impulseTimer && typeof raw.impulseTimer === "object") {
      base.impulseTimer = {
        note: String(raw.impulseTimer.note || ""),
        endAt: typeof raw.impulseTimer.endAt === "number" ? raw.impulseTimer.endAt : null,
      };
    }

    return base;
  }

  let state = createDefaultState();
  let useServerApi = location.protocol.startsWith("http") && (location.hostname === "127.0.0.1" || location.hostname === "localhost");
  let saveTimer = null;
  let cloudSyncTimer = null;
  let audioCtx = null;
  let syncConfig = loadSyncConfig();
  let syncInFlight = false;
  let syncDirty = false;
  let lastCloudPullAt = 0;
  let justPaired = false;

  // UTF-8 safe base64 / base64url helpers
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    const clean = String(b64 || "").replace(/\s+/g, "");
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function base64UrlEncode(str) {
    return utf8ToBase64(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function base64UrlDecode(b64url) {
    let s = String(b64url || "").replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    return base64ToUtf8(s);
  }

  function loadSyncConfig() {
    const fallback = { repo: DEFAULT_SYNC_REPO, token: "", lastSha: null, lastSyncAt: null };
    try {
      const raw = localStorage.getItem(SYNC_CONFIG_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return fallback;
      return {
        repo: typeof parsed.repo === "string" && parsed.repo.trim() ? parsed.repo.trim() : DEFAULT_SYNC_REPO,
        token: typeof parsed.token === "string" ? parsed.token.trim() : "",
        lastSha: typeof parsed.lastSha === "string" ? parsed.lastSha : null,
        lastSyncAt: typeof parsed.lastSyncAt === "string" ? parsed.lastSyncAt : null,
      };
    } catch {
      return fallback;
    }
  }

  function saveSyncConfig() {
    try {
      localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(syncConfig));
    } catch {
      // Ignore storage errors
    }
  }

  function isSyncConfigured() {
    return Boolean(syncConfig.token && /^[^/\s]+\/[^/\s]+$/.test(syncConfig.repo));
  }

  function consumePairingHash() {
    if (!location.hash || !location.hash.startsWith("#pair=")) return false;
    const encoded = location.hash.slice("#pair=".length);
    try {
      history.replaceState(null, "", location.pathname + location.search);
    } catch {
      // Ignore if restricted
    }
    try {
      const decoded = JSON.parse(base64UrlDecode(encoded));
      if (decoded && typeof decoded.t === "string" && decoded.t.trim() && typeof decoded.r === "string" && /^[^/\s]+\/[^/\s]+$/.test(decoded.r.trim())) {
        syncConfig = {
          repo: decoded.r.trim(),
          token: decoded.t.trim(),
          lastSha: null,
          lastSyncAt: null,
        };
        saveSyncConfig();
        justPaired = true;
        return true;
      }
    } catch {
      // Invalid pairing payload
    }
    return false;
  }

  function setSyncIndicator(mode, label) {
    const dot = $("syncDot");
    if (dot) {
      dot.classList.remove("is-synced", "is-syncing", "is-error");
      if (mode === "synced") dot.classList.add("is-synced");
      else if (mode === "syncing") dot.classList.add("is-syncing");
      else if (mode === "error") dot.classList.add("is-error");
    }
    setSaveStatus(label);
  }

  function parseIsoMs(iso) {
    const ms = Date.parse(iso || "");
    return Number.isFinite(ms) ? ms : 0;
  }

  function mergeTwoStates(localRaw, remoteRaw) {
    const a = mergeState(localRaw);
    const b = mergeState(remoteRaw);
    const aNewer = parseIsoMs(a.updatedAt) >= parseIsoMs(b.updatedAt);
    const primary = aNewer ? a : b;
    const secondary = aNewer ? b : a;
    const merged = mergeState(primary);

    // Merge tasks by id without losing tasks or steps
    const taskMap = new Map();
    const putTask = (t, isPrimary) => {
      const existing = taskMap.get(t.id);
      if (!existing) {
        taskMap.set(t.id, JSON.parse(JSON.stringify(t)));
        return;
      }
      // Prefer done status if either side completed it
      if (!isPrimary) {
        const stepMap = new Map();
        (existing.steps || []).forEach((s) => stepMap.set(s.id, s));
        (t.steps || []).forEach((s) => {
          const prev = stepMap.get(s.id);
          if (!prev) stepMap.set(s.id, s);
          else if (s.done && !prev.done) prev.done = true;
        });
        existing.steps = Array.from(stepMap.values());
        if (t.status === "done" && existing.status !== "done") {
          existing.status = "done";
          existing.completedAt = existing.completedAt || t.completedAt;
        }
      }
    };
    primary.tasks.forEach((t) => putTask(t, true));
    secondary.tasks.forEach((t) => putTask(t, false));
    merged.tasks = Array.from(taskMap.values()).sort(
      (x, y) => parseIsoMs(y.createdAt) - parseIsoMs(x.createdAt)
    );

    // Merge wins by id
    const winMap = new Map();
    primary.wins.forEach((w) => w && w.id && winMap.set(w.id, w));
    secondary.wins.forEach((w) => w && w.id && !winMap.has(w.id) && winMap.set(w.id, w));
    merged.wins = Array.from(winMap.values())
      .sort((x, y) => parseIsoMs(y.createdAt) - parseIsoMs(x.createdAt))
      .slice(0, 200);

    // Merge timeLogs by id
    const logMap = new Map();
    primary.timeLogs.forEach((l) => l && l.id && logMap.set(l.id, l));
    secondary.timeLogs.forEach((l) => l && l.id && !logMap.has(l.id) && logMap.set(l.id, l));
    merged.timeLogs = Array.from(logMap.values())
      .sort((x, y) => parseIsoMs(y.createdAt) - parseIsoMs(x.createdAt))
      .slice(0, 120);

    // Merge zabota checks for today with logical OR
    const today = todayISO();
    if (a.zabota.date === today || b.zabota.date === today) {
      merged.zabota = {
        date: today,
        checks: {
          z: Boolean((a.zabota.date === today && a.zabota.checks.z) || (b.zabota.date === today && b.zabota.checks.z)),
          a: Boolean((a.zabota.date === today && a.zabota.checks.a) || (b.zabota.date === today && b.zabota.checks.a)),
          b: Boolean((a.zabota.date === today && a.zabota.checks.b) || (b.zabota.date === today && b.zabota.checks.b)),
          o: Boolean((a.zabota.date === today && a.zabota.checks.o) || (b.zabota.date === today && b.zabota.checks.o)),
          ta: Boolean((a.zabota.date === today && a.zabota.checks.ta) || (b.zabota.date === today && b.zabota.checks.ta)),
        },
      };
    }

    merged.updatedAt = new Date().toISOString();
    return merged;
  }

  function applyFullStateToUI() {
    applyTheme();
    applySoundUI();
    configureAttentionCheckIn();
    syncFocusInputsFromState();
    updateInboxBadge();
    renderTimer();
    renderInboxTab();
    renderCareTab();
    renderStartTab();
    updateImpulseUI();
    if (["start", "focus", "stuck", "inbox", "pause", "care"].includes(state.activeTab)) {
      const visualTab = state.activeTab === "care" ? "pause" : state.activeTab;
      document.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.setAttribute("aria-selected", String(btn.dataset.tab === visualTab));
      });
      document.querySelectorAll(".tab-panel").forEach((panel) => {
        panel.hidden = panel.id !== `tab-${visualTab}`;
      });
      if (state.activeTab === "care") {
        setPauseSubTab("care");
      } else if (state.activeTab === "pause") {
        setPauseSubTab("calm");
      }
    }
  }

  function githubHeaders() {
    return {
      Authorization: `Bearer ${syncConfig.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };
  }

  async function cloudPull(silent) {
    if (!isSyncConfigured() || syncInFlight) return false;
    syncInFlight = true;
    setSyncIndicator("syncing", "Синхр…");
    try {
      const url = `https://api.github.com/repos/${syncConfig.repo}/contents/state.json?_t=${Date.now()}`;
      const resp = await fetch(url, {
        method: "GET",
        headers: githubHeaders(),
        cache: "no-store",
      });
      lastCloudPullAt = Date.now();

      if (resp.status === 404) {
        // Either file missing or repo/token wrong — try checking repo? First push will clarify.
        syncConfig.lastSha = null;
        syncInFlight = false;
        return await cloudPush(false, silent);
      }

      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }

      const data = await resp.json();
      syncConfig.lastSha = data.sha || null;
      const remoteText = base64ToUtf8(data.content || "");
      const remoteObj = remoteText.trim() ? JSON.parse(remoteText) : {};
      const hasRemoteData = remoteObj && typeof remoteObj === "object" && Object.keys(remoteObj).length > 0;

      if (!hasRemoteData) {
        syncInFlight = false;
        if (state.tasks.length || state.wins.length || state.focusDraft.title) {
          return await cloudPush(true, silent);
        }
        syncConfig.lastSyncAt = new Date().toISOString();
        saveSyncConfig();
        setSyncIndicator("synced", "Синхр. ✓");
        updateSyncDialogText();
        return true;
      }

      const localMs = parseIsoMs(state.updatedAt);
      const remoteMs = parseIsoMs(remoteObj.updatedAt);

      if (justPaired) {
        justPaired = false;
        const localHasStuff = state.tasks.length > 0 || state.wins.length > 0;
        state = localHasStuff ? mergeTwoStates(state, remoteObj) : mergeState(remoteObj);
        saveToLocalStorage();
        if (useServerApi) flushSaveToServer(false);
        applyFullStateToUI();
        syncInFlight = false;
        if (localHasStuff) {
          await cloudPush(true, true);
        } else {
          syncConfig.lastSyncAt = new Date().toISOString();
          saveSyncConfig();
          setSyncIndicator("synced", "Синхр. ✓");
          updateSyncDialogText();
        }
        if (!silent) showToast("Телефон подключён и синхронизирован!");
        return true;
      }

      if (syncDirty) {
        state = mergeTwoStates(state, remoteObj);
        saveToLocalStorage();
        if (useServerApi) flushSaveToServer(false);
        applyFullStateToUI();
        syncInFlight = false;
        return await cloudPush(true, silent);
      }

      if (remoteMs > localMs || (!localMs && remoteMs)) {
        state = mergeState(remoteObj);
        saveToLocalStorage();
        if (useServerApi) flushSaveToServer(false);
        applyFullStateToUI();
      } else if (localMs > remoteMs) {
        syncInFlight = false;
        return await cloudPush(true, silent);
      }

      syncConfig.lastSyncAt = new Date().toISOString();
      saveSyncConfig();
      setSyncIndicator("synced", "Синхр. ✓");
      updateSyncDialogText();
      if (!silent) showToast("Данные актуальны (синхронизировано).");
      return true;
    } catch (err) {
      setSyncIndicator("error", "Ошибка синхр.");
      updateSyncDialogText(`Не удалось связаться с GitHub (${err.message || "ошибка сети/ключа"}). Проверьте токен и доступ к ${syncConfig.repo}.`);
      if (!silent) showToast("Ошибка синхронизации — проверьте ключ доступа и интернет.");
      return false;
    } finally {
      syncInFlight = false;
    }
  }

  async function cloudPush(retryOnConflict, silent) {
    if (!isSyncConfigured() || syncInFlight) return false;
    syncInFlight = true;
    setSyncIndicator("syncing", "Синхр…");
    try {
      if (!state.updatedAt) state.updatedAt = new Date().toISOString();
      const body = {
        message: "sync state",
        content: utf8ToBase64(JSON.stringify(state, null, 2)),
      };
      if (syncConfig.lastSha) body.sha = syncConfig.lastSha;

      const url = `https://api.github.com/repos/${syncConfig.repo}/contents/state.json`;
      const resp = await fetch(url, {
        method: "PUT",
        headers: { ...githubHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (resp.status === 409 && retryOnConflict) {
        syncInFlight = false;
        syncDirty = true;
        return await cloudPull(silent);
      }

      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }

      const data = await resp.json();
      syncConfig.lastSha = data.content?.sha || syncConfig.lastSha;
      syncConfig.lastSyncAt = new Date().toISOString();
      syncDirty = false;
      saveSyncConfig();
      setSyncIndicator("synced", "Синхр. ✓");
      updateSyncDialogText();
      if (!silent) showToast("Сохранено в облако.");
      return true;
    } catch (err) {
      setSyncIndicator("error", "Ошибка синхр.");
      updateSyncDialogText(`Ошибка отправки в GitHub (${err.message || "сеть"}).`);
      if (!silent) showToast("Не удалось отправить изменения в облако.");
      return false;
    } finally {
      syncInFlight = false;
    }
  }

  function buildPairUrl() {
    const payload = JSON.stringify({ r: syncConfig.repo, t: syncConfig.token });
    return `${PUBLIC_APP_URL}#pair=${base64UrlEncode(payload)}`;
  }

  function updateSyncDialogText(errorMsg) {
    const statusEl = $("syncDialogStatus");
    if (!statusEl) return;
    if (errorMsg) {
      statusEl.textContent = errorMsg;
      return;
    }
    if (!isSyncConfigured()) {
      statusEl.textContent = "Синхронизация не подключена — данные хранятся только на этом устройстве.";
      return;
    }
    const when = syncConfig.lastSyncAt ? formatShortDate(syncConfig.lastSyncAt) : "ещё не выполнялась";
    statusEl.textContent = `Подключено к ${syncConfig.repo}. Последняя синхронизация: ${when}.`;
  }

  function renderSyncDialog() {
    const connected = isSyncConfigured();
    $("syncSetupSection").hidden = connected;
    $("syncConnectedSection").hidden = !connected;
    $("syncRepoInput").value = syncConfig.repo || DEFAULT_SYNC_REPO;
    updateSyncDialogText();

    if (connected && window.OporaQR) {
      const qrContainer = $("syncQrContainer");
      try {
        const pairUrl = buildPairUrl();
        qrContainer.innerHTML = window.OporaQR.toSvg(pairUrl, 220);
      } catch (err) {
        qrContainer.textContent = "Не удалось построить QR-код — используйте кнопку «Скопировать ссылку».";
      }
    }
  }

  function openSyncDialog() {
    renderSyncDialog();
    const dlg = $("syncDialog");
    if (dlg && typeof dlg.showModal === "function") dlg.showModal();
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    const okHost = location.protocol === "https:" || location.hostname === "127.0.0.1" || location.hostname === "localhost";
    if (!okHost) return;
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  // Ephemeral UI states
  let inboxFilter = "active";
  let pauseSubTab = "calm";
  let selectedResources = new Set();
  let selectedBarriers = new Set();
  let magicAnswers = {};
  let compassionIdx = 0;

  // Focus timer state
  const timer = {
    mode: "countdown", // "countdown" | "stopwatch"
    presetMin: 10,
    running: false,
    endAt: null,
    remainingMs: 10 * 60 * 1000,
    startedAt: null,
    elapsedMs: 0,
    intervalId: null,
  };

  // Attention check-in interval
  let attentionIntervalId = null;

  // Breath trainer state
  const breath = {
    presetId: "stop426",
    running: false,
    phaseIdx: 0,
    phaseStart: 0,
    cycles: 0,
    intervalId: null,
  };

  // Impulse timer tick
  let impulseIntervalId = null;
  // Relaxation 20s mini timer
  let relaxIntervalId = null;
  let relaxSecLeft = 0;

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const region = $("toastRegion");
    if (!region) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    region.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3200);
  }

  function playGentleChime() {
    if (!state.soundEnabled) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const now = audioCtx.currentTime;
      [523.25, 659.25].forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.22);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.22);
        gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.22 + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.22 + 0.9);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.22);
        osc.stop(now + idx * 0.22 + 1.0);
      });
    } catch {
      // Ignore audio errors when autoplay is blocked
    }
  }

  function setSaveStatus(text) {
    const badge = $("saveStatus");
    if (badge) badge.textContent = text;
  }

  function saveToLocalStorage() {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota issues
    }
  }

  async function flushSaveToServer(keepalive) {
    if (!useServerApi) {
      setSaveStatus("В браузере");
      return;
    }
    try {
      const resp = await fetch("/api/state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state),
        keepalive: Boolean(keepalive),
      });
      if (resp.ok) {
        setSaveStatus("Сохранено");
      } else {
        setSaveStatus("В браузере");
      }
    } catch {
      setSaveStatus("В браузере");
    }
  }

  function scheduleSave() {
    state.updatedAt = new Date().toISOString();
    saveToLocalStorage();
    if (isSyncConfigured()) {
      syncDirty = true;
      setSyncIndicator("syncing", "Синхр…");
      if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
      cloudSyncTimer = setTimeout(() => {
        cloudSyncTimer = null;
        cloudPush(true, true);
      }, 2500);
    }
    if (!useServerApi) {
      if (!isSyncConfigured()) setSaveStatus("В браузере");
      return;
    }
    if (!isSyncConfigured()) setSaveStatus("Сохранение…");
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flushSaveToServer(false);
    }, 350);
  }

  async function loadInitialState() {
    let loaded = null;
    if (useServerApi) {
      try {
        const resp = await fetch("/api/state", { cache: "no-store" });
        if (resp.ok) {
          const data = await resp.json();
          if (data && typeof data === "object" && Object.keys(data).length > 0) {
            loaded = data;
          }
          setSaveStatus("Сохранено");
        }
      } catch {
        useServerApi = false;
        setSaveStatus("В браузере");
      }
    }

    if (!loaded) {
      try {
        const ls = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (ls) loaded = JSON.parse(ls);
      } catch {
        // Ignore parse error
      }
    }

    state = mergeState(loaded);
  }

  function startHeartbeat() {
    if (!useServerApi) return;
    const ping = () => {
      fetch("/api/heartbeat", { method: "POST", cache: "no-store" }).catch(() => {});
    };
    ping();
    setInterval(ping, 10000);
  }

  // Theme & sound
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const isDark = state.theme === "dark";
    $("iconMoon").hidden = isDark;
    $("iconSun").hidden = !isDark;
    const label = $("themeBtnLabel");
    if (label) label.textContent = isDark ? "Светлая тема" : "Тёмная тема";
  }

  function applySoundUI() {
    $("iconSoundOn").hidden = !state.soundEnabled;
    $("iconSoundOff").hidden = state.soundEnabled;
    $("btnSoundToggle").setAttribute("aria-pressed", String(state.soundEnabled));
  }

  function setPauseSubTab(sub) {
    pauseSubTab = sub === "care" ? "care" : "calm";
    const calmBtn = $("subtabCalmBtn");
    const careBtn = $("subtabCareBtn");
    const calmPanel = $("pauseSubCalm");
    const carePanel = $("pauseSubCare");
    if (calmBtn) calmBtn.setAttribute("aria-selected", String(pauseSubTab === "calm"));
    if (careBtn) careBtn.setAttribute("aria-selected", String(pauseSubTab === "care"));
    if (calmPanel) calmPanel.hidden = pauseSubTab !== "calm";
    if (carePanel) carePanel.hidden = pauseSubTab !== "care";
    if (pauseSubTab === "care") renderCareTab();
  }

  function renderStartTab() {
    const resumeCard = $("startResumeCard");
    const resumeTitle = $("startResumeTitle");
    if (resumeCard && resumeTitle) {
      const activeTitle = state.focusDraft.title.trim();
      const shouldShow = Boolean(activeTitle) || timer.running;
      resumeCard.hidden = !shouldShow;
      if (shouldShow) {
        resumeTitle.textContent = activeTitle || state.focusDraft.microStep.trim() || "Фокус-сессия";
      }
    }

    ensureZabotaDate();
    const checks = state.zabota.checks || {};
    const doneZabota = ["z", "a", "b", "o", "ta"].filter((k) => Boolean(checks[k])).length;
    const today = todayISO();
    const todayWins = state.wins.filter((w) => String(w.createdAt).startsWith(today)).length;
    const summary = $("startResourceSummary");
    if (summary) {
      summary.textContent = `Забота о себе: ${doneZabota} из 5 сегодня · Побед сегодня: ${todayWins}`;
    }
  }

  // Tabs
  function switchTab(tab) {
    if (!["start", "focus", "stuck", "inbox", "pause", "care"].includes(tab)) return;
    state.activeTab = tab;
    const visualTab = tab === "care" ? "pause" : tab;
    const tabs = document.querySelectorAll(".tab-btn");
    tabs.forEach((btn) => {
      const active = btn.dataset.tab === visualTab;
      btn.setAttribute("aria-selected", String(active));
    });
    const panels = document.querySelectorAll(".tab-panel");
    panels.forEach((panel) => {
      panel.hidden = panel.id !== `tab-${visualTab}`;
    });
    if (tab === "care") setPauseSubTab("care");
    else if (tab === "pause") setPauseSubTab("calm");
    updateMiniTimerBar();
    if (tab === "start") renderStartTab();
    if (tab === "care") renderCareTab();
    if (tab === "inbox") renderInboxTab();
    if (tab === "stuck") renderStuckTools();
    scheduleSave();
  }

  // Wins / Evidence
  function addWin(kind, text) {
    const clean = String(text || "").trim();
    if (!clean) return;
    state.wins.unshift({
      id: genId("win"),
      kind,
      text: clean,
      createdAt: new Date().toISOString(),
    });
    if (state.wins.length > 200) state.wins.length = 200;
    scheduleSave();
    if (state.activeTab === "care") renderCareTab();
    if (state.activeTab === "start") renderStartTab();
  }

  // Sync Focus draft <-> task
  function getActiveTask() {
    if (!state.focusTaskId) return null;
    return state.tasks.find((t) => t.id === state.focusTaskId) || null;
  }

  function updateFocusMoreBadge() {
    const badge = $("focusMoreBadge");
    if (!badge) return;
    const count = ["whereStopped", "reward", "innerSpeech"].filter(
      (k) => String(state.focusDraft[k] || "").trim().length > 0
    ).length;
    badge.hidden = count === 0;
    badge.textContent = count > 0 ? `· ${count}` : "";
  }

  function syncFocusInputsFromState() {
    $("focusTaskTitle").value = state.focusDraft.title || "";
    $("focusMicroStep").value = state.focusDraft.microStep || "";
    $("focusWhereStopped").value = state.focusDraft.whereStopped || "";
    $("focusReward").value = state.focusDraft.reward || "";
    $("focusInnerSpeech").value = state.focusDraft.innerSpeech || "";
    $("focusEstimateMin").value = state.focusDraft.estimateMin || "";
    updateFocusMoreBadge();
  }

  function pullFocusDraftToActiveTask() {
    const task = getActiveTask();
    if (!task) return;
    if (state.focusDraft.title.trim()) task.title = state.focusDraft.title.trim();
    task.microStep = state.focusDraft.microStep;
    task.whereStopped = state.focusDraft.whereStopped;
    task.reward = state.focusDraft.reward;
  }

  function loadTaskIntoFocus(taskId, options) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    state.focusTaskId = task.id;
    state.focusDraft.title = task.title;
    state.focusDraft.microStep = task.microStep || "";
    state.focusDraft.whereStopped = task.whereStopped || "";
    state.focusDraft.reward = task.reward || "";
    if (!state.focusDraft.innerSpeech) {
      state.focusDraft.innerSpeech = task.microStep
        ? `Сейчас я делаю только: ${task.microStep}`
        : "";
    }
    syncFocusInputsFromState();
    scheduleSave();
    if (options && options.switchToFocus) switchTab("focus");
    if (options && options.presetMin) setTimerPreset(options.presetMin);
  }

  function upsertInboxTask(title, cue, status) {
    const clean = String(title || "").trim();
    if (!clean) return null;
    const task = {
      id: genId("task"),
      title: clean,
      status: status || "active",
      microStep: "",
      whereStopped: "",
      contextCue: String(cue || "").trim(),
      reward: "",
      steps: [],
      createdAt: new Date().toISOString(),
      completedAt: null,
    };
    state.tasks.unshift(task);
    updateInboxBadge();
    scheduleSave();
    return task;
  }

  function updateInboxBadge() {
    const count = state.tasks.filter((t) => t.status === "active").length;
    const badge = $("inboxCountBadge");
    if (!badge) return;
    badge.textContent = String(count);
    badge.hidden = count === 0;
  }

  // Timer logic
  function getCurrentElapsedSec() {
    if (timer.mode === "stopwatch") {
      const runningAdd = timer.running && timer.startedAt ? Date.now() - timer.startedAt : 0;
      return (timer.elapsedMs + runningAdd) / 1000;
    }
    const totalMs = timer.presetMin * 60 * 1000;
    const leftMs = timer.running && timer.endAt ? Math.max(0, timer.endAt - Date.now()) : timer.remainingMs;
    return Math.max(0, (totalMs - leftMs) / 1000);
  }

  function renderTimer() {
    const display = $("timerDisplay");
    const label = $("timerModeLabel");
    const ring = $("timerProgressCircle");
    const toggleBtn = $("btnTimerToggle");

    ring.style.strokeDasharray = String(RING_CIRCUMFERENCE);

    let timeText = "00:00";
    if (timer.mode === "stopwatch") {
      const sec = getCurrentElapsedSec();
      timeText = formatMMSS(sec);
      display.textContent = timeText;
      label.textContent = timer.running ? "Идёт секундомер" : sec > 0 ? "На паузе" : "Секундомер готов";
      const progress = (sec % 60) / 60;
      ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - progress));
    } else {
      const totalMs = timer.presetMin * 60 * 1000;
      const leftMs = timer.running && timer.endAt ? Math.max(0, timer.endAt - Date.now()) : timer.remainingMs;
      timeText = formatMMSS(Math.ceil(leftMs / 1000));
      display.textContent = timeText;
      label.textContent = timer.running
        ? "Идёт фокус"
        : leftMs < totalMs && leftMs > 0
          ? "На паузе"
          : `Блок ${timer.presetMin} мин`;
      const ratio = totalMs > 0 ? leftMs / totalMs : 0;
      ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - ratio));
    }

    toggleBtn.textContent = timer.running ? "Пауза" : "Старт";
    $("btnMiniTimerToggle").textContent = timer.running ? "Пауза" : "Продолжить";
    $("miniTimerTime").textContent = timeText;
    $("miniTimerTask").textContent = state.focusDraft.title.trim() || state.focusDraft.microStep.trim() || "Фокус";

    if (timer.running) {
      document.title = `${timeText} · Опора`;
    } else {
      document.title = "Опора · Помощник при СДВГ";
    }

    updateMiniTimerBar();
  }

  function updateMiniTimerBar() {
    const bar = $("miniTimerBar");
    const shouldShow = timer.running && state.activeTab !== "focus";
    bar.hidden = !shouldShow;
  }

  function stopTimerInterval() {
    if (timer.intervalId) {
      clearInterval(timer.intervalId);
      timer.intervalId = null;
    }
  }

  function setTimerPreset(min) {
    stopTimerInterval();
    timer.running = false;
    timer.mode = "countdown";
    timer.presetMin = min;
    timer.remainingMs = min * 60 * 1000;
    timer.endAt = null;
    document.querySelectorAll("#timerPresets .chip").forEach((c) => {
      c.classList.toggle("is-active", Number(c.dataset.min) === min && !c.dataset.mode);
    });
    renderTimer();
  }

  function setTimerStopwatch() {
    stopTimerInterval();
    timer.running = false;
    timer.mode = "stopwatch";
    timer.elapsedMs = 0;
    timer.startedAt = null;
    document.querySelectorAll("#timerPresets .chip").forEach((c) => {
      c.classList.toggle("is-active", c.dataset.mode === "stopwatch");
    });
    renderTimer();
  }

  function toggleTimer() {
    if (timer.running) {
      if (timer.mode === "stopwatch") {
        timer.elapsedMs += Date.now() - timer.startedAt;
        timer.startedAt = null;
      } else {
        timer.remainingMs = Math.max(0, timer.endAt - Date.now());
        timer.endAt = null;
      }
      timer.running = false;
      stopTimerInterval();
      renderTimer();
      return;
    }

    if (timer.mode === "stopwatch") {
      timer.startedAt = Date.now();
    } else {
      if (timer.remainingMs <= 500) {
        timer.remainingMs = timer.presetMin * 60 * 1000;
      }
      timer.endAt = Date.now() + timer.remainingMs;
    }
    timer.running = true;
    timer.intervalId = setInterval(() => {
      if (timer.mode === "countdown" && timer.endAt && Date.now() >= timer.endAt) {
        timer.remainingMs = 0;
        timer.endAt = null;
        timer.running = false;
        stopTimerInterval();
        handleTimerFinished(timer.presetMin);
      }
      renderTimer();
    }, 250);
    renderTimer();
  }

  function resetTimer() {
    stopTimerInterval();
    timer.running = false;
    timer.endAt = null;
    timer.startedAt = null;
    if (timer.mode === "stopwatch") {
      timer.elapsedMs = 0;
    } else {
      timer.remainingMs = timer.presetMin * 60 * 1000;
    }
    $("timeCompareBox").hidden = true;
    renderTimer();
  }

  function handleTimerFinished(actualMinutesExact) {
    playGentleChime();
    const title = state.focusDraft.title.trim() || state.focusDraft.microStep.trim() || "Фокус-блок";
    const actualMin = Math.max(1, Math.round(actualMinutesExact * 10) / 10);
    addWin("focus", `Фокус-сессия ${actualMin} мин: ${title}`);

    const estRaw = Number(state.focusDraft.estimateMin);
    const compareBox = $("timeCompareBox");
    if (Number.isFinite(estRaw) && estRaw > 0) {
      state.timeLogs.unshift({
        id: genId("tlog"),
        title,
        estimateMin: estRaw,
        actualMin,
        createdAt: new Date().toISOString(),
      });
      if (state.timeLogs.length > 60) state.timeLogs.length = 60;
      scheduleSave();
      const diff = Math.round((actualMin - estRaw) * 10) / 10;
      const note =
        Math.abs(diff) <= 2
          ? "Точный прогноз!"
          : diff < 0
            ? `Заняло на ${Math.abs(diff)} мин меньше, чем казалось.`
            : `Заняло на ${diff} мин больше прогноза — полезные данные для калибровки.`;
      compareBox.innerHTML = `<strong>Прогноз vs реальность:</strong> ждали ${escapeHtml(estRaw)} мин, по факту ${escapeHtml(actualMin)} мин. ${escapeHtml(note)}`;
      compareBox.hidden = false;
    } else {
      compareBox.innerHTML = `<strong>Готово!</strong> Вы уделили ${escapeHtml(actualMin)} мин делу «${escapeHtml(title)}». Можно сделать глоток воды или мягкий переход.`;
      compareBox.hidden = false;
    }

    showToast(`Блок завершён (${actualMin} мин). Вы молодец!`);
  }

  function finishTimerManually() {
    const elapsedSec = getCurrentElapsedSec();
    if (elapsedSec < 10) {
      showToast("Прошло меньше 10 секунд — просто продолжайте или сбросьте.");
      return;
    }
    stopTimerInterval();
    timer.running = false;
    timer.endAt = null;
    timer.startedAt = null;
    if (timer.mode === "stopwatch") {
      timer.elapsedMs = 0;
    } else {
      timer.remainingMs = timer.presetMin * 60 * 1000;
    }
    handleTimerFinished(elapsedSec / 60);
    renderTimer();
  }

  // Attention check-in
  function configureAttentionCheckIn() {
    if (attentionIntervalId) {
      clearInterval(attentionIntervalId);
      attentionIntervalId = null;
    }
    const { enabled, intervalMin } = state.attentionCheckIn;
    $("btnAttentionToggle").setAttribute("aria-pressed", String(enabled));
    $("attentionIntervalSelect").value = String(intervalMin);
    $("attentionBtnLabel").textContent = enabled ? `Вкл · ${intervalMin}м` : "Выкл";
    const settingsDot = $("settingsActiveDot");
    if (settingsDot) settingsDot.hidden = !enabled;

    if (enabled) {
      attentionIntervalId = setInterval(() => {
        $("attentionBanner").hidden = false;
        playGentleChime();
      }, intervalMin * 60 * 1000);
    }
  }

  // Render Stuck Wizard
  function renderStuckStatic() {
    // Resource chips
    const resWrap = $("resourceChips");
    resWrap.innerHTML = G.RESOURCE_CHECKS.map(
      (r) =>
        `<button type="button" class="chip is-warn" data-resource="${escapeHtml(r.id)}" title="${escapeHtml(r.hint)}">${escapeHtml(r.label)}</button>`
    ).join("");

    // Magic questions
    const mqWrap = $("magicQuestions");
    mqWrap.innerHTML = G.MAGIC_QUESTIONS.map(
      (q) => `
      <div class="magic-card">
        <strong>${escapeHtml(q.question)}</strong>
        <p>${escapeHtml(q.prompt)}</p>
        <div class="magic-actions">
          <button type="button" class="btn btn-sm btn-ghost" data-magic-keep="${escapeHtml(q.id)}">${escapeHtml(q.keepLabel)}</button>
          <button type="button" class="btn btn-sm btn-amber" data-magic-alt="${escapeHtml(q.id)}" data-alt-action="${escapeHtml(q.altAction)}">${escapeHtml(q.altLabel)}</button>
        </div>
      </div>`
    ).join("");

    // Barriers (collapsible accordions on mobile, open on desktop)
    const isDesktop = window.matchMedia ? window.matchMedia("(min-width: 641px)").matches : true;
    const bgWrap = $("barrierGroups");
    bgWrap.innerHTML = G.BARRIERS.map(
      (group) => `
      <details class="barrier-group" data-group-id="${escapeHtml(group.id)}" ${isDesktop ? "open" : ""}>
        <summary class="barrier-group-summary">
          <span class="barrier-group-summary-main">
            <span>${escapeHtml(group.title)}</span>
            <span class="pill-mini barrier-group-count" hidden></span>
          </span>
          <span class="barrier-group-chevron" aria-hidden="true">▸</span>
        </summary>
        <div class="barrier-group-body">
          <p class="muted">${escapeHtml(group.subtitle)}</p>
          <div class="chip-grid">
            ${group.items
              .map(
                (item) =>
                  `<button type="button" class="chip" data-barrier="${escapeHtml(item.id)}">${escapeHtml(item.label)}</button>`
              )
              .join("")}
          </div>
        </div>
      </details>`
    ).join("");
    updateBarrierGroupCounts();

    $("autisticNoteSummary").textContent = G.AUTISTIC_NOTE.title;
    $("autisticNoteText").textContent = G.AUTISTIC_NOTE.text;

    renderIfNotWorked("ifNotWorkedStuck");
    renderIfNotWorked("ifNotWorkedCare");
    renderStuckTools();
  }

  function renderIfNotWorked(containerId) {
    const el = $(containerId);
    if (!el) return;
    el.innerHTML = G.IF_NOT_WORKED_STEPS.map(
      (s) => `
      <div class="check-step-card">
        <strong>${escapeHtml(s.num)}. ${escapeHtml(s.title)}</strong>
        <span class="muted">${escapeHtml(s.text)}</span>
      </div>`
    ).join("");
  }

  function updateBarrierGroupCounts() {
    G.BARRIERS.forEach((group) => {
      const el = document.querySelector(`.barrier-group[data-group-id="${group.id}"] .barrier-group-count`);
      if (!el) return;
      const count = group.items.filter((i) => selectedBarriers.has(i.id)).length;
      el.hidden = count === 0;
      el.textContent = count > 0 ? String(count) : "";
    });
  }

  function renderStuckTools() {
    const wrap = $("recommendedTools");
    if (!wrap) return;

    if (selectedBarriers.size === 0) {
      wrap.innerHTML = `<div class="empty-state">Отметьте хотя бы один пункт в «Шаге 3» выше — здесь появятся инструменты именно под вашу причину.</div>`;
      return;
    }

    const seen = new Set();
    const list = [];
    selectedBarriers.forEach((bId) => {
      const items = G.TOOLS[bId] || [];
      items.forEach((tool) => {
        if (!seen.has(tool.id)) {
          seen.add(tool.id);
          list.push(tool);
        }
      });
    });

    wrap.innerHTML = list
      .map(
        (t) => `
      <div class="tool-card">
        <h4>${escapeHtml(t.title)}</h4>
        <p>${escapeHtml(t.summary)}</p>
        <div class="tool-example">${escapeHtml(t.example)}</div>
        <button type="button" class="btn btn-sm btn-primary" data-tool-action="${escapeHtml(t.actionType)}">${escapeHtml(t.actionLabel)}</button>
      </div>`
      )
      .join("");
  }

  function runToolAction(actionType) {
    const stuckTitle = $("stuckTaskInput").value.trim() || state.focusDraft.title.trim();

    if (actionType === "focus_micro") {
      if (stuckTitle) state.focusDraft.title = stuckTitle;
      if (!state.focusDraft.microStep) state.focusDraft.microStep = "Открыть файл и сделать 1 крошечный шаг";
      syncFocusInputsFromState();
      setTimerPreset(5);
      switchTab("focus");
      $("focusMicroStep").focus();
      showToast("Сформулируйте крошечный шаг — и можно стартовать на 5 минут.");
      return;
    }

    if (actionType === "focus_draft") {
      if (stuckTitle) state.focusDraft.title = stuckTitle;
      state.focusDraft.microStep = "Плохой черновик: только открыть и накидать 3 строки";
      state.focusDraft.innerSpeech = "Я имею право сделать черновик неидеальным.";
      syncFocusInputsFromState();
      $("focusMoreDetails").open = true;
      setTimerPreset(5);
      switchTab("focus");
      showToast("Режим «плохого черновика» готов в Фокусе.");
      return;
    }

    if (actionType === "focus_timer_cal") {
      if (stuckTitle) state.focusDraft.title = stuckTitle;
      syncFocusInputsFromState();
      setTimerPreset(10);
      $("timerEstimateDetails").open = true;
      switchTab("focus");
      $("focusEstimateMin").focus();
      showToast("Укажите прогноз в минутах и запустите таймер.");
      return;
    }

    if (actionType === "focus_promise") {
      if (stuckTitle) state.focusDraft.title = stuckTitle;
      state.focusDraft.reward = "Засчитаю маленькое обещание в копилку";
      state.focusDraft.microStep = "Только открыть задачу и прочитать первую строку";
      syncFocusInputsFromState();
      $("focusMoreDetails").open = true;
      setTimerPreset(5);
      switchTab("focus");
      showToast("Маленькое обещание настроено.");
      return;
    }

    if (actionType === "open_inbox") {
      switchTab("inbox");
      $("inboxTitleInput").focus();
      return;
    }

    if (actionType === "open_decisions") {
      switchTab("inbox");
      $("decisionHelperDetails").open = true;
      $("decTopic").focus();
      return;
    }

    if (actionType === "open_transition") {
      openTransitionDialog();
      return;
    }

    if (actionType === "toggle_attention") {
      state.attentionCheckIn.enabled = true;
      configureAttentionCheckIn();
      scheduleSave();
      showToast(`Чек-ины внимания включены (каждые ${state.attentionCheckIn.intervalMin} мин).`);
      return;
    }

    if (actionType === "open_pause_stop") {
      openStopDialog();
      return;
    }

    if (actionType === "open_pause_breath") {
      switchTab("pause");
      setPauseSubTab("calm");
      $("sectionBreath").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    if (actionType === "open_pause_impulse") {
      switchTab("pause");
      setPauseSubTab("calm");
      $("sectionImpulse").scrollIntoView({ behavior: "smooth", block: "center" });
      $("impulseNote").focus();
      return;
    }

    if (actionType === "open_pause_trud") {
      switchTab("pause");
      setPauseSubTab("calm");
      $("trudDetails").open = true;
      $("trudDetails").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    if (actionType === "open_pause_thoughts") {
      switchTab("pause");
      setPauseSubTab("calm");
      $("thoughtsDetails").open = true;
      $("thoughtsDetails").scrollIntoView({ behavior: "smooth", block: "center" });
      $("thoughtInput").focus();
      return;
    }

    if (actionType === "open_zabota") {
      switchTab("care");
      return;
    }
  }

  // Inbox & Planning
  function renderInboxTab() {
    updateInboxBadge();
    const listWrap = $("inboxTaskList");
    const filtered = state.tasks.filter((t) => t.status === inboxFilter);

    if (filtered.length === 0) {
      const emptyMsg =
        inboxFilter === "active"
          ? "Активных задач пока нет. Выгрузите сюда всё, что крутится в голове."
          : inboxFilter === "later"
            ? "Раздел «На потом» пуст."
            : "Выполненных дел пока нет — даже маленький шаг считается.";
      listWrap.innerHTML = `<div class="empty-state">${emptyMsg}</div>`;
    } else {
      listWrap.innerHTML = filtered
        .map((t) => {
          const steps = Array.isArray(t.steps) ? t.steps : [];
          const doneSteps = steps.filter((s) => s.done).length;
          return `
          <div class="task-item ${t.status === "done" ? "is-done" : ""}" data-task-id="${escapeHtml(t.id)}">
            <div class="task-item-top">
              <div>
                <div class="task-item-title">${escapeHtml(t.title)}</div>
                <div class="task-meta">
                  ${t.contextCue ? `<span class="pill pill-accent">Связка: ${escapeHtml(t.contextCue)}</span>` : ""}
                  ${t.whereStopped ? `<span class="pill">Остановился(лась): ${escapeHtml(t.whereStopped)}</span>` : ""}
                  ${steps.length ? `<span class="pill tabular">Шаги: ${doneSteps}/${steps.length}</span>` : ""}
                </div>
              </div>
              <div class="inline-actions task-actions-desktop">
                ${t.status !== "done" ? `<button type="button" class="btn btn-sm btn-primary" data-task-action="focus">В фокус</button>` : ""}
                ${t.status !== "done" ? `<button type="button" class="btn btn-sm btn-amber" data-task-action="stuck">Застрял?</button>` : ""}
                ${t.status === "active" ? `<button type="button" class="btn btn-sm btn-ghost" data-task-action="later">На потом</button>` : ""}
                ${t.status === "later" ? `<button type="button" class="btn btn-sm btn-soft" data-task-action="activate">В активные</button>` : ""}
                ${t.status !== "done" ? `<button type="button" class="btn btn-sm btn-soft" data-task-action="done">Готово</button>` : `<button type="button" class="btn btn-sm btn-ghost" data-task-action="activate">Вернуть</button>`}
                <button type="button" class="btn btn-sm btn-ghost" data-task-action="delete" title="Удалить">✕</button>
              </div>
              <div class="task-actions-mobile">
                ${t.status !== "done" ? `<button type="button" class="btn btn-sm btn-primary" data-task-action="focus">В фокус</button>` : ""}
                ${t.status !== "done" ? `<button type="button" class="btn btn-sm btn-soft" data-task-action="done">✓ Готово</button>` : `<button type="button" class="btn btn-sm btn-soft" data-task-action="activate">Вернуть</button>`}
                <details class="task-more-menu">
                  <summary class="btn btn-sm btn-ghost" aria-label="Ещё действия">⋯</summary>
                  <div class="task-more-popover">
                    ${t.status !== "done" ? `<button type="button" class="btn btn-sm btn-amber" data-task-action="stuck">Застрял?</button>` : ""}
                    ${t.status !== "done" ? `<button type="button" class="btn btn-sm btn-ghost" data-substep-open="true">+ Подшаг</button>` : ""}
                    ${t.status === "active" ? `<button type="button" class="btn btn-sm btn-ghost" data-task-action="later">На потом</button>` : ""}
                    ${t.status === "later" ? `<button type="button" class="btn btn-sm btn-soft" data-task-action="activate">В активные</button>` : ""}
                    <button type="button" class="btn btn-sm btn-ghost" data-task-action="delete">Удалить</button>
                  </div>
                </details>
              </div>
            </div>
            <div class="task-steps ${steps.length ? "has-steps" : ""}">
              ${steps
                .map(
                  (s) => `
                <div class="step-row">
                  <label class="check-row">
                    <input type="checkbox" data-step-toggle="${escapeHtml(s.id)}" ${s.done ? "checked" : ""}>
                    <span class="${s.done ? "step-done" : ""}">${escapeHtml(s.text)}</span>
                  </label>
                  <button type="button" class="btn btn-sm btn-ghost" data-step-delete="${escapeHtml(s.id)}" title="Удалить шаг">✕</button>
                </div>`
                )
                .join("")}
              ${
                t.status !== "done"
                  ? `<form class="substep-add-form" data-substep-form="${escapeHtml(t.id)}">
                      <input type="text" class="input" placeholder="Разбить на маленький шаг (Enter)">
                      <button type="submit" class="btn btn-sm btn-ghost">+ Шаг</button>
                    </form>`
                  : ""
              }
            </div>
          </div>`;
        })
        .join("");
    }

    // Decision helper sync
    const d = state.decisionHelper;
    $("decTopic").value = d.topic || "";
    $("decOptA").value = d.optionA || "";
    $("decOptB").value = d.optionB || "";
    $("decProsA").value = (d.prosA || []).join("\n");
    $("decConsA").value = (d.consA || []).join("\n");
    $("decProsB").value = (d.prosB || []).join("\n");
    $("decConsB").value = (d.consB || []).join("\n");

    renderTimeLogs();
  }

  function renderTimeLogs() {
    const wrap = $("timeLogsContainer");
    if (!state.timeLogs.length) {
      wrap.innerHTML = `<div class="empty-state">Записей пока нет. В «Фокусе» укажите «По ощущениям займёт (мин)» и завершите таймер — здесь появится сравнение.</div>`;
      return;
    }
    const rows = state.timeLogs
      .slice(0, 25)
      .map(
        (l) => `
      <tr>
        <td>${escapeHtml(l.title)}</td>
        <td class="tabular">${escapeHtml(l.estimateMin)} мин</td>
        <td class="tabular">${escapeHtml(l.actualMin)} мин</td>
        <td class="muted">${escapeHtml(formatShortDate(l.createdAt))}</td>
      </tr>`
      )
      .join("");
    wrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr><th>Дело</th><th>Прогноз</th><th>Факт</th><th>Когда</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  // Pause Tab: Breath, Impulse, TRUD, Grounding, Thoughts
  function renderPauseStatic() {
    // Breath presets
    const bp = $("breathPresets");
    bp.innerHTML = Object.values(G.BREATH_PRESETS)
      .map(
        (p) =>
          `<button type="button" class="chip ${p.id === breath.presetId ? "is-active" : ""}" data-breath-preset="${escapeHtml(p.id)}" title="${escapeHtml(p.desc)}">${escapeHtml(p.name)}</button>`
      )
      .join("");

    // TRUD
    const trud = $("trudGrid");
    trud.innerHTML = G.TRUD_ITEMS.map(
      (item) => `
      <div class="trud-card">
        <div class="trud-head">
          <span class="letter-badge">${escapeHtml(item.letter)}</span>
          <h4>${escapeHtml(item.title)}</h4>
        </div>
        <p class="muted">${escapeHtml(item.text)}</p>
        ${item.warning ? `<div class="callout callout-stop">${escapeHtml(item.warning)}</div>` : ""}
        ${item.hasTimer ? `<div class="inline-actions"><button type="button" class="btn btn-sm btn-soft" id="btnRelaxTimer">Таймер напряжения 20 сек</button><span class="tabular muted" id="relaxTimerLabel"></span></div>` : ""}
        ${item.linkBreath ? `<button type="button" class="btn btn-sm btn-soft" id="btnTrudToBreath">К дыханию ↑</button>` : ""}
      </div>`
    ).join("");

    const relaxBtn = $("btnRelaxTimer");
    if (relaxBtn) relaxBtn.addEventListener("click", toggleRelaxTimer);
    const trudBreathBtn = $("btnTrudToBreath");
    if (trudBreathBtn) {
      trudBreathBtn.addEventListener("click", () => {
        $("sectionBreath").scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }

    // Grounding
    renderGrounding();

    // CBT questions & compassion
    $("cbtQuestionsList").innerHTML = G.CBT_QUESTIONS.map((q) => `<li>${escapeHtml(q)}</li>`).join("");
    $("compassionBox").textContent = G.COMPASSION_CARDS[compassionIdx];

    // Impulse state
    $("impulseNote").value = state.impulseTimer.note || "";
    updateImpulseUI();
  }

  function renderGrounding() {
    $("groundingList").innerHTML = G.GROUNDING_54321.map(
      (g) => `
      <label class="grounding-item">
        <input type="checkbox" class="grounding-check">
        <span class="grounding-count">${escapeHtml(g.count)}</span>
        <span>${escapeHtml(g.label)}</span>
      </label>`
    ).join("");
  }

  function toggleRelaxTimer() {
    const label = $("relaxTimerLabel");
    if (relaxIntervalId) {
      clearInterval(relaxIntervalId);
      relaxIntervalId = null;
      relaxSecLeft = 0;
      label.textContent = "";
      return;
    }
    relaxSecLeft = 20;
    label.textContent = `Напряжение: ${relaxSecLeft} сек`;
    relaxIntervalId = setInterval(() => {
      relaxSecLeft -= 1;
      if (relaxSecLeft <= 0) {
        clearInterval(relaxIntervalId);
        relaxIntervalId = null;
        label.textContent = "Расслабьте всё тело на выдохе";
        playGentleChime();
        addWin("pause", "Мышечная релаксация (ТРУД)");
      } else {
        label.textContent = `Напряжение: ${relaxSecLeft} сек`;
      }
    }, 1000);
  }

  function stopBreath() {
    if (breath.intervalId) {
      clearInterval(breath.intervalId);
      breath.intervalId = null;
    }
    breath.running = false;
    $("btnBreathToggle").textContent = "Начать";
    $("breathPhaseLabel").textContent = "Готово";
    $("breathSecLabel").textContent = "—";
    $("breathCircle").style.transform = "scale(0.9)";
    $("breathCircle").style.transitionDuration = "0.5s";
  }

  function startBreath() {
    const preset = G.BREATH_PRESETS[breath.presetId];
    if (!preset) return;
    breath.running = true;
    breath.phaseIdx = 0;
    breath.phaseStart = Date.now();
    $("btnBreathToggle").textContent = "Стоп";

    const applyPhase = () => {
      const p = preset.phases[breath.phaseIdx];
      const circle = $("breathCircle");
      circle.style.transitionDuration = `${Math.max(0.4, p.sec * 0.92)}s`;
      circle.style.transform = `scale(${p.scale})`;
      $("breathPhaseLabel").textContent = p.label;
    };
    applyPhase();

    breath.intervalId = setInterval(() => {
      const p = preset.phases[breath.phaseIdx];
      const elapsed = (Date.now() - breath.phaseStart) / 1000;
      const left = Math.max(0, p.sec - elapsed);
      $("breathSecLabel").textContent = String(Math.ceil(left));

      if (elapsed >= p.sec) {
        breath.phaseIdx += 1;
        if (breath.phaseIdx >= preset.phases.length) {
          breath.phaseIdx = 0;
          breath.cycles += 1;
          $("breathCycleCount").textContent = `Циклов: ${breath.cycles}`;
          if (breath.cycles === 3) {
            addWin("pause", `Дыхание «${preset.name}» — 3 цикла`);
          }
        }
        breath.phaseStart = Date.now();
        applyPhase();
      }
    }, 100);
  }

  // Impulse 10-min pause timer
  function updateImpulseUI() {
    const endAt = state.impulseTimer.endAt;
    const disp = $("impulseDisplay");
    const btn = $("btnImpulseToggle");
    const status = $("impulseStatusText");

    if (!endAt) {
      disp.textContent = "10:00";
      btn.textContent = "Подождать 10 мин";
      status.textContent = "Называние импульса уже создаёт микропаузу между стимулом и реакцией.";
      if (impulseIntervalId) {
        clearInterval(impulseIntervalId);
        impulseIntervalId = null;
      }
      return;
    }

    const leftMs = endAt - Date.now();
    if (leftMs <= 0) {
      state.impulseTimer.endAt = null;
      scheduleSave();
      disp.textContent = "00:00";
      btn.textContent = "Подождать 10 мин";
      status.textContent = "10 минут прошло! Сейчас вы можете выбрать спокойнее: всё ещё хочется или нет?";
      playGentleChime();
      addWin("pause", `Выдержал(а) паузу 10 минут: ${state.impulseTimer.note || "импульс"}`);
      showToast("Пауза 10 минут завершена!");
      if (impulseIntervalId) {
        clearInterval(impulseIntervalId);
        impulseIntervalId = null;
      }
      return;
    }

    disp.textContent = formatMMSS(Math.ceil(leftMs / 1000));
    btn.textContent = "Пауза идёт…";
    status.textContent = "Пик импульса обычно спадает за несколько минут. Можно попить воды или размяться.";
    if (!impulseIntervalId) {
      impulseIntervalId = setInterval(updateImpulseUI, 500);
    }
  }

  // Care / ZABOTA Tab
  function ensureZabotaDate() {
    const today = todayISO();
    if (state.zabota.date !== today) {
      state.zabota = {
        date: today,
        checks: { z: false, a: false, b: false, o: false, ta: false },
      };
      scheduleSave();
    }
  }

  function renderCareTab() {
    ensureZabotaDate();
    $("zabotaTodayDate").textContent = new Date().toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "long",
    });

    const zGrid = $("zabotaGrid");
    zGrid.innerHTML = G.ZABOTA_ITEMS.map((item) => {
      const checked = Boolean(state.zabota.checks[item.key]);
      return `
      <label class="zabota-card ${checked ? "is-checked" : ""}">
        <div class="zabota-card-head">
          <input type="checkbox" data-zabota-key="${escapeHtml(item.key)}" ${checked ? "checked" : ""}>
          <span class="letter-badge">${escapeHtml(item.letter)}</span>
          <strong>${escapeHtml(item.title)}</strong>
        </div>
        <p>${escapeHtml(item.desc)}</p>
      </label>`;
    }).join("");

    // Stats
    const today = todayISO();
    const todayCount = state.wins.filter((w) => String(w.createdAt).startsWith(today)).length;
    const focusCount = state.wins.filter((w) => w.kind === "focus").length;
    const pauseCount = state.wins.filter((w) => w.kind === "pause").length;
    const stepCount = state.wins.filter((w) => w.kind === "step" || w.kind === "task").length;

    $("statsGrid").innerHTML = `
      <div class="stat-card"><div class="stat-value tabular">${todayCount}</div><div class="stat-label">Доказательств сегодня</div></div>
      <div class="stat-card"><div class="stat-value tabular">${stepCount}</div><div class="stat-label">Шагов и дел</div></div>
      <div class="stat-card"><div class="stat-value tabular">${focusCount}</div><div class="stat-label">Фокус-сессий</div></div>
      <div class="stat-card"><div class="stat-value tabular">${pauseCount}</div><div class="stat-label">Осознанных пауз</div></div>
    `;

    const winsList = $("winsList");
    if (!state.wins.length) {
      winsList.innerHTML = `<div class="empty-state">Здесь будут копиться ваши маленькие победы: шаги, сессии, возвраты внимания и паузы.</div>`;
    } else {
      winsList.innerHTML = state.wins
        .slice(0, 40)
        .map(
          (w) => `
        <div class="win-item">
          <span>${escapeHtml(w.text)}</span>
          <span class="muted small tabular">${escapeHtml(formatShortDate(w.createdAt))}</span>
        </div>`
        )
        .join("");
    }

    $("efGrid").innerHTML = G.EXECUTIVE_FUNCTIONS.map(
      (ef) => `
      <div class="ef-card">
        <strong>${escapeHtml(ef.title)}</strong>
        <span class="muted">${escapeHtml(ef.desc)}</span>
        <span class="ef-tip">${escapeHtml(ef.tip)}</span>
      </div>`
    ).join("");
  }

  // Dialogs
  function openStopDialog() {
    $("stopStepsContainer").innerHTML = G.STOP_STEPS.map(
      (s) => `
      <div class="stop-step">
        <span class="letter-badge letter-badge-stop">${escapeHtml(s.letter)}</span>
        <div>
          <strong>${escapeHtml(s.title)}</strong>
          <div class="muted">${escapeHtml(s.text)}</div>
        </div>
      </div>`
    ).join("");
    $("stopNextStep").value = "";
    const dlg = $("stopDialog");
    if (typeof dlg.showModal === "function") dlg.showModal();
  }

  function openTransitionDialog() {
    document.querySelectorAll(".ritual-check").forEach((c) => (c.checked = false));
    $("transitionCueInput").value = state.focusDraft.whereStopped || "";
    const dlg = $("transitionDialog");
    if (typeof dlg.showModal === "function") dlg.showModal();
  }

  function wireDialogClose(dialogId) {
    const dlg = $(dialogId);
    if (!dlg) return;
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close();
    });
  }

  // Event Binding
  function bindEvents() {
    // Header
    $("btnBrandHome").addEventListener("click", () => switchTab("start"));
    $("btnOpenStop").addEventListener("click", openStopDialog);
    $("btnStuckStop").addEventListener("click", openStopDialog);

    const openSettingsDialog = () => {
      const dlg = $("settingsDialog");
      if (dlg && typeof dlg.showModal === "function") dlg.showModal();
    };
    $("btnOpenSettings").addEventListener("click", openSettingsDialog);
    $("btnOpenSettingsFromCare").addEventListener("click", openSettingsDialog);
    $("btnOpenSyncFromSettings").addEventListener("click", () => {
      $("settingsDialog").close();
      openSyncDialog();
    });

    // Start screen ("Сейчас")
    $("btnStartResumeFocus").addEventListener("click", () => switchTab("focus"));
    $("btnStartGoFocus").addEventListener("click", () => switchTab("focus"));
    $("btnStartGoStuck").addEventListener("click", () => switchTab("stuck"));
    $("btnStartGoPause").addEventListener("click", () => {
      switchTab("pause");
      setPauseSubTab("calm");
    });
    $("btnStartGoInbox").addEventListener("click", () => switchTab("inbox"));
    $("btnStartGoCare").addEventListener("click", () => switchTab("care"));
    $("startQuickDumpForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("startQuickDumpInput");
      const text = input.value.trim();
      if (!text) return;
      upsertInboxTask(text, "", "active");
      input.value = "";
      renderStartTab();
      showToast("Сохранено в «Дела».");
    });

    // Pause sub-tabs
    $("pauseSubTabs").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-pause-sub]");
      if (!btn) return;
      if (btn.dataset.pauseSub === "care") switchTab("care");
      else {
        switchTab("pause");
        setPauseSubTab("calm");
      }
    });

    $("btnThemeToggle").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      applyTheme();
      scheduleSave();
    });

    $("btnSoundToggle").addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      applySoundUI();
      if (state.soundEnabled) playGentleChime();
      scheduleSave();
    });

    $("btnAttentionToggle").addEventListener("click", () => {
      state.attentionCheckIn.enabled = !state.attentionCheckIn.enabled;
      configureAttentionCheckIn();
      scheduleSave();
      showToast(
        state.attentionCheckIn.enabled
          ? `Напоминания «Где внимание?» включены (${state.attentionCheckIn.intervalMin} мин)`
          : "Напоминания внимания выключены"
      );
    });

    $("attentionIntervalSelect").addEventListener("change", (e) => {
      state.attentionCheckIn.intervalMin = Number(e.target.value) || 25;
      configureAttentionCheckIn();
      scheduleSave();
    });

    // Attention banner
    $("btnCheckinOnTask").addEventListener("click", () => {
      $("attentionBanner").hidden = true;
      addWin("attention", "Чек-ин внимания: на важном");
      showToast("Отлично, внимание на нужном.");
    });
    $("btnCheckinReturn").addEventListener("click", () => {
      $("attentionBanner").hidden = true;
      addWin("attention", "Заметил(а) отвлечение и мягко вернул(а) внимание");
      showToast("Момент возврата внимания и тренирует ИФ!");
    });
    $("btnCheckinPause").addEventListener("click", () => {
      $("attentionBanner").hidden = true;
      switchTab("pause");
    });

    // Mini timer bar
    $("btnMiniTimerOpen").addEventListener("click", () => switchTab("focus"));
    $("btnMiniTimerToggle").addEventListener("click", toggleTimer);

    // Tabs
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Focus inputs
    const bindFocusField = (id, key) => {
      $(id).addEventListener("input", (e) => {
        state.focusDraft[key] = e.target.value;
        pullFocusDraftToActiveTask();
        updateFocusMoreBadge();
        scheduleSave();
      });
    };
    bindFocusField("focusTaskTitle", "title");
    bindFocusField("focusMicroStep", "microStep");
    bindFocusField("focusWhereStopped", "whereStopped");
    bindFocusField("focusReward", "reward");
    bindFocusField("focusInnerSpeech", "innerSpeech");
    bindFocusField("focusEstimateMin", "estimateMin");

    $("btnPickFromInbox").addEventListener("click", () => switchTab("inbox"));
    $("btnFocusTransition").addEventListener("click", openTransitionDialog);

    $("btnFocusStepDone").addEventListener("click", () => {
      const stepText = state.focusDraft.microStep.trim() || state.focusDraft.title.trim() || "Маленький шаг";
      addWin("step", `Шаг сделан: ${stepText}`);
      state.focusDraft.microStep = "";
      pullFocusDraftToActiveTask();
      syncFocusInputsFromState();
      playGentleChime();
      showToast("Шаг засчитан в копилку доказательств!");
      scheduleSave();
    });

    $("btnFocusTaskDone").addEventListener("click", () => {
      const title = state.focusDraft.title.trim() || "Задача";
      const active = getActiveTask();
      if (active) {
        active.status = "done";
        active.completedAt = new Date().toISOString();
      }
      addWin("task", `Завершено дело: ${title}`);
      state.focusTaskId = null;
      state.focusDraft = {
        title: "",
        microStep: "",
        whereStopped: "",
        innerSpeech: "",
        reward: "",
        estimateMin: "",
      };
      syncFocusInputsFromState();
      updateInboxBadge();
      playGentleChime();
      showToast(`Готово: «${title}». Отличная работа!`);
      scheduleSave();
    });

    $("btnFocusStuck").addEventListener("click", () => {
      $("stuckTaskInput").value = state.focusDraft.title.trim();
      switchTab("stuck");
    });

    $("btnFocusSaveInbox").addEventListener("click", () => {
      const title = state.focusDraft.title.trim();
      if (!title) {
        showToast("Сначала напишите название дела.");
        return;
      }
      const existing = getActiveTask();
      if (existing) {
        pullFocusDraftToActiveTask();
        scheduleSave();
        showToast("Изменения сохранены в выгрузке.");
        return;
      }
      const created = upsertInboxTask(title, "", "active");
      if (created) {
        created.microStep = state.focusDraft.microStep;
        created.whereStopped = state.focusDraft.whereStopped;
        created.reward = state.focusDraft.reward;
        state.focusTaskId = created.id;
        scheduleSave();
        showToast("Дело сохранено в «Выгрузку».");
      }
    });

    // Timer controls
    $("timerPresets").addEventListener("click", (e) => {
      const btn = e.target.closest(".chip");
      if (!btn) return;
      if (btn.dataset.mode === "stopwatch") {
        setTimerStopwatch();
      } else if (btn.dataset.min) {
        setTimerPreset(Number(btn.dataset.min));
      }
    });
    $("btnTimerToggle").addEventListener("click", toggleTimer);
    $("btnTimerReset").addEventListener("click", resetTimer);
    $("btnTimerFinish").addEventListener("click", finishTimerManually);

    // Quick dump
    $("quickDumpForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("quickDumpInput");
      const text = input.value.trim();
      if (!text) return;
      upsertInboxTask(text, "", "active");
      input.value = "";
      showToast("Мысль сохранена в «Выгрузку».");
    });

    // Stuck wizard
    $("resourceChips").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-resource]");
      if (!btn) return;
      const id = btn.dataset.resource;
      if (selectedResources.has(id)) selectedResources.delete(id);
      else selectedResources.add(id);
      btn.classList.toggle("is-active", selectedResources.has(id));
      $("falseProcrastinationAlert").hidden = selectedResources.size === 0;
    });
    $("btnGoZabotaFromStuck").addEventListener("click", () => switchTab("care"));
    $("btnGoPauseFromStuck").addEventListener("click", () => switchTab("pause"));

    $("magicQuestions").addEventListener("click", (e) => {
      const keep = e.target.closest("[data-magic-keep]");
      const alt = e.target.closest("[data-magic-alt]");
      const box = $("magicResultBox");
      const taskName = $("stuckTaskInput").value.trim() || state.focusDraft.title.trim() || "Это дело";

      if (keep) {
        magicAnswers[keep.dataset.magicKeep] = "keep";
        box.innerHTML = `Хорошо, <strong>«${escapeHtml(taskName)}»</strong> действительно актуально. Переходите к Шагу 3, чтобы найти барьер.`;
        box.hidden = false;
        return;
      }

      if (alt) {
        const action = alt.dataset.altAction;
        if (action === "drop") {
          box.innerHTML = `<strong>Разрешение не делать:</strong> если отказ не ломает важное, его можно отпустить без вины. <button type="button" class="btn btn-sm btn-ghost" id="btnMagicAckDrop">Засчитать осознанный отказ</button>`;
          box.hidden = false;
          const b = $("btnMagicAckDrop");
          if (b) {
            b.addEventListener("click", () => {
              addWin("pause", `Осознанно отказался(лась) от лишнего: ${taskName}`);
              showToast("Лишнее отпущено. Освободили ресурс!");
            });
          }
        } else if (action === "simplify") {
          box.innerHTML = `<strong>Упрощение:</strong> как сделать «достаточно хорошо» вместо идеала? (Например, голосовое или ответ в 2 строки.) <button type="button" class="btn btn-sm btn-primary" id="btnMagicSimplifyFocus">Перенести в Фокус</button>`;
          box.hidden = false;
          const b = $("btnMagicSimplifyFocus");
          if (b) {
            b.addEventListener("click", () => {
              state.focusDraft.title = taskName;
              state.focusDraft.microStep = "Упрощённый вариант: сделать минимальную версию";
              syncFocusInputsFromState();
              switchTab("focus");
            });
          }
        } else if (action === "later") {
          box.innerHTML = `<strong>Не сейчас:</strong> можно спокойно убрать дело в «На потом», чтобы не давило на рабочую память. <button type="button" class="btn btn-sm btn-soft" id="btnMagicMoveLater">Отправить «На потом»</button>`;
          box.hidden = false;
          const b = $("btnMagicMoveLater");
          if (b) {
            b.addEventListener("click", () => {
              upsertInboxTask(taskName, "Отложено осознанно", "later");
              showToast("Дело отправлено в «На потом».");
            });
          }
        }
      }
    });

    $("barrierGroups").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-barrier]");
      if (!btn) return;
      const id = btn.dataset.barrier;
      if (selectedBarriers.has(id)) selectedBarriers.delete(id);
      else selectedBarriers.add(id);
      btn.classList.toggle("is-active", selectedBarriers.has(id));
      updateBarrierGroupCounts();
      renderStuckTools();
    });

    $("btnClearBarriers").addEventListener("click", () => {
      selectedBarriers.clear();
      document.querySelectorAll("#barrierGroups .chip").forEach((c) => c.classList.remove("is-active"));
      updateBarrierGroupCounts();
      renderStuckTools();
    });

    $("recommendedTools").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-tool-action]");
      if (!btn) return;
      runToolAction(btn.dataset.toolAction);
    });

    // Inbox
    $("btnToggleInboxCue").addEventListener("click", () => {
      const inp = $("inboxCueInput");
      const open = inp.classList.toggle("is-open");
      $("btnToggleInboxCue").setAttribute("aria-expanded", String(open));
      if (open) inp.focus();
    });

    $("inboxAddForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const title = $("inboxTitleInput").value.trim();
      const cue = $("inboxCueInput").value.trim();
      if (!title) return;
      upsertInboxTask(title, cue, inboxFilter === "later" ? "later" : "active");
      $("inboxTitleInput").value = "";
      $("inboxCueInput").value = "";
      $("inboxCueInput").classList.remove("is-open");
      $("btnToggleInboxCue").setAttribute("aria-expanded", "false");
      renderInboxTab();
      showToast("Добавлено в выгрузку.");
    });

    document.querySelectorAll("[data-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        inboxFilter = btn.dataset.filter;
        document.querySelectorAll("[data-filter]").forEach((c) => {
          c.classList.toggle("is-active", c.dataset.filter === inboxFilter);
        });
        renderInboxTab();
      });
    });

    $("inboxTaskList").addEventListener("click", (e) => {
      const itemEl = e.target.closest(".task-item");
      if (!itemEl) return;
      const taskId = itemEl.dataset.taskId;
      const task = state.tasks.find((t) => t.id === taskId);
      if (!task) return;

      const openSubBtn = e.target.closest("[data-substep-open]");
      if (openSubBtn) {
        const menu = itemEl.querySelector(".task-more-menu");
        if (menu) menu.open = false;
        const stepsWrap = itemEl.querySelector(".task-steps");
        if (stepsWrap) {
          stepsWrap.classList.add("is-substep-open");
          const inp = stepsWrap.querySelector(".substep-add-form input");
          if (inp) inp.focus();
        }
        return;
      }

      const actionBtn = e.target.closest("[data-task-action]");
      if (actionBtn) {
        const act = actionBtn.dataset.taskAction;
        if (act === "focus") {
          loadTaskIntoFocus(taskId, { switchToFocus: true });
        } else if (act === "stuck") {
          $("stuckTaskInput").value = task.title;
          switchTab("stuck");
        } else if (act === "later") {
          task.status = "later";
          scheduleSave();
          renderInboxTab();
        } else if (act === "activate") {
          task.status = "active";
          task.completedAt = null;
          scheduleSave();
          renderInboxTab();
        } else if (act === "done") {
          task.status = "done";
          task.completedAt = new Date().toISOString();
          addWin("task", `Выполнено: ${task.title}`);
          playGentleChime();
          scheduleSave();
          renderInboxTab();
          showToast("Готово! Засчитано в копилку.");
        } else if (act === "delete") {
          state.tasks = state.tasks.filter((t) => t.id !== taskId);
          if (state.focusTaskId === taskId) state.focusTaskId = null;
          scheduleSave();
          renderInboxTab();
        }
        return;
      }

      const delStepBtn = e.target.closest("[data-step-delete]");
      if (delStepBtn) {
        const sid = delStepBtn.dataset.stepDelete;
        task.steps = (task.steps || []).filter((s) => s.id !== sid);
        scheduleSave();
        renderInboxTab();
      }
    });

    $("inboxTaskList").addEventListener("change", (e) => {
      const cb = e.target.closest("[data-step-toggle]");
      if (!cb) return;
      const itemEl = e.target.closest(".task-item");
      const task = state.tasks.find((t) => t.id === itemEl?.dataset.taskId);
      const step = (task?.steps || []).find((s) => s.id === cb.dataset.stepToggle);
      if (!step) return;
      step.done = cb.checked;
      if (step.done) addWin("step", `Подшаг: ${step.text}`);
      scheduleSave();
      renderInboxTab();
    });

    $("inboxTaskList").addEventListener("submit", (e) => {
      const form = e.target.closest("[data-substep-form]");
      if (!form) return;
      e.preventDefault();
      const task = state.tasks.find((t) => t.id === form.dataset.substepForm);
      const input = form.querySelector("input");
      const text = input?.value.trim();
      if (!task || !text) return;
      if (!Array.isArray(task.steps)) task.steps = [];
      task.steps.push({ id: genId("step"), text, done: false });
      scheduleSave();
      renderInboxTab();
    });

    // Decision helper
    const syncDecision = () => {
      const lines = (id) =>
        $(id)
          .value.split("\n")
          .map((s) => s.trim())
          .filter(Boolean);
      state.decisionHelper = {
        topic: $("decTopic").value,
        optionA: $("decOptA").value,
        optionB: $("decOptB").value,
        prosA: lines("decProsA"),
        consA: lines("decConsA"),
        prosB: lines("decProsB"),
        consB: lines("decConsB"),
      };
      scheduleSave();
    };
    ["decTopic", "decOptA", "decOptB", "decProsA", "decConsA", "decProsB", "decConsB"].forEach((id) => {
      $(id).addEventListener("input", syncDecision);
    });
    const chooseDecision = (optName) => {
      const topic = $("decTopic").value.trim();
      const label = optName || "Выбранный вариант";
      const title = topic ? `${topic}: ${label}` : label;
      upsertInboxTask(title, "Решение из «За и Против»", "active");
      renderInboxTab();
      showToast("Решение добавлено в активные задачи.");
    };
    $("btnChooseOptA").addEventListener("click", () => chooseDecision($("decOptA").value.trim() || "Вариант А"));
    $("btnChooseOptB").addEventListener("click", () => chooseDecision($("decOptB").value.trim() || "Вариант Б"));

    // Pause tab
    $("breathPresets").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-breath-preset]");
      if (!btn) return;
      stopBreath();
      breath.presetId = btn.dataset.breathPreset;
      document.querySelectorAll("#breathPresets .chip").forEach((c) => {
        c.classList.toggle("is-active", c.dataset.breathPreset === breath.presetId);
      });
    });
    $("btnBreathToggle").addEventListener("click", () => {
      if (breath.running) stopBreath();
      else startBreath();
    });
    $("btnBreathReset").addEventListener("click", () => {
      stopBreath();
      breath.cycles = 0;
      $("breathCycleCount").textContent = "Циклов: 0";
    });

    $("impulseNote").addEventListener("input", (e) => {
      state.impulseTimer.note = e.target.value;
      scheduleSave();
    });
    $("btnImpulseToggle").addEventListener("click", () => {
      if (!state.impulseTimer.endAt) {
        state.impulseTimer.endAt = Date.now() + 10 * 60 * 1000;
        scheduleSave();
        updateImpulseUI();
        showToast("Запустили паузу на 10 минут.");
      }
    });
    $("btnImpulseCancel").addEventListener("click", () => {
      state.impulseTimer.endAt = null;
      scheduleSave();
      updateImpulseUI();
    });

    $("btnResetGrounding").addEventListener("click", () => {
      document.querySelectorAll(".grounding-check").forEach((c) => (c.checked = false));
    });

    $("btnDefuseThought").addEventListener("click", () => {
      const raw = $("thoughtInput").value.trim();
      const out = $("defusionOutput");
      if (!raw) {
        showToast("Напишите мысль, которую хочется отпустить.");
        return;
      }
      out.innerHTML = `<strong>Разделение (ACT):</strong> «Я замечаю, что прямо сейчас у меня есть мысль, что <em>${escapeHtml(raw)}</em>».<br><span class="small">Мысль — это просто сигнал мозга, а не факт и не приказ.</span>`;
      out.hidden = false;
      addWin("pause", "Практика разделения с мыслью (ACT)");
    });

    $("btnNextCompassion").addEventListener("click", () => {
      compassionIdx = (compassionIdx + 1) % G.COMPASSION_CARDS.length;
      $("compassionBox").textContent = G.COMPASSION_CARDS[compassionIdx];
    });

    // Care tab
    $("zabotaGrid").addEventListener("change", (e) => {
      const cb = e.target.closest("[data-zabota-key]");
      if (!cb) return;
      ensureZabotaDate();
      state.zabota.checks[cb.dataset.zabotaKey] = cb.checked;
      scheduleSave();
      renderCareTab();
    });

    $("customWinForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = $("customWinInput");
      const text = inp.value.trim();
      if (!text) return;
      addWin("step", text);
      inp.value = "";
      showToast("Добавлено в копилку доказательств!");
    });

    $("btnExportData").addEventListener("click", () => {
      const today = todayISO();
      if (useServerApi) {
        const a = document.createElement("a");
        a.href = "/api/export";
        a.download = `opora-adhd-backup-${today}.json`;
        a.click();
        return;
      }
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `opora-adhd-backup-${today}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    $("btnImportData").addEventListener("click", () => $("importFileInput").click());
    $("importFileInput").addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== "object") throw new Error("bad json");
        state = mergeState(parsed);
        applyTheme();
        applySoundUI();
        configureAttentionCheckIn();
        syncFocusInputsFromState();
        updateInboxBadge();
        renderCareTab();
        renderInboxTab();
        updateImpulseUI();
        scheduleSave();
        showToast("Резервная копия успешно загружена.");
      } catch {
        showToast("Не удалось прочитать JSON-файл.");
      } finally {
        e.target.value = "";
      }
    });

    // Dialog buttons
    document.querySelectorAll("[data-close-dialog]").forEach((btn) => {
      btn.addEventListener("click", () => $(btn.dataset.closeDialog)?.close());
    });
    wireDialogClose("stopDialog");
    wireDialogClose("transitionDialog");
    wireDialogClose("syncDialog");
    wireDialogClose("settingsDialog");

    // Cloud Sync dialog
    $("btnOpenSync").addEventListener("click", openSyncDialog);
    $("btnToggleTokenVis").addEventListener("click", () => {
      const inp = $("syncTokenInput");
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      $("btnToggleTokenVis").textContent = show ? "Скрыть" : "Показать";
    });
    $("btnSyncConnect").addEventListener("click", async () => {
      const token = $("syncTokenInput").value.trim();
      const repo = ($("syncRepoInput").value.trim() || DEFAULT_SYNC_REPO).replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/+$/, "");
      if (!token) {
        showToast("Вставьте ключ доступа (Fine-Grained PAT).");
        return;
      }
      if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
        showToast("Укажите репозиторий в формате владелец/репозиторий.");
        return;
      }
      syncConfig = { repo, token, lastSha: null, lastSyncAt: null };
      saveSyncConfig();
      $("syncTokenInput").value = "";
      renderSyncDialog();
      const ok = await cloudPull(false);
      if (ok) {
        renderSyncDialog();
      } else {
        const lastErr = $("syncDialogStatus").textContent;
        syncConfig.token = "";
        saveSyncConfig();
        renderSyncDialog();
        if (lastErr) $("syncDialogStatus").textContent = lastErr;
      }
    });
    $("btnSyncNow").addEventListener("click", async () => {
      if (syncDirty) await cloudPush(true, false);
      else await cloudPull(false);
      renderSyncDialog();
    });
    $("btnCopyPairLink").addEventListener("click", async () => {
      const url = buildPairUrl();
      try {
        await navigator.clipboard.writeText(url);
        showToast("Ссылка для телефона скопирована.");
      } catch {
        window.prompt("Скопируйте ссылку для телефона:", url);
      }
    });
    $("btnSyncDisconnect").addEventListener("click", () => {
      syncConfig = { repo: syncConfig.repo || DEFAULT_SYNC_REPO, token: "", lastSha: null, lastSyncAt: null };
      syncDirty = false;
      saveSyncConfig();
      setSyncIndicator("idle", useServerApi ? "Сохранено" : "В браузере");
      renderSyncDialog();
      showToast("Синхронизация отключена на этом устройстве.");
    });

    document.addEventListener("visibilitychange", () => {
      if (!isSyncConfigured()) return;
      if (document.visibilityState === "hidden") {
        if (syncDirty) {
          if (cloudSyncTimer) {
            clearTimeout(cloudSyncTimer);
            cloudSyncTimer = null;
          }
          cloudPush(true, true);
        }
      } else if (document.visibilityState === "visible") {
        if (Date.now() - lastCloudPullAt > 15000) {
          cloudPull(true);
        }
      }
    });

    $("btnStopSaveAndClose").addEventListener("click", () => {
      const next = $("stopNextStep").value.trim();
      if (next) {
        state.focusDraft.microStep = next;
        syncFocusInputsFromState();
        addWin("pause", `Техника СТОП → шаг: ${next}`);
      } else {
        addWin("pause", "Выполнил(а) паузу СТОП");
      }
      $("stopDialog").close();
      showToast("Пауза СТОП засчитана.");
    });
    $("btnStopToStuck").addEventListener("click", () => {
      $("stopDialog").close();
      switchTab("stuck");
    });
    $("btnStopToBreath").addEventListener("click", () => {
      $("stopDialog").close();
      switchTab("pause");
      $("sectionBreath").scrollIntoView({ behavior: "smooth", block: "center" });
    });

    $("btnTransitionDone").addEventListener("click", () => {
      const cue = $("transitionCueInput").value.trim();
      if (cue) {
        state.focusDraft.whereStopped = cue;
        pullFocusDraftToActiveTask();
        syncFocusInputsFromState();
      }
      addWin("pause", "Переходный ритуал выполнен");
      $("transitionDialog").close();
      switchTab("focus");
      showToast("Переключение прошло мягко.");
    });

    window.addEventListener("beforeunload", () => {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      saveToLocalStorage();
      if (useServerApi) {
        fetch("/api/state", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(state),
          keepalive: true,
        }).catch(() => {});
      }
    });
  }

  async function init() {
    consumePairingHash();
    await loadInitialState();
    applyTheme();
    applySoundUI();
    renderStuckStatic();
    renderPauseStatic();
    syncFocusInputsFromState();
    updateInboxBadge();
    renderTimer();
    renderInboxTab();
    renderCareTab();
    renderStartTab();
    configureAttentionCheckIn();
    bindEvents();
    switchTab(state.activeTab);
    startHeartbeat();
    registerServiceWorker();

    if (isSyncConfigured()) {
      setSyncIndicator("syncing", "Синхр…");
      cloudPull(true);
      setInterval(() => {
        if (document.visibilityState === "visible" && navigator.onLine && isSyncConfigured()) {
          if (syncDirty) cloudPush(true, true);
          else cloudPull(true);
        }
      }, 60000);
    }
  }

  init();
})();
