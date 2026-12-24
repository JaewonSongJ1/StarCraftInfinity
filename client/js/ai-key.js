// The player's own AI key (BYOK) and the online AI trial (T108; server T106 trial, T107 providers).
//  - Online play needs a signed-in account. Each account gets a few AI-made missions for free (the
//    trial, counted by the server); after that the player connects their own key or goes on with the
//    built-in scripts.
//  - The key never goes to our server's storage: it stays in this browser (sessionStorage, or
//    localStorage when "remember on this device" is on) and is sent only as X-AI-* headers on the
//    requests that make AI calls. It is never put in a URL, a log line or a message shown on screen.
//  - The local desktop build keeps its own AI settings (campaign/settings.json): none of this shows there,
//    and while the page does not yet know whether it talks to the local build or the online service,
//    no key is shown or sent (T110).
//  - A key belongs to the account that saved it (T110): it is read only while that account is signed in
//    and is deleted as soon as this browser sees another account or none (sign-out here or in another
//    tab, an expired sign-in, a different account). The "continue without AI" answer goes the same way.
// Part of the client split from app.js (T066); all page scripts share one global scope.

const AI_KEY_PROVIDERS = ["gemini", "claude", "openai", "deepseek"];
const AI_KEY_STORE_KEY = "sc_infinity_ai_key_v1";
const AI_TRIAL_PROMPT_DISMISSED_KEY = "sc_infinity_trial_used_dismissed";
// Server T107: POST, the key in X-AI-* headers, answers { ok, result, provider, model, ms }.
const AI_KEY_CHECK_PATH = "/api/ai/check-key";
const AI_KEY_CHECK_TIMEOUT_MS = 25000;

// Where each company hands out keys (official pages only), and how a key usually starts.
const AI_KEY_PROVIDER_INFO = {
  gemini: { url: "https://aistudio.google.com/apikey", placeholder: "AIza…" },
  claude: { url: "https://platform.claude.com/settings/keys", placeholder: "sk-ant-…" },
  openai: { url: "https://platform.openai.com/api-keys", placeholder: "sk-…" },
  deepseek: { url: "https://platform.deepseek.com/api_keys", placeholder: "sk-…" }
};

function normalizeAiKeyProvider(raw) {
  const v = String(raw || "").trim().toLowerCase();
  return AI_KEY_PROVIDERS.includes(v) ? v : "";
}

// A header value must be printable ASCII; keys are long single tokens. Whitespace around it is trimmed.
function isPlausibleAiKey(key) {
  return typeof key === "string" && /^[\x21-\x7e]{8,512}$/.test(key);
}

function aiKeyStorages() {
  const out = {};
  try { out.session = window.sessionStorage || null; } catch { out.session = null; }
  try { out.local = window.localStorage || null; } catch { out.local = null; }
  return out;
}

// Who is signed in, as far as this page knows: "unknown" until the sign-in check has finished,
// "" for no account, otherwise "acct:" + the account's id.
function getAiKeyAccount() {
  const auth = window.AuthClient;
  if (!auth) return "unknown";
  const st = auth.getState();
  // Not known yet, or the server could not say whose the token is (T114/T115): keep the key, use none.
  if (!st || !st.initialized || st.authPending) return "unknown";
  if (!st.authenticated || !st.user) return "";
  const id = st.user.userId || st.user.id || st.user.email || "";
  return id ? `acct:${id}` : "";
}

function readAiKeyFrom(storage) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(AI_KEY_STORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const provider = normalizeAiKeyProvider(parsed && parsed.provider);
    const key = parsed && typeof parsed.key === "string" ? parsed.key.trim() : "";
    const owner = parsed && typeof parsed.owner === "string" ? parsed.owner : "";
    if (!provider || !isPlausibleAiKey(key)) return null;
    return { provider, key, owner };
  } catch {
    return null;
  }
}

function readOwnerEntry(storage, name) {
  try {
    const raw = storage && storage.getItem(name);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return { owner: parsed && typeof parsed.owner === "string" ? parsed.owner : "" };
  } catch {
    return { owner: "" };
  }
}

