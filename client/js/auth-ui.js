// Account UI: online mode, avatar and profile, sign-in and sign-out, refresh after a sign-in change.
// Part of the client split from app.js (T066); all page scripts share one global scope.

// ============================================================
// Auth & Account Profile UI (Section 5: Google OAuth / Local Test Account)
// ============================================================
function syncOnlineModeUi(isOnline) {
  const online = !!isOnline;
  const exitSlot = document.getElementById("menuSlotExit");
  if (exitSlot) exitSlot.hidden = online;
  const fieldInstall = document.getElementById("fieldInstallDir");
  if (fieldInstall) fieldInstall.hidden = online;
  const fieldReplays = document.getElementById("fieldReplaysDir");
  if (fieldReplays) fieldReplays.hidden = online;
  const cfgMapsInput = document.getElementById("cfgMapsDir");
  if (cfgMapsInput) cfgMapsInput.hidden = online;
  syncMapsSettingsExtras();
}

// Renders a profile photo (e.g. Google avatar) or the name's initial into an avatar element.
// Built with DOM APIs (no innerHTML); falls back to the initial if the image fails to load.
function setAvatarContent(el, avatarUrl, name) {
  const initial = String(name || "").trim().charAt(0).toUpperCase() || "C";
  el.textContent = "";
  if (!avatarUrl) {
    el.textContent = initial;
    return;
  }
  const img = document.createElement("img");
  img.alt = "";
  img.referrerPolicy = "no-referrer"; // Google profile photos may reject requests carrying a foreign Referer
  img.addEventListener("error", () => { el.textContent = initial; }, { once: true });
  img.src = avatarUrl;
  el.appendChild(img);
}

// Signed-in: profile photo (or initial). Guest: generic person silhouette.
function renderPlayerAvatar(el, user) {
  if (!el) return;
  if (user && user.authenticated) {
    setAvatarContent(el, user.avatarUrl, user.displayName || user.email || "Commander");
    return;
  }
  el.textContent = "";
  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(svgNs, "use");
  use.setAttribute("href", "#guestSilhouette");
  svg.appendChild(use);
  el.appendChild(svg);
}

function renderProfileModal(state) {
  const user = state?.user || null;
  const authed = !!user?.authenticated;
  const name = authed ? (user.displayName || user.email || "Commander") : "Guest";
  renderPlayerAvatar(document.getElementById("profileAvatarLg"), authed ? user : null);
  document.getElementById("profileName").textContent = name;
  document.getElementById("profileEmail").textContent = authed ? (user.email || "") : "";
  document.getElementById("profileGuestBox").hidden = authed;
  document.getElementById("btnProfileLogout").hidden = !authed;
  document.getElementById("profileAvatarLg").classList.toggle("signed-in", authed);
  if (typeof renderAccountAiStatus === "function") renderAccountAiStatus();
}

function openProfileModal() {
  if (!window.AuthClient || location.protocol === "file:") return;
  renderProfileModal(window.AuthClient.getState());
  document.getElementById("modalProfile").hidden = false;
}

function syncAuthUi(state) {
  syncOnlineModeUi(state?.onlineMode);
  const user = state?.user || null;
  const authed = !!user?.authenticated;
  const name = authed ? (user.displayName || user.email || "Commander") : "";

  // Top-right avatar: always shows whether you are signed in or playing as Guest.
  const btnTopProfile = document.getElementById("btnTopProfile");
  if (btnTopProfile) {
    renderPlayerAvatar(document.getElementById("topProfileAvatar"), authed ? user : null);
    btnTopProfile.classList.toggle("signed-in", authed);
    btnTopProfile.title = authed ? (user.email ? `${name} (${user.email})` : name) : "Guest";
    btnTopProfile.setAttribute("aria-label", `${t("profile_title")}: ${authed ? name : "Guest"}`);
  }
  if (!document.getElementById("modalProfile").hidden) renderProfileModal(state);

  // Auth is unavailable when the page is opened as a plain file (no server).
  const authAvailable = location.protocol !== "file:";

  // Splash: "로그인해서 시작하기" for guests; a signed-in note once logged in.
  const splashLoginRow = document.getElementById("splashLoginRow");
  const splashSignedIn = document.getElementById("splashSignedIn");
  if (splashLoginRow) splashLoginRow.hidden = !authAvailable || authed;
  if (splashSignedIn) {
    splashSignedIn.hidden = !authed;
    splashSignedIn.textContent = authed ? t("splash_signed_in", { name }) : "";
  }

  // Settings > 계정: Guest + Google button, or a compact profile with sign-out.
  const accField = document.getElementById("settingsAccountField");
  const accGuest = document.getElementById("settingsAccountGuest");
  const accUser = document.getElementById("settingsAccountUser");
  if (accField) accField.hidden = !authAvailable;
  if (accGuest) accGuest.hidden = authed;
  if (accUser) accUser.hidden = !authed;
  if (authed) {
    const sAvatar = document.getElementById("settingsAccAvatar");
    const sName = document.getElementById("settingsAccName");
    const sEmail = document.getElementById("settingsAccEmail");
    if (sAvatar) setAvatarContent(sAvatar, user.avatarUrl, name);
    if (sName) sName.textContent = name;
    if (sEmail) sEmail.textContent = user.email || "";
  }
  if (typeof renderAccountAiStatus === "function") renderAccountAiStatus();
}