// Deletes a kept key, and the "continue without AI" answer, that belong to anyone but the account
// signed in now. Does nothing while the account is not known yet. Entries without an owner (from
// before T110) count as someone else's.
function enforceAiKeyOwner() {
  const account = getAiKeyAccount();
  if (account === "unknown") return;
  const { session, local } = aiKeyStorages();
  for (const storage of [session, local]) {
    if (!storage) continue;
    const entry = readOwnerEntry(storage, AI_KEY_STORE_KEY);
    if (entry && (!account || entry.owner !== account)) {
      try { storage.removeItem(AI_KEY_STORE_KEY); } catch {}
    }
  }
  const dismissed = readOwnerEntry(session, AI_TRIAL_PROMPT_DISMISSED_KEY);
  if (dismissed && (!account || dismissed.owner !== account)) {
    try { session.removeItem(AI_TRIAL_PROMPT_DISMISSED_KEY); } catch {}
  }
}

// The signed-in account's saved key, from this tab first, then from this device. null when there is
// none, when no account is signed in, or while that is not known yet.
function loadAiKey() {
  enforceAiKeyOwner();
  const account = getAiKeyAccount();
  if (!account || account === "unknown") return null;
  const { session, local } = aiKeyStorages();
  const fromSession = readAiKeyFrom(session);
  if (fromSession && fromSession.owner === account) return { provider: fromSession.provider, key: fromSession.key, remember: false };
  const fromLocal = readAiKeyFrom(local);
  if (fromLocal && fromLocal.owner === account) return { provider: fromLocal.provider, key: fromLocal.key, remember: true };
  return null;
}

function clearAiKey() {
  const { session, local } = aiKeyStorages();
  try { if (session) session.removeItem(AI_KEY_STORE_KEY); } catch {}
  try { if (local) local.removeItem(AI_KEY_STORE_KEY); } catch {}
}

// Keeps the key in exactly one place: this tab (default) or this device (remember), marked with the
// account it belongs to. Only a signed-in account can keep one.
function saveAiKey(provider, key, remember) {
  const p = normalizeAiKeyProvider(provider);
  const k = String(key || "").trim();
  const owner = getAiKeyAccount();
  if (!p || !isPlausibleAiKey(k) || !owner || owner === "unknown") return false;
  clearAiKey();
  const { session, local } = aiKeyStorages();
  const target = remember ? local : session;
  if (!target) return false;
  try {
    target.setItem(AI_KEY_STORE_KEY, JSON.stringify({ provider: p, key: k, owner }));
    return true;
  } catch {
    return false;
  }
}

// Only with the online service: never with the local build, and not while the mode is still unknown.
function isAiKeyModeAvailable() {
  if (location.protocol === "file:") return false;
  return getServerModeNow() === "online";
}

// The key section is for a signed-in account online.
function isAiKeySectionAvailable() {
  return isAiKeyModeAvailable() && !!getAiKeyAccount() && getAiKeyAccount() !== "unknown";
}

function getActiveAiKey() {
  return isAiKeyModeAvailable() ? loadAiKey() : null;
}

// X-AI-Quality: high is added by withByokQualityHeader (settings.js).
function buildAiKeyHeaders(provider, key) {
  return withByokQualityHeader({ "X-AI-Provider": provider, "X-AI-Key": key });
}

// Hides the key in any text that is about to be shown, in case a server echoed it back.
function scrubAiKey(text, key) {
  let s = String(text == null ? "" : text);
  const k = key || (loadAiKey() || {}).key;
  if (k && k.length >= 4) s = s.split(k).join("••••");
  return s;
}

// --- Account and trial state ---
// trial: { total, used, remaining } from /api/state and from each mission the server makes (T106).
let serverTrialInfo = null;
// What the last mission of each scenario was made with: "trial" | "byok" | "builtin…" (T106/T107).
const lastAiSourceByScenario = {};

function parseTrialInfo(raw) {
  if (!raw || typeof raw !== "object") return null;
  const total = Number(raw.total);
  const used = Number(raw.used);
  let remaining = Number(raw.remaining);
  if (!Number.isFinite(total) || total < 0) return null;
  if (!Number.isFinite(remaining)) remaining = Number.isFinite(used) ? total - used : NaN;
  if (!Number.isFinite(remaining)) return null;
  remaining = Math.max(0, Math.min(total, Math.floor(remaining)));
  // unknown: the server could not read the count (database down, T106 review); not "used up".
  return { total: Math.floor(total), used: Number.isFinite(used) ? Math.floor(used) : total - remaining, remaining, unknown: raw.unknown === true };
}

function applyTrialInfo(raw) {
  const info = parseTrialInfo(raw);
  if (!info) return;
  serverTrialInfo = info;
  renderAiTrialStatus();
}

// /api/state's loginRequired (T106): true online without an account.
let serverLoginRequired = false;

function isOnlineGuest() {
  if (location.protocol === "file:") return false;
  if (serverLoginRequired) return true;
  if (!window.AuthClient) return false;
  const st = window.AuthClient.getState();
  return !!st.onlineMode && !st.authenticated;
}

function isOnlineSignedIn() {
  if (location.protocol === "file:" || !window.AuthClient) return false;
  const st = window.AuthClient.getState();
  return !!st.onlineMode && !!st.authenticated;
}

// Short names for status lines; the select shows the longer ai_key_provider_* labels.
const AI_KEY_PROVIDER_NAMES = { gemini: "Gemini", claude: "Claude", openai: "OpenAI", deepseek: "DeepSeek" };

function aiKeyProviderLabel(provider) {
  return AI_KEY_PROVIDER_NAMES[provider] || "";
}

// The same words in the profile, the settings account and next to "미션이 생성되었습니다" (T131):
// "유저 AI 연결됨" while the player's key is kept, else "높은 성능 AI 미션 체험 잔여 횟수 2/3", or that
// the count cannot be read now (trial.unknown is not 0 left). "" when nothing applies (the local build,
// a guest, a server without its own AI).
function getAiTrialStatusText() {
  if (!isAiKeyModeAvailable()) return "";
  if (getActiveAiKey()) return t("ai_trial_using_key");
  if (!isOnlineSignedIn() || !serverTrialInfo) return "";
  if (serverTrialInfo.unknown) return t("ai_trial_unknown");
  return t("ai_trial_remaining", { remaining: serverTrialInfo.remaining, total: serverTrialInfo.total });
}

// "key" | "used-up" | "unknown" | "left" | "" for the status text above, to colour it.
function getAiTrialStatusKind() {
  if (!getAiTrialStatusText()) return "";
  if (getActiveAiKey()) return "key";
  if (serverTrialInfo.unknown) return "unknown";
  return serverTrialInfo.remaining <= 0 ? "used-up" : "left";
}

function renderAiTrialStatus() {
  renderAccountAiStatus();
  renderMissionAiSource();
}

// The profile dialog and the settings account box: the status line, and while the trial is what makes
// AI missions, the note that low-performance AI takes over once it is used up.
function renderAccountAiStatus() {
  const text = getAiTrialStatusText();
  const kind = getAiTrialStatusKind();
  for (const prefix of ["profile", "settings"]) {
    const box = document.getElementById(`${prefix}AiStatus`);
    if (!box) continue;
    box.hidden = !text;
    const line = document.getElementById(`${prefix}AiStatusText`);
    if (line) {
      line.textContent = text;
      line.dataset.kind = kind;
    }
    const note = document.getElementById(`${prefix}AiStatusNote`);
    if (note) {
      note.hidden = !text || kind === "key";
      note.textContent = note.hidden ? "" : t("ai_trial_exhausted_note");
    }
  }
}

// What actually made the mission, from the server's aiSource, not from the setting (T131): the trial
// and the player's key are high-performance AI; every builtin_* (no AI chosen, trial used up, an AI call
// that failed) is low-performance AI. "high" | "low" | "" (the local build's own AI, names added later).
function aiSourceTier(source) {
  const s = String(source || "").toLowerCase();
  if (s === "trial" || s === "byok") return "high";
  if (s.startsWith("builtin")) return "low";
  return "";
}

function aiSourceLabel(source) {
  const tier = aiSourceTier(source);
  return tier ? t(`ai_source_${tier}`) : "";
}