const ENTER_MENU_AFTER_LOGIN_KEY = "sc_infinity_enter_menu_after_login";
let enterMenuAfterDevLogin = false;

// Google OAuth when Supabase is configured; otherwise the local test-account modal.
function startLogin({ enterMenuAfter = false } = {}) {
  if (!window.AuthClient || location.protocol === "file:") return;
  const state = window.AuthClient.getState();
  if (state.supabaseEnabled) {
    try {
      if (enterMenuAfter) sessionStorage.setItem(ENTER_MENU_AFTER_LOGIN_KEY, "1");
      else sessionStorage.removeItem(ENTER_MENU_AFTER_LOGIN_KEY);
    } catch {}
    const res = window.AuthClient.loginWithGoogle();
    if (res && !res.ok && res.error) toast(res.error);
    return;
  }
  enterMenuAfterDevLogin = enterMenuAfter;
  openLoginModal();
}

// Sign-out asks first (T131): "아니요" changes nothing, the player's key included.
let logoutConfirmResolve = null;

function confirmSignOut() {
  const modal = document.getElementById("modalLogoutConfirm");
  if (!modal) return signOut();
  if (logoutConfirmResolve) logoutConfirmResolve(false);
  modal.hidden = false;
  const no = document.getElementById("btnLogoutNo");
  if (no && typeof no.focus === "function") { try { no.focus(); } catch {} }
  return new Promise(resolve => { logoutConfirmResolve = resolve; }).then(yes => (yes ? signOut().then(() => true) : false));
}

function closeLogoutConfirm(yes) {
  const modal = document.getElementById("modalLogoutConfirm");
  if (modal) modal.hidden = true;
  const resolve = logoutConfirmResolve;
  logoutConfirmResolve = null;
  if (resolve) resolve(!!yes);
}

async function signOut() {
  // The player's own key goes with the account that used it: whoever signs in next on this
  // browser starts without it (T108).
  clearAiKey();
  await window.AuthClient.logout();
  await refreshAfterAuthChange();
  toast(currentLang === "en" ? "Signed out." : "로그아웃되었습니다.");
}

function openLoginModal() {
  const state = window.AuthClient.getState();
  const googleSec = document.getElementById("loginGoogleSection");
  const devSec = document.getElementById("loginDevSection");
  if (googleSec) googleSec.hidden = !state.supabaseEnabled;
  if (devSec) devSec.hidden = !state.devAuthEnabled;
  document.getElementById("modalLogin").hidden = false;
  const nickInput = document.getElementById("inputDevLoginName");
  if (nickInput && !devSec?.hidden) setTimeout(() => nickInput.focus(), 40);
}

async function refreshAfterAuthChange() {
  serverScenarioStateCache.clear();
  progressMap = {};
  raceMap = {};
  campaignCfgMap = {};
  saveProgressMap(progressMap);
  saveRaceMap(raceMap);
  saveCampaignCfgMap(campaignCfgMap);
  await syncServerScenariosSummary(true);
  await refreshAiQuotaFromServer();
  if (activeScreen === "select") renderScenarioSelect();
}

// The signed-in account's AI missions for today (T163 5), after a sign-in change.
async function refreshAiQuotaFromServer() {
  serverAiQuota = null;
  if (location.protocol === "file:") { renderAiStatus(); return; }
  try {
    const res = await fetch("/api/state", { headers: getAuthRequestHeaders() });
    const data = res.ok ? await res.json() : null;
    if (!res.ok) await noteIfAuthUnavailable(res);
    if (data && data.ok) {
      serverAiQuota = parseServerAiQuota(data.ai && data.ai.serverAi);
      serverLoginRequired = data.loginRequired === true;
    }
  } catch {}
  renderAiStatus();
}