// Two chips next to "미션이 생성되었습니다": what made the mission, and the key or trial status.
function renderMissionAiSource() {
  const el = document.getElementById("missionAiSource");
  if (!el) return;
  const source = typeof activeScenarioId !== "undefined" ? lastAiSourceByScenario[activeScenarioId] : "";
  const tier = isAiKeyModeAvailable() ? aiSourceTier(source) : "";
  el.hidden = !tier;
  const chipSource = document.getElementById("missionAiChipSource");
  if (chipSource) {
    chipSource.textContent = tier ? t(`ai_source_${tier}`) : "";
    chipSource.dataset.tier = tier;
  }
  const chipStatus = document.getElementById("missionAiChipStatus");
  if (chipStatus) {
    // Online quality "낮음" sends no key (T131), so "유저 AI 연결됨" beside "낮은 성능 AI" would only confuse (T140 기록만 1).
    const keyUnused = typeof isOnlineNoAiQuality === "function" && isOnlineNoAiQuality() && !!getActiveAiKey();
    const text = tier && !keyUnused ? getAiTrialStatusText() : "";
    chipStatus.hidden = !text;
    chipStatus.textContent = text;
    chipStatus.dataset.kind = text ? getAiTrialStatusKind() : "";
  }
}

// Reason codes the server gives when the player's own key could not make the mission (T107).
const AI_KEY_PROBLEM_KEYS = {
  invalid_key: "ai_key_check_invalid_key",
  quota: "ai_key_check_quota",
  model_missing: "ai_key_check_model_missing",
  network: "ai_key_check_network",
  error: "ai_key_check_error"
};

// T107: an own-key failure comes as aiSource builtin_byok_<reason> (invalid_key, quota, model_missing)
// or builtin_ai_failed, with aiSourceReason (invalid_key | quota | model_missing | network | error)
// set only when the player's own key failed. "" when this was not an own-key failure.
function getKeyFailureReason(data) {
  if (!data || typeof data !== "object") return "";
  const source = typeof data.aiSource === "string" ? data.aiSource.trim().toLowerCase() : "";
  if (!source.startsWith("builtin")) return "";
  const reason = typeof data.aiSourceReason === "string" ? data.aiSourceReason.trim().toLowerCase() : "";
  if (reason) return reason;
  if (source.startsWith("builtin_byok_")) return source.slice("builtin_byok_".length) || "error";
  if (source.startsWith("builtin_byok")) return "error";
  return "";
}

// After the server made a mission: keep its trial count and say what made it.
// Returns what the caller should still tell the player: "trial_used" | "key_failed" | "".
function noteMissionAiResult(scId, data) {
  if (!data || typeof data !== "object") return "";
  if (data.trial) applyTrialInfo(data.trial);
  const source = typeof data.aiSource === "string" ? data.aiSource.trim().toLowerCase() : "";
  if (!source) return "";
  if (scId) lastAiSourceByScenario[scId] = source;
  renderMissionAiSource();
  if (!source.startsWith("builtin")) return "";
  if (source === "builtin_trial_used") return "trial_used";
  if (getKeyFailureReason(data)) return "key_failed";
  return "";
}

function describeKeyFailure(data) {
  const reason = getKeyFailureReason(data);
  const reasonText = AI_KEY_PROBLEM_KEYS[reason] ? t(AI_KEY_PROBLEM_KEYS[reason]) : t("ai_key_check_unknown");
  return t("ai_key_failed_builtin", { reason: reasonText });
}

// Tells the player what the server's answer means for the trial and key, once the mission is made.
function announceMissionAiResult(scId, data) {
  const outcome = noteMissionAiResult(scId, data);
  if (outcome === "trial_used") {
    if (!isTrialPromptDismissed()) openTrialUsedModal("after");
  } else if (outcome === "key_failed") {
    showInfo(t("info_title"), scrubAiKey(describeKeyFailure(data)));
  } else if (data && data.aiSource === "trial" && serverTrialInfo && !serverTrialInfo.unknown && serverTrialInfo.remaining <= 0) {
    toast(t("ai_trial_last_used"));
  }
}

// --- Sign-in gate (online) ---
function isLoginRequiredReply(res, data) {
  return !!res && res.status === 401 && !!data && data.error === "login_required";
}

// The server could not reach the sign-in service to check who this is (T114: 503 auth_unavailable).
// Nothing is wrong with the sign-in: the session and the key stay, and the player is asked to try
// again shortly instead of being shown a raw error.
function isAuthUnavailableReply(res, data) {
  return !!res && res.status === 503 && !!data && data.error === "auth_unavailable";
}

// The text for a failed reply: the sign-in server note for auth_unavailable, else the server's error.
function serverReplyErrorText(res, data, fallback) {
  if (isAuthUnavailableReply(res, data)) return t("auth_unavailable_text");
  return (data && data.error) || fallback;
}

// For calls the page makes on its own (lists, state): one note now and then, not one per call.
const AUTH_UNAVAILABLE_NOTE_GAP_MS = 10000;
let lastAuthUnavailableNoteAt = 0;
function noteAuthUnavailable() {
  const now = Date.now();
  if (now - lastAuthUnavailableNoteAt < AUTH_UNAVAILABLE_NOTE_GAP_MS) return;
  lastAuthUnavailableNoteAt = now;
  toast(t("auth_unavailable_text"));
}

// For a reply whose body has not been read: notes auth_unavailable. true when it was that.
async function noteIfAuthUnavailable(res) {
  if (!res || res.status !== 503) return false;
  let data = null;
  try { data = await res.json(); } catch {}
  if (!isAuthUnavailableReply(res, data)) return false;
  noteAuthUnavailable();
  return true;
}

function showLoginRequiredModal() {
  const modal = document.getElementById("modalLoginRequired");
  if (modal) modal.hidden = false;
  // The server says this browser has no account (an expired sign-in, a sign-out elsewhere): ask the
  // auth state again, so a key kept for the old account is dropped (T110).
  if (window.AuthClient && typeof window.AuthClient.refreshMe === "function") {
    try { window.AuthClient.refreshMe(); } catch {}
  }
}

// The server answered 401 login_required, or a guest tried to play online. A signed-in player whose
// access token only ran out gets it refreshed (T112) and is asked to press again; anyone else gets
// the sign-in note.
function openLoginRequiredModal() {
  const auth = window.AuthClient;
  if (!auth || typeof auth.recoverSession !== "function" || !auth.getState().authenticated) {
    showLoginRequiredModal();
    return Promise.resolve(false);
  }
  return auth.recoverSession().then(ok => {
    if (ok) {
      toast(t("auth_refreshed_retry"));
      return true;
    }
    showLoginRequiredModal();
    return false;
  }, () => { showLoginRequiredModal(); return false; });
}

// True when the player may go on; otherwise the sign-in note is shown.
// A sign-in the server could not check yet (authPending, T114) is not a guest: no sign-in note, the
// player is told to try again and the check is asked once more.
// Also while a token from another tab is being checked (T117): the account, and so the key to send,
// is not known yet, and a mission made meanwhile would spend a trial instead of the player's key.
function ensureSignedInForOnlinePlay() {
  const st = window.AuthClient ? window.AuthClient.getState() : null;
  const online = location.protocol !== "file:" && !!(st && st.onlineMode);
  if (!isOnlineGuest() && !(online && st.authPending)) return true;
  if (st && st.authPending && !serverLoginRequired) {
    noteAuthUnavailable();
    try { window.AuthClient.refreshMe(); } catch {}
    return false;
  }
  openLoginRequiredModal();
  return false;
}

// --- Trial used up ---
// "Continue without AI" is remembered for this tab and this account only.
function isTrialPromptDismissed() {
  enforceAiKeyOwner();
  const account = getAiKeyAccount();
  if (!account || account === "unknown") return false;
  const entry = readOwnerEntry(aiKeyStorages().session, AI_TRIAL_PROMPT_DISMISSED_KEY);
  return !!entry && entry.owner === account;
}

function dismissTrialPrompt() {
  const owner = getAiKeyAccount();
  if (!owner || owner === "unknown") return;
  try { window.sessionStorage.setItem(AI_TRIAL_PROMPT_DISMISSED_KEY, JSON.stringify({ owner })); } catch {}
}

let trialUsedResolve = null;

// mode "before": asked before making a mission (resolves "key" | "continue" | "cancel").
// mode "after": the mission was already made with the built-in script.
function openTrialUsedModal(mode = "before") {
  const modal = document.getElementById("modalTrialUsed");
  if (!modal) return Promise.resolve("continue");
  const total = serverTrialInfo ? serverTrialInfo.total : 3;
  const text = document.getElementById("trialUsedText");
  if (text) text.textContent = t(mode === "after" ? "ai_trial_used_text_after" : "ai_trial_used_text", { total });
  const title = document.getElementById("trialUsedTitle");
  if (title) title.textContent = t("ai_trial_used_title", { total });
  const cont = document.getElementById("btnTrialUsedContinue");
  if (cont) cont.textContent = t(mode === "after" ? "btn_ok" : "ai_trial_btn_continue");
  const cancel = document.getElementById("btnTrialUsedCancel");
  if (cancel) cancel.hidden = mode === "after";
  modal.hidden = false;
  if (trialUsedResolve) trialUsedResolve("cancel");
  return new Promise(resolve => { trialUsedResolve = resolve; });
}

function closeTrialUsedModal(answer) {
  const modal = document.getElementById("modalTrialUsed");
  if (modal) modal.hidden = true;
  if (answer === "continue") dismissTrialPrompt();
  const resolve = trialUsedResolve;
  trialUsedResolve = null;
  if (answer === "key") openAiKeySettings();
  if (resolve) resolve(answer);
}

// Before a mission is made online: true to go on (with AI, or knowingly without it).
async function confirmAiForNextMission() {
  // A token about to run out is refreshed before the mission request goes (T112).
  if (window.AuthClient && typeof window.AuthClient.ensureFresh === "function") {
    try { await window.AuthClient.ensureFresh(); } catch {}
  }
  if (!isOnlineSignedIn() || getActiveAiKey()) return true;
  // "낮음" makes the mission without AI anyway (T131): nothing to ask.
  if (isOnlineNoAiQuality()) return true;
  // A count the server could not read is not a used-up trial: nothing to ask.
  if (!serverTrialInfo || serverTrialInfo.unknown || serverTrialInfo.remaining > 0) return true;
  if (isTrialPromptDismissed()) return true;
  const answer = await openTrialUsedModal("before");
  return answer === "continue";
}

// --- Settings: own key ---
function openAiKeySettings() {
  openSettingsModal();
  const field = document.getElementById("fieldByok");
  if (field && !field.hidden) {
    try { field.scrollIntoView({ block: "start", behavior: "smooth" }); } catch {}
    const input = document.getElementById("cfgByokKey");
    if (input) setTimeout(() => { try { input.focus(); } catch {} }, 60);
  }
}

function setByokCheckResult(text, kind = "") {
  const el = document.getElementById("byokCheckResult");
  if (!el) return;
  el.textContent = text || "";
  el.hidden = !text;
  el.dataset.kind = kind;
}

function setByokKeyVisible(visible) {
  const input = document.getElementById("cfgByokKey");
  const btn = document.getElementById("btnByokShow");
  if (input) input.type = visible ? "text" : "password";
  if (btn) {
    btn.textContent = t(visible ? "ai_key_hide" : "ai_key_show");
    btn.setAttribute("aria-pressed", visible ? "true" : "false");
  }
}

function getSelectedByokProvider() {
  const sel = document.getElementById("cfgByokProvider");
  return normalizeAiKeyProvider(sel && sel.value) || AI_KEY_PROVIDERS[0];
}

function syncByokProviderHelp() {
  const provider = getSelectedByokProvider();
  const info = AI_KEY_PROVIDER_INFO[provider];
  const help = document.getElementById("byokProviderHelp");
  if (help) help.textContent = t(`ai_key_help_${provider}`);
  const link = document.getElementById("byokKeyLink");
  if (link) {
    link.href = info.url;
    link.textContent = t("ai_key_get_link", { provider: aiKeyProviderLabel(provider) });
  }
  const input = document.getElementById("cfgByokKey");
  if (input) input.placeholder = info.placeholder;
}

function syncByokRememberHint() {
  const chk = document.getElementById("chkByokRemember");
  const hint = document.getElementById("byokStorageHint");
  if (hint) hint.textContent = t(chk && chk.checked ? "ai_key_storage_device" : "ai_key_storage_tab");
}

// Fills the key section from what this browser holds. Shown only online.
function syncByokField() {
  const field = document.getElementById("fieldByok");
  if (!field) return;
  const show = isAiKeySectionAvailable();
  field.hidden = !show;
  if (!show) return;
  const saved = loadAiKey();
  const sel = document.getElementById("cfgByokProvider");
  if (sel) sel.value = saved ? saved.provider : AI_KEY_PROVIDERS[0];
  const input = document.getElementById("cfgByokKey");
  if (input) input.value = saved ? saved.key : "";
  const chk = document.getElementById("chkByokRemember");
  if (chk) chk.checked = !!(saved && saved.remember);
  const clearBtn = document.getElementById("btnByokClear");
  if (clearBtn) clearBtn.disabled = !saved;
  setByokKeyVisible(false);
  setByokCheckResult("");
  syncByokProviderHelp();
  syncByokRememberHint();
  renderAiTrialStatus();
}

// Rewrites the section's built-in-code texts in the current language, keeping what was typed.
function syncByokTexts() {
  const field = document.getElementById("fieldByok");
  if (field && !field.hidden) {
    syncByokProviderHelp();
    syncByokRememberHint();
    const input = document.getElementById("cfgByokKey");
    setByokKeyVisible(!!input && input.type === "text");
  }
  renderAiTrialStatus();
}

// What the key section holds right now: { provider, key } (key "" when empty), or { error }.
function readByokForm() {
  const provider = getSelectedByokProvider();
  const input = document.getElementById("cfgByokKey");
  const key = String((input && input.value) || "").trim();
  if (!key) return { provider, key: "" };
  if (!isPlausibleAiKey(key)) return { provider, key, error: t("ai_key_bad_format") };
  return { provider, key };
}

// Saves the section on "save". false (and a note in the section) when the key cannot be kept.
function saveByokFromForm() {
  const field = document.getElementById("fieldByok");
  if (!field || field.hidden) return true;
  const form = readByokForm();
  if (form.error) {
    setByokCheckResult(form.error, "error");
    return false;
  }
  if (!form.key) {
    clearAiKey();
  } else {
    const chk = document.getElementById("chkByokRemember");
    if (!saveAiKey(form.provider, form.key, !!(chk && chk.checked))) {
      setByokCheckResult(t("ai_key_store_fail"), "error");
      return false;
    }
  }
  renderAiTrialStatus();
  return true;
}

function onByokClear() {
  clearAiKey();
  const input = document.getElementById("cfgByokKey");
  if (input) input.value = "";
  const chk = document.getElementById("chkByokRemember");
  if (chk) chk.checked = false;
  const clearBtn = document.getElementById("btnByokClear");
  if (clearBtn) clearBtn.disabled = true;
  setByokKeyVisible(false);
  syncByokRememberHint();
  setByokCheckResult(t("ai_key_cleared"), "ok");
  renderAiTrialStatus();
}

// Asks the server to make one tiny call with the key in the form (T107). The key goes only in headers.
async function checkAiKeyConnection(provider, key) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), AI_KEY_CHECK_TIMEOUT_MS) : null;
  try {
    const res = await fetch(AI_KEY_CHECK_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...getAuthRequestHeaders(), ...buildAiKeyHeaders(provider, key) },
      body: "{}",
      signal: controller ? controller.signal : undefined
    });
    let data = null;
    try { data = await res.json(); } catch {}
    if (isLoginRequiredReply(res, data)) return { result: "login_required" };
    if (isAuthUnavailableReply(res, data)) return { result: "auth_unavailable" };
    if (res.status === 404 || res.status === 405) return { result: "not_ready" };
    const result = data && typeof data.result === "string" ? data.result.toLowerCase() : "";
    if (data && data.ok && (!result || result === "ok")) return { result: "ok", model: data.model || "" };
    if (result) return { result };
    return { result: "unknown" };
  } catch (err) {
    return { result: err && err.name === "AbortError" ? "timeout" : "network_client" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const AI_KEY_CHECK_MESSAGES = {
  ok: ["ai_key_check_ok", "ok"],
  invalid_key: ["ai_key_check_invalid_key", "error"],
  quota: ["ai_key_check_quota", "error"],
  model_missing: ["ai_key_check_model_missing", "error"],
  network: ["ai_key_check_network", "error"],
  error: ["ai_key_check_error", "error"],
  missing_key: ["ai_key_empty", "error"],
  too_many: ["ai_key_check_too_many", "warn"],
  network_client: ["ai_key_check_network_client", "error"],
  timeout: ["ai_key_check_timeout", "error"],
  login_required: ["ai_key_check_login", "error"],
  auth_unavailable: ["auth_unavailable_text", "warn"],
  not_ready: ["ai_key_check_not_ready", "warn"],
  unknown: ["ai_key_check_unknown", "error"]
};

async function onByokCheck() {
  const form = readByokForm();
  if (form.error) { setByokCheckResult(form.error, "error"); return; }
  if (!form.key) { setByokCheckResult(t("ai_key_empty"), "error"); return; }
  const btn = document.getElementById("btnByokCheck");
  if (btn) btn.disabled = true;
  setByokCheckResult(t("ai_key_checking"), "busy");
  try {
    const out = await checkAiKeyConnection(form.provider, form.key);
    const [msgKey, kind] = AI_KEY_CHECK_MESSAGES[out.result] || AI_KEY_CHECK_MESSAGES.unknown;
    setByokCheckResult(scrubAiKey(t(msgKey, { provider: aiKeyProviderLabel(form.provider) }), form.key), kind);
  } finally {
    if (btn) btn.disabled = false;
  }
}

// Every time this page learns who is signed in (start-up, sign-in, sign-out, an expired sign-in found
// by refreshMe, a change in another tab): drop what belongs to another account and redraw (T110).
function onAiKeyAccountChange() {
  enforceAiKeyOwner();
  renderAiTrialStatus();
  const modal = document.getElementById("modalSettings");
  if (modal && !modal.hidden) {
    syncByokField();
    syncAiQualityField();
  }
}

// Asks the server again who is signed in when the player comes back to the tab, at most once a
// minute, so an expired sign-in is noticed before the key is sent with it.
const AI_KEY_RECHECK_MS = 60000;
let aiKeyLastRecheck = 0;
function recheckAccountOnReturn() {
  if (document.visibilityState && document.visibilityState !== "visible") return;
  if (!window.AuthClient || !isAiKeyModeAvailable()) return;
  const now = Date.now();
  if (now - aiKeyLastRecheck < AI_KEY_RECHECK_MS) return;
  aiKeyLastRecheck = now;
  try { window.AuthClient.refreshMe(); } catch {}
}

function initAiKeyUi() {
  if (window.AuthClient && typeof window.AuthClient.onChange === "function") {
    window.AuthClient.onChange(onAiKeyAccountChange);
    // Supabase refused the refresh token: the player is a guest now and is told why (T112).
    if (typeof window.AuthClient.onSessionExpired === "function") {
      window.AuthClient.onSessionExpired(() => showInfo(t("auth_session_expired_title"), t("auth_session_expired_text")));
    }
  }
  if (typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", recheckAccountOnReturn);
  }
  const sel = document.getElementById("cfgByokProvider");
  if (sel) sel.addEventListener("change", () => { syncByokProviderHelp(); setByokCheckResult(""); });
  const show = document.getElementById("btnByokShow");
  if (show) show.addEventListener("click", () => {
    const input = document.getElementById("cfgByokKey");
    setByokKeyVisible(!!input && input.type === "password");
  });
  const chk = document.getElementById("chkByokRemember");
  if (chk) chk.addEventListener("change", syncByokRememberHint);
  const check = document.getElementById("btnByokCheck");
  if (check) check.addEventListener("click", onByokCheck);
  const clear = document.getElementById("btnByokClear");
  if (clear) clear.addEventListener("click", onByokClear);
  const input = document.getElementById("cfgByokKey");
  if (input) input.addEventListener("input", () => setByokCheckResult(""));

  const btnKey = document.getElementById("btnTrialUsedKey");
  if (btnKey) btnKey.addEventListener("click", () => closeTrialUsedModal("key"));
  const btnCont = document.getElementById("btnTrialUsedContinue");
  if (btnCont) btnCont.addEventListener("click", () => closeTrialUsedModal("continue"));
  const btnCancel = document.getElementById("btnTrialUsedCancel");
  if (btnCancel) btnCancel.addEventListener("click", () => closeTrialUsedModal("cancel"));

  const btnLogin = document.getElementById("btnLoginRequiredLogin");
  if (btnLogin) btnLogin.addEventListener("click", () => {
    document.getElementById("modalLoginRequired").hidden = true;
    startLogin();
  });
  const btnLoginClose = document.getElementById("btnLoginRequiredClose");
  if (btnLoginClose) btnLoginClose.addEventListener("click", () => {
    document.getElementById("modalLoginRequired").hidden = true;
  });
}
