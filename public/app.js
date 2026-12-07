import { XyOfflineEngine, MAX_MEDIA_BYTES } from "./offlineEngine.js";
import { icons } from "./icons.js";

const $ = (sel, root = document) => root.querySelector(sel);

function hydrateIcons(root = document) {
  root.querySelectorAll("[data-ico]").forEach((el) => {
    const fn = icons[el.dataset.ico];
    if (fn) el.innerHTML = fn(Number(el.dataset.size || 18));
  });
}
hydrateIcons();

const msgContextMenu = $("#msgContextMenu");

const toastRegion = $("#toastRegion");
const experienceOverlay = $("#experienceOverlay");
const groupListEl = $("#groupList");
const dmListEl = $("#dmList");
const invitesSection = $("#invitesSection");
const invitesList = $("#invitesList");
const inviteBadge = $("#inviteBadge");
const messagesWrap = $("#messagesWrap");
const feedsWrap = $("#feedsWrap");
const peopleWrap = $("#peopleWrap");
const syncWrap = $("#syncWrap");
const settingsWrap = $("#settingsWrap");
const composerWrap = $("#composerWrap");
const activeAvatar = $("#activeAvatar");
const activeTitle = $("#activeTitle");
const activeSubtitle = $("#activeSubtitle");
const messageInput = $("#messageInput");
const composerForm = $("#composerForm");
const searchInput = $("#searchInput");
const globalSearchBtn = $("#globalSearchBtn");
const modeSelect = $("#modeSelect");
const signalDot = $("#signalDot");
const signalLabel = $("#signalLabel");
const modeBanner = $("#modeBanner");
const announcementBanner = $("#announcementBanner");
const pinnedBanner = $("#pinnedBanner");
const convSearchBar = $("#convSearchBar");
const convSearchInput = $("#convSearchInput");
const convSearchBtn = $("#convSearchBtn");
const convSearchCloseBtn = $("#convSearchCloseBtn");
const convMenuBtn = $("#convMenuBtn");
const typingIndicator = $("#typingIndicator");
const replyPreviewBar = $("#replyPreviewBar");
const attachmentPreviewBar = $("#attachmentPreviewBar");
const themeToggle = $("#themeToggle");
const notifBtn = $("#notifBtn");
const notifBadge = $("#notifBadge");
const sidebar = $("#sidebar");
const mobileMenuBtn = $("#mobileMenuBtn");
const menuBackBtn = $("#menuBackBtn");
const headerBackBtn = $("#headerBackBtn");
const attachBtn = $("#attachBtn");
const cameraBtn = $("#cameraBtn");
const voiceBtn = $("#voiceBtn");
const mediaFileInput = $("#mediaFileInput");
const offlineBehaviorBar = $("#offlineBehaviorBar");
const optSendDirect = $("#optSendDirect");
const optQueueLater = $("#optQueueLater");
const voiceRecBar = $("#voiceRecBar");
const voiceTimer = $("#voiceTimer");
const voiceStopBtn = $("#voiceStopBtn");
const voiceCancelBtn = $("#voiceCancelBtn");
const newGroupBtn = $("#newGroupBtn");
const joinCodeBtn = $("#joinCodeBtn");
const newDmBtn = $("#newDmBtn");
const renamePeerBtn = $("#renamePeerBtn");
const groupInfoBtn = $("#groupInfoBtn");
const inviteMemberBtn = $("#inviteMemberBtn");
const openProfileBtn = $("#openProfileBtn");
const logoutBtn = $("#logoutBtn");
const userAvatar = $("#userAvatar");
const userNameDisplay = $("#userNameDisplay");
const userHandleDisplay = $("#userHandleDisplay");
const appModal = $("#appModal");
const appModalCard = $("#appModalCard");

const feedTextInput = $("#feedTextInput");
const feedCategorySelect = $("#feedCategorySelect");
const feedMediaBtn = $("#feedMediaBtn");
const feedFileInput = $("#feedFileInput");
const feedMediaLabel = $("#feedMediaLabel");
const postFeedBtn = $("#postFeedBtn");
const feedsListEl = $("#feedsList");
const peopleSearchInput = $("#peopleSearchInput");
const peopleListEl = $("#peopleList");

const KNOWN_ACCOUNTS_KEY = "xy_chat_known_accounts";
let screenMode = "landing";
let activeTab = "chats";
let conversations = [];
let activeConvId = null;
let loadedAttachments = new Set();
let pendingFeedMedia = null;
let pendingAttachment = null;
let pendingReplyTo = null;
let activeFeedCategory = "All";
let convSearchQuery = "";
let mediaRecorder = null;
let voiceChunks = [];
let voiceInterval = null;
let voiceSeconds = 0;
let deferredInstallPrompt = null;
let typingTimer = null;

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const btn = $("#installAppBtn");
  if (btn) btn.classList.remove("hidden");
});

function showToast(msg, type = "info") {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  toastRegion.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

async function sha256Hex(str) {
  if (crypto?.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(str || "")));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return "";
}

function getKnownAccounts() {
  try { return JSON.parse(localStorage.getItem(KNOWN_ACCOUNTS_KEY) || "{}"); } catch { return {}; }
}

async function rememberKnownAccount(user, rawPassword = "") {
  if (!user?.username) return;
  const map = getKnownAccounts();
  const prev = map[user.username] || {};
  const passwordHash = rawPassword ? await sha256Hex(rawPassword) : (prev.passwordHash || "");
  map[user.username] = { ...user, passwordHash };
  localStorage.setItem(KNOWN_ACCOUNTS_KEY, JSON.stringify(map));
}

function escapeHtml(str) {
  return String(str || "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDateLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  const yest = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatStatus(msg) {
  if (msg.status === "failed") return { html: `${icons.alertCircle(12)} Failed`, cls: "failed" };
  if (msg.status === "pending" || msg.status === "queued") return { html: `${icons.clock(12)} Pending`, cls: "pending" };
  if (msg.status === "sent-offline") return { html: `${icons.zap(12)} Offline`, cls: "sent-offline" };
  if (msg.status === "mesh-delivered" || msg.viaMesh) return { html: `${icons.zap(12)} Mesh`, cls: "mesh-delivered" };
  if (msg.status === "sending") return { html: `${icons.clock(12)} Sending`, cls: "" };
  if (msg.status === "read") return { html: `${icons.checkCheck(12)} Read`, cls: "" };
  if (msg.status === "sent") return { html: `${icons.check(12)} Sent`, cls: "" };
  return { html: `${icons.checkCheck(12)} Delivered`, cls: "" };
}

function setAvatarContent(el, convOrUser) {
  if (convOrUser?.photoUrl) {
    el.innerHTML = `<img src="${escapeHtml(convOrUser.photoUrl)}" alt="${escapeHtml(convOrUser.title || convOrUser.name || "Photo")}" />`;
  } else {
    el.textContent = convOrUser?.avatar || "#";
  }
}

const engine = new XyOfflineEngine(async (eventType, detail) => {
  if (eventType === "session-expired") {
    showToast("Session expired — please log in again.", "error");
    await engine.logout();
    activeConvId = null;
    screenMode = "login";
    renderExperience();
    return;
  }
  if (screenMode !== "app") return;
  if (eventType === "mode") updateModeUI(detail?.mode);
  if (eventType === "user") renderUserCard();
  if (eventType === "feeds") renderFeeds();
  if (eventType === "notifications") updateNotifBadge();
  if (eventType === "typing" && detail?.conversationId === activeConvId) renderTypingIndicator();
  if (eventType === "outbox" && activeTab === "sync") renderSyncView();
  if (eventType === "message" || eventType === "refresh") {
    renderInvites();
    renderConversations();
    if (activeTab === "chats") renderMessages();
    if (activeTab === "sync") renderSyncView();
  }
});

/* ---------------- EXPERIENCE OVERLAY (LANDING / SIGNUP / LOGIN / LOADER) ---------------- */

function renderExperience() {
  if (screenMode === "app") {
    experienceOverlay.classList.add("hidden");
    experienceOverlay.innerHTML = "";
    return;
  }
  experienceOverlay.classList.remove("hidden");
  if (screenMode === "landing") renderLanding();
  else if (screenMode === "signup") renderSignUp();
  else if (screenMode === "login") renderLogin();
  else if (screenMode === "loading") renderDynamicLoader();
}

function renderLanding() {
  experienceOverlay.innerHTML = `
    <div class="aurora-bg"><div class="aurora-orb aurora-orb-1"></div><div class="aurora-orb aurora-orb-2"></div></div>
    <div class="landing-center">
      <img src="/icon-192.png" alt="XY Chat" class="landing-logo" />
      <h1 class="landing-title">XY Chat</h1>
      <p class="landing-tagline">Offline-first messaging and communities.</p>
      <div class="landing-actions">
        <button class="btn-primary" id="goSignupBtn">Get Started</button>
        <button class="btn-ghost" id="goLoginBtn">Log In</button>
        <button class="btn-ghost ${deferredInstallPrompt ? "" : "hidden"}" id="installAppBtn">Install App</button>
      </div>
    </div>
  `;
  $("#goSignupBtn", experienceOverlay).onclick = () => { screenMode = "signup"; renderExperience(); };
  $("#goLoginBtn", experienceOverlay).onclick = () => { screenMode = "login"; renderExperience(); };
  const instBtn = $("#installAppBtn", experienceOverlay);
  if (instBtn) {
    instBtn.onclick = async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      instBtn.classList.add("hidden");
    };
  }
}

function renderSignUp() {
  experienceOverlay.innerHTML = `
    <div class="aurora-bg"><div class="aurora-orb aurora-orb-1"></div><div class="aurora-orb aurora-orb-2"></div></div>
    <div class="auth-card">
      <span class="badge-pill">✦ XY Chat · Sign Up</span>
      <h2>Create Your XY Chat Account</h2>
      <p class="sub">Private, isolated per-user workspace. Link Xytrox Learn anytime from Settings.</p>
      <form id="signupForm" class="auth-form">
        <label>Username <input type="text" id="suUsername" class="input-field" placeholder="e.g. alex_study" required /></label>
        <label>Display Name <input type="text" id="suName" class="input-field" placeholder="e.g. Alex" required /></label>
        <label>Password / PIN (min 3 chars) <input type="password" id="suPassword" class="input-field" placeholder="Choose a secure password" required /></label>
        <label>Bio (optional) <input type="text" id="suBio" class="input-field" placeholder="On XY Chat by Xytrox" /></label>
        <label>
          Profile Privacy
          <select id="suVisibility" class="input-field">
            <option value="public">Public (others can view your profile info)</option>
            <option value="private" selected>Private (hide profile info by default)</option>
          </select>
        </label>
        <div class="auth-error" id="suError"></div>
        <button type="submit" class="btn-primary">Create Account →</button>
      </form>
      <div style="display:flex;justify-content:space-between;margin-top:14px;">
        <button class="btn-ghost" id="backLandingBtn">← Back</button>
        <button class="btn-ghost" id="switchLoginBtn">Already have an account?</button>
      </div>
    </div>
  `;
  $("#backLandingBtn", experienceOverlay).onclick = () => { screenMode = "landing"; renderExperience(); };
  $("#switchLoginBtn", experienceOverlay).onclick = () => { screenMode = "login"; renderExperience(); };
  $("#signupForm", experienceOverlay).onsubmit = async (e) => {
    e.preventDefault();
    const errEl = $("#suError", experienceOverlay);
    errEl.textContent = "";
    try {
      const pw = $("#suPassword", experienceOverlay).value;
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: $("#suUsername", experienceOverlay).value,
          name: $("#suName", experienceOverlay).value,
          password: pw,
          bio: $("#suBio", experienceOverlay).value,
          profileVisibility: $("#suVisibility", experienceOverlay).value
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Sign up failed");
      await rememberKnownAccount(data.user, pw);
      await engine.setUser(data.user, data.sessionToken);
      activeConvId = engine.staceyDmId();
      screenMode = "loading";
      renderExperience();
    } catch (err) {
      errEl.textContent = err.message;
    }
  };
}

function renderLogin() {
  experienceOverlay.innerHTML = `
    <div class="aurora-bg"><div class="aurora-orb aurora-orb-1"></div><div class="aurora-orb aurora-orb-2"></div></div>
    <div class="auth-card">
      <span class="badge-pill">✦ XY Chat · Log In</span>
      <h2>Welcome Back to XY Chat</h2>
      <p class="sub">Sign in to your isolated XY Chat workspace (works online or offline).</p>
      <form id="loginForm" class="auth-form">
        <label>Username <input type="text" id="liUsername" class="input-field" placeholder="e.g. alex_study" required /></label>
        <label>Password / PIN <input type="password" id="liPassword" class="input-field" placeholder="Password or PIN" required /></label>
        <div class="auth-error" id="liError"></div>
        <button type="submit" class="btn-primary">Log In →</button>
      </form>
      <div style="display:flex;justify-content:space-between;margin-top:14px;">
        <button class="btn-ghost" id="backLandingBtn">← Back</button>
        <button class="btn-ghost" id="switchSignupBtn">Create Account</button>
      </div>
    </div>
  `;
  $("#backLandingBtn", experienceOverlay).onclick = () => { screenMode = "landing"; renderExperience(); };
  $("#switchSignupBtn", experienceOverlay).onclick = () => { screenMode = "signup"; renderExperience(); };
  $("#loginForm", experienceOverlay).onsubmit = async (e) => {
    e.preventDefault();
    const errEl = $("#liError", experienceOverlay);
    errEl.textContent = "";
    const username = $("#liUsername", experienceOverlay).value.trim().replace(/^@+/, "").toLowerCase();
    const password = $("#liPassword", experienceOverlay).value;
    const known = getKnownAccounts()[username] || null;
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, restoreProfile: known })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Log in failed");
      await rememberKnownAccount(data.user, password);
      await engine.setUser(data.user, data.sessionToken);
      activeConvId = engine.staceyDmId();
      screenMode = "loading";
      renderExperience();
    } catch (err) {
      if (!navigator.onLine && known) {
        const enteredHash = await sha256Hex(password);
        if (!known.passwordHash || enteredHash === known.passwordHash) {
          await engine.setUser(known);
          activeConvId = engine.staceyDmId();
          screenMode = "loading";
          renderExperience();
          return;
        }
      }
      errEl.textContent = err.message;
    }
  };
}

function renderDynamicLoader() {
  const u = engine.user;
  const stages = [
    `Opening workspace for @${u?.username || "you"}…`,
    `Mounting encrypted-scope IndexedDB…`,
    `Synchronising chats, groups & feeds…`,
    `Ready!`
  ];
  experienceOverlay.innerHTML = `
    <div class="aurora-bg"><div class="aurora-orb aurora-orb-1"></div><div class="aurora-orb aurora-orb-2"></div></div>
    <div class="loader-wrap">
      <div class="orbital-loader"><div class="orbital-ring"></div><div class="orbital-ring orbital-ring-2"></div><div class="orbital-core">X</div></div>
      <h2 style="margin:0 0 8px;">Launching XY Chat</h2>
      <p id="loaderStatusText" style="color:var(--text-secondary);font-size:13.5px;min-height:22px;">${escapeHtml(stages[0])}</p>
      <div class="progress-track"><div class="progress-fill" id="loaderBar" style="width:15%"></div></div>
      <div id="loaderPct" style="font-size:12px;font-weight:700;color:var(--purple-300);">15%</div>
    </div>
  `;
  let step = 0, pct = 15;
  const iv = setInterval(() => {
    pct = Math.min(100, pct + 28);
    step = Math.min(stages.length - 1, step + 1);
    const bar = $("#loaderBar", experienceOverlay);
    const txt = $("#loaderStatusText", experienceOverlay);
    const pctEl = $("#loaderPct", experienceOverlay);
    if (bar) bar.style.width = `${pct}%`;
    if (txt) txt.textContent = stages[step];
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (pct >= 100) {
      clearInterval(iv);
      setTimeout(async () => {
        screenMode = "app";
        renderExperience();
        await bootAppUI();
      }, 220);
    }
  }, 280);
}

/* ---------------- NAVIGATION ---------------- */

function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll(".nav-tab, .mobile-nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });

  messagesWrap.classList.toggle("hidden", tab !== "chats");
  composerWrap.classList.toggle("hidden", tab !== "chats");
  feedsWrap.classList.toggle("hidden", tab !== "feeds");
  peopleWrap.classList.toggle("hidden", tab !== "people");
  syncWrap.classList.toggle("hidden", tab !== "sync");
  settingsWrap.classList.toggle("hidden", tab !== "settings");
  typingIndicator.classList.add("hidden");

  if (tab !== "chats") {
    renamePeerBtn.classList.add("hidden");
    groupInfoBtn.classList.add("hidden");
    inviteMemberBtn.classList.add("hidden");
    announcementBanner.classList.add("hidden");
    pinnedBanner.classList.add("hidden");
    convSearchBar.classList.add("hidden");
  }

  if (tab === "feeds") {
    activeAvatar.innerHTML = icons.newspaper(18);
    activeTitle.textContent = "Feeds";
    activeSubtitle.textContent = "Community posts";
    if (engine.mode !== "offline") engine.fetchFeedsFromServer(activeFeedCategory).then(() => renderFeeds());
    else renderFeeds();
  } else if (tab === "people") {
    activeAvatar.innerHTML = icons.users(18);
    activeTitle.textContent = "People";
    activeSubtitle.textContent = "Find registered users";
    renderPeople();
  } else if (tab === "sync") {
    activeAvatar.innerHTML = icons.refreshCw(18);
    activeTitle.textContent = "Storage & Sync";
    activeSubtitle.textContent = "Outbox & local storage";
    renderSyncView();
  } else if (tab === "settings") {
    activeAvatar.innerHTML = icons.settings(18);
    activeTitle.textContent = "Settings";
    activeSubtitle.textContent = "Privacy, Stacey AI & security";
    renderSettingsView();
  } else {
    renderConversations();
    renderMessages();
  }
}

document.querySelectorAll(".nav-tab, .mobile-nav-item").forEach((btn) => {
  btn.onclick = () => {
    switchTab(btn.dataset.tab);
    sidebar.classList.remove("open");
  };
});

menuBackBtn.onclick = () => {
  if (sidebar.classList.contains("open")) sidebar.classList.remove("open");
  else if (activeTab !== "chats") switchTab("chats");
  else if (activeConvId !== engine.staceyDmId()) { activeConvId = engine.staceyDmId(); renderConversations(); renderMessages(); }
};

headerBackBtn.onclick = () => {
  if (activeTab !== "chats") switchTab("chats");
  else if (window.innerWidth <= 780) sidebar.classList.add("open");
  else if (activeConvId !== engine.staceyDmId()) { activeConvId = engine.staceyDmId(); renderConversations(); renderMessages(); }
};

/* ---------------- STATUS, NOTIFICATIONS & CONVERSATIONS ---------------- */

function updateNotifBadge() {
  const unread = engine.notifications.filter((n) => !n.read).length;
  notifBadge.textContent = String(unread);
  notifBadge.classList.toggle("hidden", unread === 0);
}

notifBtn.onclick = () => {
  const list = engine.notifications;
  engine.markNotificationsRead();
  openModal(`
    <h3>Notifications</h3>
    <div class="search-results" style="max-height:280px;">
      ${list.length === 0
        ? '<p class="muted-small">No notifications yet. New messages, replies, invites, and sync alerts appear here.</p>'
        : list.map((n) => `<div class="search-user-row"><div><strong>${escapeHtml(n.title)}</strong><div class="muted-small">${escapeHtml(n.body)}</div></div><span class="muted-small">${formatTime(n.createdAt)}</span></div>`).join("")}
    </div>
    <div class="modal-actions"><button class="btn-primary" id="mClose">Close</button></div>
  `);
  $("#mClose", appModalCard).onclick = closeModal;
};

function renderUserCard() {
  const u = engine.user;
  if (!u) return;
  setAvatarContent(userAvatar, u);
  userNameDisplay.innerHTML = `${escapeHtml(u.name)}${u.hasXytroxLearn ? ` <span class="scholar-tag" title="Xytrox Learn Verified">${icons.sparkles(12)}</span>` : ""}`;
  userHandleDisplay.innerHTML = `@${escapeHtml(u.username)} · ${u.profileVisibility === "private" ? icons.lock(11) : icons.globe(11)}`;
}

function updateModeUI(overrideMode = null) {
  const mode = overrideMode || engine.mode;
  signalDot.className = "dot";
  modeBanner.className = "mode-banner hidden";

  voiceBtn.disabled = mode === "offline";
  voiceBtn.title = mode === "offline" ? "Voice notes require Online mode" : "Record voice note";
  offlineBehaviorBar.classList.toggle("hidden", mode !== "offline");
  optSendDirect.classList.toggle("active", engine.offlineBehavior === "send");
  optQueueLater.classList.toggle("active", engine.offlineBehavior === "queue");

  if (mode === "online") signalLabel.textContent = "Online";
  else if (mode === "synchronising") {
    signalDot.classList.add("synchronising");
    signalLabel.textContent = "Syncing…";
  } else if (mode === "reconnecting") {
    signalDot.classList.add("reconnecting");
    signalLabel.textContent = "Reconnecting…";
  } else if (mode === "low-signal") {
    signalDot.classList.add("low-signal");
    signalLabel.textContent = "Low Signal";
    modeBanner.textContent = "Low-Signal Mode: compact delta sync (ETag 304), batched sends, and paused media until tapped.";
    modeBanner.classList.remove("hidden");
  } else {
    signalDot.classList.add("offline");
    signalLabel.textContent = "Offline";
    modeBanner.textContent = engine.offlineBehavior === "send"
      ? "Offline (Immediate Send): messages deliver over Local Mesh immediately and also queue for cloud sync."
      : "Offline (Queue for Server): messages wait in your Outbox Queue (see Sync tab) until internet returns.";
    modeBanner.classList.remove("hidden");
    modeBanner.classList.add("offline");
  }
}

optSendDirect.onclick = () => engine.setOfflineBehavior("send");
optQueueLater.onclick = () => engine.setOfflineBehavior("queue");

async function renderInvites() {
  const invites = await engine.getInvites();
  if (!invites || invites.length === 0) {
    invitesSection.classList.add("hidden");
    invitesList.innerHTML = "";
    return;
  }
  invitesSection.classList.remove("hidden");
  inviteBadge.textContent = String(invites.length);
  invitesList.innerHTML = "";
  for (const inv of invites) {
    const card = document.createElement("div");
    card.className = "invite-card";
    card.innerHTML = `
      <div><strong>@${escapeHtml(inv.fromUsername)}</strong> invited you to <strong>${escapeHtml(inv.groupTitle)}</strong></div>
      <div class="invite-actions">
        <button class="btn-primary" style="padding:4px 10px;font-size:11.5px;" data-act="accept">Accept</button>
        <button class="btn-ghost" style="padding:4px 10px;font-size:11.5px;" data-act="decline">Decline</button>
      </div>
    `;
    card.querySelector('[data-act="accept"]').onclick = () => engine.respondToInvite(inv.id, "accept");
    card.querySelector('[data-act="decline"]').onclick = () => engine.respondToInvite(inv.id, "decline");
    invitesList.appendChild(card);
  }
}

async function renderConversations() {
  conversations = await engine.getConversations();
  const query = searchInput.value.trim().toLowerCase();
  const filtered = conversations.filter(
    (c) => !c.archived && (c.title.toLowerCase().includes(query) || (c.subtitle || "").toLowerCase().includes(query))
  );

  groupListEl.innerHTML = "";
  dmListEl.innerHTML = "";

  for (const conv of filtered) {
    const btn = document.createElement("button");
    btn.className = `conv-item ${conv.id === activeConvId ? "active" : ""}`;
    const avHtml = conv.photoUrl ? `<img src="${escapeHtml(conv.photoUrl)}" alt="" />` : escapeHtml(conv.avatar || "#");
    const unreadCount = engine.unreadMap[conv.id] || 0;
    const badgeHtml = unreadCount > 0 ? `<span class="badge-count">${unreadCount}</span>` : "";
    const muteTag = conv.muted ? ` ${icons.bellOff(12)}` : "";
    btn.innerHTML = `
      <div class="conv-avatar">${avHtml}</div>
      <div class="conv-meta">
        <div class="conv-title"><span>${escapeHtml(conv.title)}${muteTag}</span>${badgeHtml}</div>
        <div class="conv-sub">${escapeHtml(conv.subtitle || "")}</div>
      </div>
    `;
    btn.onclick = async () => {
      activeConvId = conv.id;
      if (activeTab !== "chats") switchTab("chats");
      sidebar.classList.remove("open");
      await engine.markConvRead(conv.id);
      messageInput.value = engine.getDraft(conv.id);
      autoResizeComposer();
      renderConversations();
      renderMessages();
    };
    if (conv.type === "group") groupListEl.appendChild(btn);
    else dmListEl.appendChild(btn);
  }

  if (activeTab === "chats") {
    const active = conversations.find((c) => c.id === activeConvId) || conversations[0];
    if (active) {
      activeConvId = active.id;
      setAvatarContent(activeAvatar, active);
      activeTitle.textContent = active.title;
      const lastSeen = active.peerLastSeenAt ? ` · Active ${formatTime(active.peerLastSeenAt)}` : "";
      activeSubtitle.textContent = `${active.subtitle || ""}${lastSeen}`;
      messageInput.placeholder = `Message ${active.title}…`;
      const isGrp = active.type === "group";
      const isPeerDm = active.type === "dm" && !active.id.startsWith("dm-stacey");
      renamePeerBtn.classList.toggle("hidden", !isPeerDm);
      inviteMemberBtn.classList.toggle("hidden", !isGrp);
      groupInfoBtn.classList.toggle("hidden", !isGrp);

      if (isGrp && active.announcement) {
        announcementBanner.innerHTML = `<span>${icons.megaphone(14)} ${escapeHtml(active.announcement)}</span>`;
        announcementBanner.classList.remove("hidden");
      } else {
        announcementBanner.classList.add("hidden");
      }
    }
  }
}

/* ---------------- MESSAGES ---------------- */

function renderMediaNode(att, msgId) {
  const wrap = document.createElement("div");
  const isDeferred = engine.mode === "low-signal" && !loadedAttachments.has(msgId);
  const sizeLabel = att.sizeBytes ? formatBytes(att.sizeBytes) : `${att.sizeKb || 0} KB`;

  if (isDeferred) {
    wrap.className = "attachment-card";
    wrap.innerHTML = `<span>${icons.paperclip(13)} ${escapeHtml(att.name)} (${sizeLabel})</span>`;
    const btn = document.createElement("button");
    btn.className = "attachment-btn";
    btn.textContent = "Tap to load";
    btn.onclick = () => { loadedAttachments.add(msgId); renderMessages(); };
    wrap.appendChild(btn);
    return wrap;
  }

  wrap.className = "media-preview";
  const mime = (att.mimeType || "").toLowerCase();
  const name = (att.name || "").toLowerCase();
  const isImg = mime.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(name) || String(att.url || "").startsWith("data:image/");
  const isVid = mime.startsWith("video/") || /\.(mp4|webm|mov|m4v)$/i.test(name) || String(att.url || "").startsWith("data:video/");
  const isAud = mime.startsWith("audio/") || /\.(mp3|wav|ogg|m4a)$/i.test(name) || String(att.url || "").startsWith("data:audio/");

  if (isImg && att.url) {
    const img = document.createElement("img");
    img.src = att.url;
    img.alt = att.name || "Photo";
    img.onclick = () => openPhotoLightbox(att.url, att.name || "Photo");
    wrap.appendChild(img);
  } else if (isVid && att.url) {
    const vid = document.createElement("video");
    vid.src = att.url;
    vid.controls = true;
    vid.playsInline = true;
    wrap.appendChild(vid);
  } else if (isAud && att.url) {
    const aud = document.createElement("audio");
    aud.src = att.url;
    aud.controls = true;
    wrap.appendChild(aud);
  } else {
    wrap.className = "attachment-card";
    wrap.innerHTML = `<span>${icons.paperclip(13)} ${escapeHtml(att.name || "Attachment")} · ${sizeLabel}</span>`;
  }
  return wrap;
}

function renderTypingIndicator() {
  const map = engine.typingUsers[activeConvId] || {};
  const names = Object.keys(map);
  if (names.length === 0) {
    typingIndicator.classList.add("hidden");
    typingIndicator.textContent = "";
  } else {
    typingIndicator.textContent = `${names.map((n) => `@${n}`).join(", ")} typing…`;
    typingIndicator.classList.remove("hidden");
  }
}

async function renderMessages() {
  let msgs = await engine.getMessages(activeConvId);
  if (convSearchQuery) {
    const q = convSearchQuery.toLowerCase();
    msgs = msgs.filter((m) => (m.text || "").toLowerCase().includes(q));
  }

  const pinned = msgs.filter((m) => m.pinned);
  if (pinned.length > 0 && activeTab === "chats") {
    const lastPin = pinned[pinned.length - 1];
    pinnedBanner.innerHTML = `<span>${icons.pin(13)} Pinned: ${escapeHtml((lastPin.text || "Attachment").slice(0, 80))}</span>`;
    pinnedBanner.classList.remove("hidden");
  } else {
    pinnedBanner.classList.add("hidden");
  }

  messagesWrap.innerHTML = "";

  if (msgs.length === 0) {
    const empty = document.createElement("div");
    empty.style.cssText = "margin:auto;text-align:center;color:var(--text-muted);font-size:13px;max-width:340px;";
    empty.textContent = convSearchQuery
      ? "No messages match your search in this conversation."
      : "No messages yet. Start the conversation—your messages work seamlessly online and offline.";
    messagesWrap.appendChild(empty);
    return;
  }

  const activeConv = conversations.find((c) => c.id === activeConvId);
  const myGroupAlias = activeConv?.type === "group" ? (activeConv.memberAliases?.[engine.user?.username] || "") : "";
  let lastDateStr = "";

  for (const msg of msgs) {
    const dStr = formatDateLabel(msg.createdAt);
    if (dStr !== lastDateStr) {
      lastDateStr = dStr;
      const sep = document.createElement("div");
      sep.className = "date-separator";
      sep.textContent = dStr;
      messagesWrap.appendChild(sep);
    }

    const isMine = msg.senderUsername === engine.user?.username || msg.senderId === engine.user?.id;
    const row = document.createElement("div");
    row.className = `msg-row ${isMine ? "mine" : ""}`;

    const sender = document.createElement("div");
    sender.className = "msg-sender";
    const badge = msg.senderHasXytroxLearn ? ' <span class="scholar-tag" title="Xytrox Learn Verified">✦</span>' : "";
    const aiTag = msg.isAi || msg.senderUsername === "stacey" ? ' <span class="ai-badge">AI</span>' : "";
    const myAlias = engine.user?.contactAliases?.[msg.senderUsername];
    const displayName = myAlias || msg.senderName;
    if (isMine) sender.innerHTML = `${myGroupAlias ? `You (as ${escapeHtml(myGroupAlias)})` : "You"}${badge}`;
    else if (msg.senderUsername) sender.innerHTML = `${escapeHtml(displayName)} (@${escapeHtml(msg.senderUsername)})${badge}${aiTag}`;
    else sender.innerHTML = `${escapeHtml(displayName)}${badge}`;
    row.appendChild(sender);

    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    if (msg.forwarded) {
      const fwdTag = document.createElement("div");
      fwdTag.className = "muted-small";
      fwdTag.style.marginBottom = "4px";
      fwdTag.textContent = "↪ Forwarded";
      bubble.appendChild(fwdTag);
    }
    if (msg.replyTo) {
      const rq = document.createElement("div");
      rq.className = "reply-quote";
      rq.innerHTML = `<strong>${escapeHtml(msg.replyTo.senderName)}:</strong> ${escapeHtml((msg.replyTo.text || "Attachment").slice(0, 80))}`;
      bubble.appendChild(rq);
    }
    if (msg.text) {
      const tDiv = document.createElement("div");
      tDiv.textContent = msg.text;
      bubble.appendChild(tDiv);
    }
    if (msg.attachment) bubble.appendChild(renderMediaNode(msg.attachment, msg.id));
    row.appendChild(bubble);

    const footer = document.createElement("div");
    footer.className = "msg-footer";
    const st = formatStatus(msg);
    const editedTag = msg.editedAt ? " · edited" : "";
    const pinTag = msg.pinned ? ` · ${icons.pin(11)}` : "";
    const metaSpan = document.createElement("span");
    metaSpan.innerHTML = `${formatTime(msg.createdAt)}${editedTag}${pinTag} · <span class="status-badge ${st.cls}">${st.html}</span>`;
    footer.appendChild(metaSpan);

    const reactBar = document.createElement("div");
    reactBar.className = "reactions-bar";
    for (const [emoji, users] of Object.entries(msg.reactions || {})) {
      const chip = document.createElement("button");
      chip.className = `react-chip ${users.includes(engine.user?.username) ? "active" : ""}`;
      chip.textContent = `${emoji} ${users.length}`;
      chip.onclick = () => engine.toggleReaction(msg.id, emoji);
      reactBar.appendChild(chip);
    }
    footer.appendChild(reactBar);
    row.appendChild(footer);

    // Desktop right-click & mobile long-press context menu
    bubble.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      openMessageContextMenu(msg, isMine, ev.clientX, ev.clientY);
    });
    let pressTimer = null;
    bubble.addEventListener("touchstart", (ev) => {
      const t = ev.touches[0];
      pressTimer = setTimeout(() => {
        openMessageContextMenu(msg, isMine, t.clientX, t.clientY);
      }, 450);
    }, { passive: true });
    bubble.addEventListener("touchmove", () => clearTimeout(pressTimer), { passive: true });
    bubble.addEventListener("touchend", () => clearTimeout(pressTimer), { passive: true });

    messagesWrap.appendChild(row);
  }
  messagesWrap.scrollTop = messagesWrap.scrollHeight;
}

function closeMessageContextMenu() {
  msgContextMenu.classList.add("hidden");
  msgContextMenu.innerHTML = "";
}

document.addEventListener("click", (e) => {
  if (!msgContextMenu.classList.contains("hidden") && !msgContextMenu.contains(e.target)) {
    closeMessageContextMenu();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeMessageContextMenu();
});

function confirmDeleteMessage(msg) {
  openModal(`
    <h3>Delete Message?</h3>
    <p>Are you sure you want to delete this message? This cannot be undone.</p>
    <div class="modal-actions">
      <button class="btn-ghost" id="mC">Cancel</button>
      <button class="btn-primary" id="mDel" style="background:var(--rose);">Delete</button>
    </div>
  `);
  $("#mC", appModalCard).onclick = closeModal;
  $("#mDel", appModalCard).onclick = async () => {
    closeModal();
    await engine.deleteMessage(msg.id);
    showToast("Message deleted", "success");
  };
}

function openMessageContextMenu(msg, isMine, x, y) {
  msgContextMenu.innerHTML = "";

  const emojiRow = document.createElement("div");
  emojiRow.className = "ctx-emoji-row";
  for (const em of ["❤️", "😂", "🔥", "👏", "👍", "😮"]) {
    const b = document.createElement("button");
    b.className = "emoji-opt";
    b.textContent = em;
    b.onclick = () => { closeMessageContextMenu(); engine.toggleReaction(msg.id, em); };
    emojiRow.appendChild(b);
  }
  msgContextMenu.appendChild(emojiRow);

  const addItem = (ico, label, handler, danger = false) => {
    const btn = document.createElement("button");
    btn.className = `ctx-item ${danger ? "danger" : ""}`;
    btn.setAttribute("role", "menuitem");
    btn.innerHTML = `${ico}<span>${label}</span>`;
    btn.onclick = () => { closeMessageContextMenu(); handler(); };
    msgContextMenu.appendChild(btn);
  };

  addItem(icons.reply(15), "Reply", () => setReplyTo(msg));
  addItem(icons.forward(15), "Forward", () => openForwardModal(msg));
  if (msg.text) {
    addItem(icons.copy(15), "Copy Text", () => {
      navigator.clipboard?.writeText(msg.text).then(() => showToast("Copied", "success")).catch(() => {});
    });
  }
  addItem(icons.pin(15), msg.pinned ? "Unpin Message" : "Pin Message", () => engine.pinMessage(msg.id));
  if (isMine && msg.text) {
    addItem(icons.edit2(15), "Edit Message", () => openEditMsgModal(msg));
  }
  if (isMine) {
    addItem(icons.trash2(15), "Delete Message", () => confirmDeleteMessage(msg), true);
  }

  msgContextMenu.classList.remove("hidden");
  const rect = msgContextMenu.getBoundingClientRect();
  const left = Math.min(x, window.innerWidth - rect.width - 12);
  const top = Math.min(y, window.innerHeight - rect.height - 12);
  msgContextMenu.style.left = `${Math.max(12, left)}px`;
  msgContextMenu.style.top = `${Math.max(12, top)}px`;
}

function setReplyTo(msg) {
  pendingReplyTo = { id: msg.id, senderName: msg.senderName, text: msg.text || "Attachment" };
  replyPreviewBar.innerHTML = `<span>Replying to <strong>${escapeHtml(msg.senderName)}</strong>: ${escapeHtml((msg.text || "Attachment").slice(0, 60))}</span><button type="button" class="mini-btn" id="clearReplyBtn">✕</button>`;
  replyPreviewBar.classList.remove("hidden");
  $("#clearReplyBtn", replyPreviewBar).onclick = () => {
    pendingReplyTo = null;
    replyPreviewBar.classList.add("hidden");
  };
  messageInput.focus();
}

function setPendingAttachment(att) {
  pendingAttachment = att;
  if (!att) {
    attachmentPreviewBar.classList.add("hidden");
    attachmentPreviewBar.innerHTML = "";
    return;
  }
  attachmentPreviewBar.innerHTML = `<span>${icons.paperclip(13)} Ready: <strong>${escapeHtml(att.name)}</strong> (${formatBytes(att.sizeBytes)})</span><button type="button" class="mini-btn" id="clearAttBtn">${icons.x(13)}</button>`;
  attachmentPreviewBar.classList.remove("hidden");
  $("#clearAttBtn", attachmentPreviewBar).onclick = () => setPendingAttachment(null);
}

function openEditMsgModal(msg) {
  openModal(`
    <h3>Edit Message</h3>
    <textarea id="editMsgInput" class="input-field" rows="3">${escapeHtml(msg.text)}</textarea>
    <div class="modal-actions">
      <button class="btn-ghost" id="mCancel">Cancel</button>
      <button class="btn-primary" id="mSave">Save</button>
    </div>
  `);
  $("#mCancel", appModalCard).onclick = closeModal;
  $("#mSave", appModalCard).onclick = async () => {
    await engine.editMessage(msg.id, $("#editMsgInput", appModalCard).value);
    closeModal();
  };
}

function openForwardModal(msg) {
  openModal(`
    <h3>Forward Message</h3>
    <p>Choose a conversation to forward this message to:</p>
    <div class="search-results">
      ${conversations.map((c) => `<div class="search-user-row"><span>${escapeHtml(c.title)}</span><button class="mini-btn" data-cid="${escapeHtml(c.id)}">Send</button></div>`).join("")}
    </div>
    <div class="modal-actions"><button class="btn-ghost" id="mCancel">Cancel</button></div>
  `);
  $("#mCancel", appModalCard).onclick = closeModal;
  appModalCard.querySelectorAll("[data-cid]").forEach((btn) => {
    btn.onclick = async () => {
      await engine.sendMessage({
        conversationId: btn.dataset.cid,
        text: msg.text,
        attachment: msg.attachment || null,
        forwarded: true
      });
      closeModal();
      showToast("Message forwarded", "success");
    };
  });
}

/* ---------------- CONVERSATION SEARCH & MENU ---------------- */

convSearchBtn.onclick = () => {
  convSearchBar.classList.toggle("hidden");
  if (!convSearchBar.classList.contains("hidden")) convSearchInput.focus();
};
convSearchCloseBtn.onclick = () => {
  convSearchQuery = "";
  convSearchInput.value = "";
  convSearchBar.classList.add("hidden");
  renderMessages();
};
convSearchInput.oninput = () => {
  convSearchQuery = convSearchInput.value.trim();
  renderMessages();
};

convMenuBtn.onclick = () => {
  const conv = conversations.find((c) => c.id === activeConvId);
  if (!conv) return;
  openModal(`
    <h3>${escapeHtml(conv.title)} · Options</h3>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <button class="btn-ghost" id="cmUnread">Mark as Unread</button>
      <button class="btn-ghost" id="cmMute">${conv.muted ? "Unmute Notifications" : "Mute Notifications"}</button>
      <button class="btn-ghost" id="cmArchive">${conv.archived ? "Unarchive Conversation" : "Archive Conversation"}</button>
      <button class="btn-ghost" id="cmClear" style="color:var(--rose);">Clear Conversation History</button>
    </div>
    <div class="modal-actions"><button class="btn-primary" id="mClose">Done</button></div>
  `);
  $("#mClose", appModalCard).onclick = closeModal;
  $("#cmUnread", appModalCard).onclick = async () => { await engine.markConvUnread(conv.id); closeModal(); };
  $("#cmMute", appModalCard).onclick = async () => { await engine.toggleMuteConv(conv.id); closeModal(); };
  $("#cmArchive", appModalCard).onclick = async () => { await engine.toggleArchiveConv(conv.id); closeModal(); };
  $("#cmClear", appModalCard).onclick = async () => { await engine.clearConversationHistory(conv.id); closeModal(); showToast("Conversation cleared", "success"); };
};

/* ---------------- GLOBAL SEARCH ---------------- */

async function openGlobalSearchModal(initialQ = "") {
  openModal(`
    <h3>Global Search</h3>
    <input id="gsInput" class="input-field" value="${escapeHtml(initialQ)}" placeholder="Search people, groups, conversations, messages, media…" />
    <div id="gsResults" class="search-results" style="max-height:320px;"></div>
    <div class="modal-actions"><button class="btn-ghost" id="mClose">Close</button></div>
  `);
  $("#mClose", appModalCard).onclick = closeModal;
  const gsInput = $("#gsInput", appModalCard);
  const gsResults = $("#gsResults", appModalCard);

  const run = async () => {
    const q = gsInput.value.trim();
    try {
      const res = await engine.apiFetch(`/api/search?q=${encodeURIComponent(q)}&username=${encodeURIComponent(engine.user.username)}`);
      const data = await res.json();
      gsResults.innerHTML = "";
      const addSection = (label, items, renderItem) => {
        if (!items || items.length === 0) return;
        const h = document.createElement("div");
        h.className = "sidebar-section-header";
        h.textContent = label;
        gsResults.appendChild(h);
        for (const it of items) gsResults.appendChild(renderItem(it));
      };
      addSection("People", data.people, (u) => {
        const d = document.createElement("div");
        d.className = "search-user-row";
        d.innerHTML = `<span>${u.isPrivate ? `@${escapeHtml(u.username)} ${icons.lock(12)}` : `${escapeHtml(u.name)} (@${escapeHtml(u.username)})`}</span>`;
        const b = document.createElement("button");
        b.className = "mini-btn";
        b.textContent = "Profile";
        b.onclick = () => { closeModal(); openPublicProfileViewer(u.username); };
        d.appendChild(b);
        return d;
      });
      addSection("Groups & Conversations", data.conversations, (c) => {
        const d = document.createElement("div");
        d.className = "search-user-row";
        d.innerHTML = `<span>${escapeHtml(c.title)}</span>`;
        const b = document.createElement("button");
        b.className = "mini-btn";
        b.textContent = "Open";
        b.onclick = () => { activeConvId = c.id; closeModal(); switchTab("chats"); };
        d.appendChild(b);
        return d;
      });
      addSection("Messages", data.messages, (m) => {
        const d = document.createElement("div");
        d.className = "search-user-row";
        d.innerHTML = `<span><strong>${escapeHtml(m.senderName)}:</strong> ${escapeHtml((m.text || "").slice(0, 60))}</span>`;
        const b = document.createElement("button");
        b.className = "mini-btn";
        b.textContent = "Jump";
        b.onclick = () => { activeConvId = m.conversationId; closeModal(); switchTab("chats"); };
        d.appendChild(b);
        return d;
      });
      addSection("Shared Media & Files", data.media, (m) => {
        const d = document.createElement("div");
        d.className = "search-user-row";
        d.innerHTML = `<span>${icons.paperclip(13)} ${escapeHtml(m.attachment?.name || "Media")}</span>`;
        const b = document.createElement("button");
        b.className = "mini-btn";
        b.textContent = "View";
        b.onclick = () => { activeConvId = m.conversationId; closeModal(); switchTab("chats"); };
        d.appendChild(b);
        return d;
      });
      if (!gsResults.children.length) gsResults.innerHTML = `<p class="muted-small">No matching results found.</p>`;
    } catch {
      gsResults.innerHTML = `<p class="muted-small">Global search requires Online mode.</p>`;
    }
  };
  gsInput.oninput = run;
  run();
}

globalSearchBtn.onclick = () => openGlobalSearchModal(searchInput.value.trim());
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); openGlobalSearchModal(searchInput.value.trim()); }
});

/* ---------------- FEEDS ---------------- */

$("#feedCategories").querySelectorAll("button").forEach((b) => {
  b.onclick = () => {
    activeFeedCategory = b.dataset.cat;
    $("#feedCategories").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    if (engine.mode !== "offline") engine.fetchFeedsFromServer(activeFeedCategory).then(() => renderFeeds());
    else renderFeeds();
  };
});

async function renderFeeds() {
  let feeds = await engine.getFeeds();
  if (activeFeedCategory !== "All") {
    feeds = feeds.filter((f) => (f.category || "Community") === activeFeedCategory);
  }
  feedsListEl.innerHTML = "";
  if (feeds.length === 0) {
    feedsListEl.innerHTML = `<p class="muted-small">No posts in ${escapeHtml(activeFeedCategory)} yet. Share the first update!</p>`;
    return;
  }

  for (const post of feeds) {
    const card = document.createElement("div");
    card.className = "feed-card";
    const liked = (post.likes || []).includes(engine.user?.username);
    const isAuthor = post.authorUsername === engine.user?.username;
    const avHtml = post.authorPhotoUrl ? `<img src="${escapeHtml(post.authorPhotoUrl)}" alt="" />` : escapeHtml(post.authorAvatar || "U");
    card.innerHTML = `
      <div class="feed-author" style="cursor:pointer;" title="View profile">
        <div class="conv-avatar">${avHtml}</div>
        <div style="flex:1;">
          <div style="font-weight:600;font-size:13.5px;">${escapeHtml(post.authorName)} ${post.authorHasXytroxLearn ? '<span class="scholar-tag">✦</span>' : ""} <span class="badge-pill" style="padding:1px 7px;font-size:10px;">${escapeHtml(post.category || "Community")}</span></div>
          <div class="muted-small">@${escapeHtml(post.authorUsername)} · ${formatTime(post.createdAt)}${post.editedAt ? " · edited" : ""}</div>
        </div>
      </div>
      ${post.text ? `<div style="font-size:14px;line-height:1.45;white-space:pre-wrap;">${escapeHtml(post.text)}</div>` : ""}
    `;
    if (post.authorUsername && post.authorUsername !== "stacey") {
      card.querySelector(".feed-author").onclick = () => openPublicProfileViewer(post.authorUsername);
    }
    if (post.media) card.appendChild(renderMediaNode(post.media, post.id));

    const actions = document.createElement("div");
    actions.className = "feed-actions";
    const likeBtn = document.createElement("button");
    likeBtn.className = `react-chip ${liked ? "active" : ""}`;
    likeBtn.textContent = `❤️ ${(post.likes || []).length}`;
    likeBtn.onclick = () => engine.likeFeedPost(post.id);
    actions.appendChild(likeBtn);

    if (isAuthor) {
      const ed = document.createElement("button");
      ed.className = "mini-btn";
      ed.textContent = "Edit";
      ed.onclick = () => {
        openModal(`
          <h3>Edit Post</h3>
          <textarea id="edPostText" class="input-field" rows="3">${escapeHtml(post.text)}</textarea>
          <div class="modal-actions"><button class="btn-ghost" id="mC">Cancel</button><button class="btn-primary" id="mS">Save</button></div>
        `);
        $("#mC", appModalCard).onclick = closeModal;
        $("#mS", appModalCard).onclick = async () => { await engine.editFeedPost(post.id, $("#edPostText", appModalCard).value); closeModal(); };
      };
      actions.appendChild(ed);

      const del = document.createElement("button");
      del.className = "mini-btn";
      del.style.color = "var(--rose)";
      del.textContent = "Delete";
      del.onclick = () => engine.deleteFeedPost(post.id);
      actions.appendChild(del);
    } else {
      const rep = document.createElement("button");
      rep.className = "mini-btn";
      rep.textContent = "Report";
      rep.onclick = async () => {
        await engine.apiFetch("/api/reports", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: engine.user.username, targetType: "feed", targetId: post.id, reason: "Reported from feed" })
        });
        showToast("Post reported for review", "success");
      };
      actions.appendChild(rep);
    }

    const cmtInput = document.createElement("input");
    cmtInput.className = "input-field";
    cmtInput.style.cssText = "padding:6px 10px;font-size:12.5px;flex:1;min-width:120px;";
    cmtInput.placeholder = "Add a comment…";
    const cmtBtn = document.createElement("button");
    cmtBtn.className = "mini-btn";
    cmtBtn.textContent = "Reply";
    cmtBtn.onclick = async () => {
      if (!cmtInput.value.trim()) return;
      await engine.commentFeedPost(post.id, cmtInput.value.trim());
    };
    actions.appendChild(cmtInput);
    actions.appendChild(cmtBtn);
    card.appendChild(actions);

    if (post.comments && post.comments.length > 0) {
      const cmts = document.createElement("div");
      cmts.className = "feed-comments";
      for (const c of post.comments) {
        const line = document.createElement("div");
        line.innerHTML = `<strong>@${escapeHtml(c.username)}:</strong> ${escapeHtml(c.text)}`;
        cmts.appendChild(line);
      }
      card.appendChild(cmts);
    }
    feedsListEl.appendChild(card);
  }
}

feedMediaBtn.onclick = () => feedFileInput.click();
feedFileInput.onchange = async () => {
  const file = feedFileInput.files[0];
  if (!file) return;
  if (file.size > MAX_MEDIA_BYTES) {
    showToast("Media exceeds 25 MB limit.", "error");
    feedFileInput.value = "";
    return;
  }
  feedMediaLabel.textContent = `Uploading ${file.name}…`;
  try {
    pendingFeedMedia = await engine.uploadMedia(file, file.name);
    feedMediaLabel.textContent = `Ready: ${file.name} (${formatBytes(file.size)})`;
  } catch (err) {
    feedMediaLabel.textContent = err.message;
  }
};

postFeedBtn.onclick = async () => {
  const text = feedTextInput.value.trim();
  if (!text && !pendingFeedMedia) return;
  await engine.createFeedPost({ text, media: pendingFeedMedia, category: feedCategorySelect.value });
  feedTextInput.value = "";
  pendingFeedMedia = null;
  feedMediaLabel.textContent = "";
  feedFileInput.value = "";
  showToast("Posted to Feed", "success");
};

/* ---------------- PEOPLE & PROFILES ---------------- */

async function openPublicProfileViewer(username) {
  try {
    const res = await engine.apiFetch(`/api/users/${encodeURIComponent(username)}/profile?viewer=${encodeURIComponent(engine.user.username)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load profile");
    const p = data.profile;
    const savedAlias = engine.user?.contactAliases?.[p.username] || "";
    const isBlocked = (engine.user?.blockedUsers || []).includes(p.username);

    const aliasSection = `
      <div class="perk-list" style="margin-top:4px;">
        <strong>Custom Contact Name (Only You See):</strong>
        <div style="display:flex;gap:6px;">
          <input id="aliasInput" class="input-field" value="${escapeHtml(savedAlias)}" placeholder="Save a custom name for @${escapeHtml(p.username)}" style="padding:7px 10px;font-size:12.5px;" />
          <button type="button" class="mini-btn" id="saveAliasBtn">Save</button>
        </div>
      </div>
    `;

    const infoBlock = p.isPrivate
      ? `<div class="perk-list"><div>${icons.lock(13)} <strong>Private Profile</strong></div><div>Profile details are hidden by this user.</div><div><strong>Mutual Groups:</strong> ${p.mutualGroups || 0}</div></div>`
      : `<div class="perk-list">
           <div><strong>Bio:</strong> ${escapeHtml(p.bio || "—")}</div>
           ${p.courseOfStudy ? `<div><strong>Course:</strong> ${escapeHtml(p.courseOfStudy)}</div>` : ""}
           <div><strong>Mutual Groups:</strong> ${p.mutualGroups || 0}</div>
           <div><strong>Xytrox Learn:</strong> ${p.hasXytroxLearn ? "✦ Verified Scholar" : "Not linked"}</div>
         </div>`;

    const avHtml = !p.isPrivate && p.photoUrl ? `<img src="${escapeHtml(p.photoUrl)}" alt="${escapeHtml(p.name)}" />` : escapeHtml(p.avatar);
    openModal(`
      <div style="display:flex;align-items:center;gap:12px;">
        <div class="conv-avatar clickable" id="pubProfAvatar" style="width:52px;height:52px;font-size:17px;">${avHtml}</div>
        <div>
          <h3 style="margin:0;">${p.isPrivate ? `@${escapeHtml(p.username)}` : escapeHtml(p.name)} ${!p.isPrivate && p.hasXytroxLearn ? '<span class="scholar-tag">✦</span>' : ""}</h3>
          <div class="muted-small">@${escapeHtml(p.username)} · ${p.isPrivate ? `${icons.lock(11)} Private` : `${icons.globe(11)} Public`}</div>
        </div>
      </div>
      ${infoBlock}
      ${aliasSection}
      <div class="modal-actions" style="flex-wrap:wrap;">
        <button class="btn-ghost" id="mBlock" style="color:var(--rose);">${isBlocked ? "Unblock" : "Block"}</button>
        <button class="btn-ghost" id="mReport">Report</button>
        <button class="btn-ghost" id="mClose">Close</button>
        <button class="btn-primary" id="mMsg">Message</button>
      </div>
    `);

    $("#saveAliasBtn", appModalCard).onclick = async () => { await engine.setContactAlias(p.username, $("#aliasInput", appModalCard).value); closeModal(); };
    $("#mClose", appModalCard).onclick = closeModal;
    if (!p.isPrivate && p.photoUrl && $("#pubProfAvatar", appModalCard)) {
      $("#pubProfAvatar", appModalCard).onclick = () => openPhotoLightbox(p.photoUrl, `@${p.username}`);
    }
    $("#mBlock", appModalCard).onclick = async () => {
      const r = await engine.apiFetch("/api/users/block", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: engine.user.username, targetUsername: p.username })
      });
      const d = await r.json();
      if (r.ok) { await engine.updateUser(d.user); await engine.syncFromServer(); closeModal(); showToast(isBlocked ? "User unblocked" : "User blocked"); }
    };
    $("#mReport", appModalCard).onclick = async () => {
      await engine.apiFetch("/api/reports", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: engine.user.username, targetType: "user", targetId: p.username, reason: "Reported user profile" })
      });
      showToast("User reported", "success");
    };
    $("#mMsg", appModalCard).onclick = async () => {
      const conv = await engine.startDm(p.username);
      activeConvId = conv.id;
      closeModal();
      switchTab("chats");
    };
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function renderPeople() {
  try {
    const q = peopleSearchInput.value.trim();
    const res = await engine.apiFetch(`/api/users/search?q=${encodeURIComponent(q)}&exclude=${encodeURIComponent(engine.user.username)}`);
    const data = await res.json();
    peopleListEl.innerHTML = "";
    if (!data.users || data.users.length === 0) {
      peopleListEl.innerHTML = `<p class="muted-small">No other registered users found yet.</p>`;
      return;
    }
    for (const u of data.users) {
      const card = document.createElement("div");
      card.className = "person-card";
      const avHtml = !u.isPrivate && u.photoUrl ? `<img src="${escapeHtml(u.photoUrl)}" alt="" />` : escapeHtml(u.avatar);
      const titleLine = u.isPrivate ? `@${escapeHtml(u.username)} <span class="muted-small">${icons.lock(11)} Private</span>` : `${escapeHtml(u.name)} ${u.hasXytroxLearn ? `<span class="scholar-tag">${icons.sparkles(12)}</span>` : ""}`;
      const subLine = u.isPrivate ? "Profile details are private" : `@${escapeHtml(u.username)} · ${escapeHtml(u.bio || "")}`;
      card.innerHTML = `
        <div style="display:flex;align-items:center;gap:10px;">
          <div class="conv-avatar">${avHtml}</div>
          <div><div style="font-weight:600;font-size:14px;">${titleLine}</div><div class="muted-small">${subLine}</div></div>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn-ghost" data-act="view" style="padding:7px 10px;font-size:12px;">Profile</button>
          <button class="btn-primary" data-act="msg" style="padding:7px 12px;font-size:12px;">Message</button>
        </div>
      `;
      card.querySelector('[data-act="view"]').onclick = () => openPublicProfileViewer(u.username);
      card.querySelector('[data-act="msg"]').onclick = async () => {
        const conv = await engine.startDm(u.username);
        activeConvId = conv.id;
        switchTab("chats");
      };
      peopleListEl.appendChild(card);
    }
  } catch {
    peopleListEl.innerHTML = `<p class="muted-small">People discovery requires Online mode.</p>`;
  }
}
peopleSearchInput.oninput = renderPeople;

/* ---------------- STORAGE & SYNC VIEW ---------------- */

async function renderSyncView() {
  const metrics = await engine.getStorageMetrics();
  const outbox = await engine.getOutbox();
  const quotaStr = metrics.quota ? `${formatBytes(metrics.usage || 0)} / ${formatBytes(metrics.quota)}` : "Unavailable in this browser";

  syncWrap.innerHTML = `
    <div class="section-card">
      <h3 style="margin:0;">Connection &amp; Synchronisation</h3>
      <p class="muted-small">Current State: <strong>${escapeHtml(engine.mode.toUpperCase())}</strong> · Data Used: <strong>${formatBytes(metrics.bytesUsed)}</strong> · Bandwidth Saved: <strong>${formatBytes(metrics.bytesSaved)}</strong></p>
      <p class="muted-small"><strong>Local Storage (IndexedDB):</strong> Keeps your messages, drafts, and outbox offline on this device. <strong>Cloud Backup (Turso):</strong> Syncs when connected so data persists across devices.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn-primary" id="syncNowBtn" style="padding:7px 14px;font-size:12px;">${icons.refreshCw(13)} Sync &amp; Flush Now</button>
      </div>
    </div>

    <div class="section-card">
      <h3 style="margin:0;">Outbox Queue (${outbox.length})</h3>
      ${outbox.length === 0
        ? '<p class="muted-small">All messages and reactions are synchronised.</p>'
        : outbox.map((item) => `
          <div class="search-user-row">
            <div style="min-width:0;">
              <div><strong>${escapeHtml(item.kind)}</strong> · <span class="status-badge ${item.status || "pending"}">${escapeHtml(item.status || "pending")}</span></div>
              <div class="muted-small">${formatTime(item.createdAt)} · ${escapeHtml((item.payload?.text || "").slice(0, 50))}</div>
            </div>
            <div style="display:flex;gap:6px;">
              <button class="mini-btn" data-retry="${escapeHtml(item.outboxId)}">Retry</button>
              <button class="mini-btn" style="color:var(--rose);" data-cancel="${escapeHtml(item.outboxId)}">Cancel</button>
            </div>
          </div>
        `).join("")}
    </div>

    <div class="section-card">
      <h3 style="margin:0;">Local Storage Management</h3>
      <div class="perk-list">
        <div>Browser Quota Usage: <strong>${quotaStr}</strong></div>
        <div>Local Messages Stored: <strong>${metrics.localMessages}</strong> (with <strong>${metrics.localMediaCount}</strong> media attachments)</div>
        <div>Cached Feed Posts: <strong>${metrics.localFeeds}</strong></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn-ghost" id="clearCacheBtn">Clear App &amp; Feed Cache</button>
        <button class="btn-ghost" id="clearLocalMsgsBtn" style="color:var(--rose);">Delete Local Messages</button>
      </div>
    </div>
  `;

  $("#syncNowBtn", syncWrap).onclick = async () => { await engine.evaluateConnection(); renderSyncView(); showToast("Sync triggered", "success"); };
  $("#clearCacheBtn", syncWrap).onclick = async () => { await engine.clearLocalCacheOnly(); renderSyncView(); showToast("Cache cleared", "success"); };
  $("#clearLocalMsgsBtn", syncWrap).onclick = async () => { await engine.deleteAllLocalMessages(); renderSyncView(); showToast("Local messages deleted", "success"); };
  syncWrap.querySelectorAll("[data-retry]").forEach((b) => { b.onclick = () => engine.retryOutboxItem(b.dataset.retry); });
  syncWrap.querySelectorAll("[data-cancel]").forEach((b) => { b.onclick = () => engine.cancelOutboxItem(b.dataset.cancel); });
}

/* ---------------- SETTINGS & PRIVACY VIEW ---------------- */

function renderSettingsView() {
  const u = engine.user;
  const s = u.settings || {};
  settingsWrap.innerHTML = `
    <div class="section-card">
      <h3 style="margin:0;">Privacy &amp; Messaging Controls</h3>
      <label class="checkbox-row"><input type="checkbox" id="setReadReceipts" ${s.readReceipts !== false ? "checked" : ""} /> <span>Send Read Receipts</span></label>
      <label class="checkbox-row"><input type="checkbox" id="setOnlineStatus" ${s.showOnlineStatus !== false ? "checked" : ""} /> <span>Show Online / Last Seen Status</span></label>
      <label class="checkbox-row"><input type="checkbox" id="setNotifs" ${s.notificationsEnabled !== false ? "checked" : ""} /> <span>Enable In-App Notifications</span></label>
      <button class="btn-primary" id="savePrivacySettingsBtn" style="align-self:flex-start;">Save Privacy Preferences</button>
    </div>

    <div class="section-card">
      <h3 style="margin:0;">Stacey — Xytrox AI Controls</h3>
      <p class="muted-small">Stacey is completely optional and never accesses your private DMs, files, or groups—she only sees messages you send directly in her dedicated AI chat.</p>
      <label class="checkbox-row"><input type="checkbox" id="setEnableStacey" ${s.enableStacey !== false ? "checked" : ""} /> <span>Enable Stacey AI Assistant</span></label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn-ghost" id="clearStaceyBtn">Clear Stacey AI History</button>
      </div>
    </div>

    <div class="section-card">
      <h3 style="margin:0;">Security, Encryption &amp; Account Data</h3>
      <p class="muted-small">Traffic is protected over HTTPS/TLS in transit, passwords use salted scrypt hashing, and server-side checks enforce group and DM permissions. Local offline messages are isolated per-user in IndexedDB.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn-ghost" id="exportDataBtn">Export My Data (JSON)</button>
        <button class="btn-ghost" id="logoutAllBtn">Log Out All Devices</button>
        <button class="btn-ghost" id="deleteAccBtn" style="color:var(--rose);">Delete My Account</button>
      </div>
    </div>
  `;

  $("#savePrivacySettingsBtn", settingsWrap).onclick = async () => {
    const res = await engine.apiFetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: u.username,
        settings: {
          readReceipts: $("#setReadReceipts", settingsWrap).checked,
          showOnlineStatus: $("#setOnlineStatus", settingsWrap).checked,
          notificationsEnabled: $("#setNotifs", settingsWrap).checked,
          enableStacey: $("#setEnableStacey", settingsWrap).checked
        }
      })
    });
    const d = await res.json();
    if (res.ok) { await engine.updateUser(d.user); await engine.syncFromServer(); showToast("Settings saved", "success"); }
  };

  $("#setEnableStacey", settingsWrap).onchange = () => $("#savePrivacySettingsBtn", settingsWrap).click();
  $("#clearStaceyBtn", settingsWrap).onclick = async () => {
    await engine.clearConversationHistory(engine.staceyDmId());
    showToast("Stacey AI history cleared", "success");
  };
  $("#exportDataBtn", settingsWrap).onclick = () => {
    window.open(`/api/account/export?username=${encodeURIComponent(u.username)}`, "_blank");
  };
  $("#logoutAllBtn", settingsWrap).onclick = async () => {
    await engine.apiFetch("/api/auth/logout-all", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: u.username })
    });
    await engine.logout();
    screenMode = "landing";
    renderExperience();
  };
  $("#deleteAccBtn", settingsWrap).onclick = () => {
    openModal(`
      <h3>Delete Account Permanently?</h3>
      <p>This deletes @${escapeHtml(u.username)}, your messages, and local data. This cannot be undone.</p>
      <div class="modal-actions">
        <button class="btn-ghost" id="mC">Cancel</button>
        <button class="btn-primary" id="mDel" style="background:var(--rose);">Delete Forever</button>
      </div>
    `);
    $("#mC", appModalCard).onclick = closeModal;
    $("#mDel", appModalCard).onclick = async () => {
      await engine.apiFetch("/api/auth/delete", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: u.username })
      });
      closeModal();
      await engine.logout();
      screenMode = "landing";
      renderExperience();
    };
  };
}

/* ---------------- MODALS & GROUP SETTINGS ---------------- */

function openModal(html) {
  appModalCard.innerHTML = html;
  appModal.classList.remove("hidden");
}

function closeModal() {
  appModal.classList.add("hidden");
  appModalCard.innerHTML = "";
}

appModal.addEventListener("click", (e) => { if (e.target === appModal) closeModal(); });

function openPhotoLightbox(url, title) {
  openModal(`
    <h3>${escapeHtml(title)}</h3>
    <img src="${escapeHtml(url)}" alt="${escapeHtml(title)}" style="width:100%;max-height:65vh;object-fit:contain;border-radius:12px;" />
    <div class="modal-actions"><button class="btn-primary" id="mClose">Close</button></div>
  `);
  $("#mClose", appModalCard).onclick = closeModal;
}

activeAvatar.onclick = () => {
  const conv = conversations.find((c) => c.id === activeConvId);
  if (conv?.photoUrl) openPhotoLightbox(conv.photoUrl, conv.title);
  else if (conv?.type === "dm") {
    const peer = (conv.participants || []).find((p) => p !== engine.user?.username && p !== "stacey");
    if (peer) openPublicProfileViewer(peer);
  }
};

renamePeerBtn.onclick = () => {
  const conv = conversations.find((c) => c.id === activeConvId);
  const peer = conv?.peerUsername || (conv?.participants || []).find((p) => p !== engine.user?.username && p !== "stacey");
  if (!peer) return;
  const current = engine.user?.contactAliases?.[peer] || "";
  openModal(`
    <h3>Save Custom Name for @${escapeHtml(peer)}</h3>
    <p>Only you will see this name in your chats. Leave blank to reset.</p>
    <input id="dmAliasInput" class="input-field" value="${escapeHtml(current)}" placeholder="e.g. Bestie or Study Partner" />
    <div class="auth-error" id="modalErr"></div>
    <div class="modal-actions"><button class="btn-ghost" id="mCancel">Cancel</button><button class="btn-primary" id="mSave">Save Name</button></div>
  `);
  $("#mCancel", appModalCard).onclick = closeModal;
  $("#mSave", appModalCard).onclick = async () => {
    try { await engine.setContactAlias(peer, $("#dmAliasInput", appModalCard).value); closeModal(); }
    catch (err) { $("#modalErr", appModalCard).textContent = err.message; }
  };
};

groupInfoBtn.onclick = () => {
  const grp = conversations.find((c) => c.id === activeConvId);
  if (!grp) return;
  const myAlias = grp.memberAliases?.[engine.user?.username] || "";
  const isAdmin = (grp.admins || []).includes(engine.user?.username);
  openModal(`
    <h3>${escapeHtml(grp.title)} · Group Settings</h3>
    <p>${escapeHtml(grp.description || grp.subtitle || "")}</p>
    <div style="display:flex;align-items:center;gap:14px;">
      <div class="conv-avatar clickable" id="grpPhotoPreview" style="width:64px;height:64px;font-size:20px;">
        ${grp.photoUrl ? `<img src="${escapeHtml(grp.photoUrl)}" alt="" />` : escapeHtml(grp.avatar)}
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;">
        <input type="file" id="grpPhotoFile" accept="image/*" class="hidden" />
        <button class="btn-primary" id="grpPhotoUploadBtn" style="padding:7px 12px;font-size:12px;">Upload Group Photo</button>
        ${grp.photoUrl ? '<button class="btn-ghost" id="grpPhotoViewBtn" style="padding:5px 10px;font-size:12px;">View Full Photo</button>' : ""}
      </div>
    </div>
    <div class="perk-list">
      <strong>Group Details &amp; Permissions:</strong>
      <input id="grpTitleInput" class="input-field" value="${escapeHtml(grp.title.replace(/^#\s*/, ""))}" placeholder="Group name" style="padding:7px 10px;font-size:12.5px;" />
      <input id="grpDescInput" class="input-field" value="${escapeHtml(grp.description || "")}" placeholder="Group description" style="padding:7px 10px;font-size:12.5px;" />
      <input id="grpAnnounceInput" class="input-field" value="${escapeHtml(grp.announcement || "")}" placeholder="Group announcement banner (optional)" style="padding:7px 10px;font-size:12.5px;" />
      ${isAdmin ? `
        <select id="grpInvPolicy" class="input-field" style="padding:7px 10px;font-size:12.5px;">
          <option value="all-members" ${grp.invitePolicy !== "admins-only" ? "selected" : ""}>All members can invite</option>
          <option value="admins-only" ${grp.invitePolicy === "admins-only" ? "selected" : ""}>Only Admins can invite</option>
        </select>
      ` : ""}
      ${grp.inviteCode ? `<div class="muted-small">Invite Code: <strong>${escapeHtml(grp.inviteCode)}</strong></div>` : ""}
      <button type="button" class="mini-btn" id="saveGrpSettingsBtn" style="align-self:flex-start;">Save Group Settings</button>
    </div>
    <div class="perk-list">
      <strong>My Unique Name in This Group:</strong>
      <div class="muted-small">Unique in this group. Only Xytrox Learn Pro members see your actual @username.</div>
      <div style="display:flex;gap:6px;">
        <input id="grpAliasInput" class="input-field" value="${escapeHtml(myAlias)}" placeholder="Unique group name" style="padding:7px 10px;font-size:12.5px;" />
        <button type="button" class="mini-btn" id="saveGrpAliasBtn">Save</button>
      </div>
    </div>
    <div class="perk-list">
      <strong>Group Members (${(grp.members || []).length}):</strong>
      <div id="grpMembersList" class="search-results" style="max-height:170px;"><span class="muted-small">Loading members…</span></div>
    </div>
    <div class="auth-error" id="modalErr"></div>
    <div class="modal-actions">
      <button class="btn-ghost" id="leaveGrpBtn" style="color:var(--rose);margin-right:auto;">Leave Group</button>
      <button class="btn-ghost" id="mClose">Close</button>
    </div>
  `);

  $("#mClose", appModalCard).onclick = closeModal;
  $("#saveGrpSettingsBtn", appModalCard).onclick = async () => {
    try {
      await engine.updateGroupSettings(grp.id, {
        title: $("#grpTitleInput", appModalCard).value,
        description: $("#grpDescInput", appModalCard).value,
        announcement: $("#grpAnnounceInput", appModalCard).value,
        invitePolicy: $("#grpInvPolicy", appModalCard)?.value
      });
      closeModal();
      showToast("Group settings updated", "success");
    } catch (err) { $("#modalErr", appModalCard).textContent = err.message; }
  };
  $("#saveGrpAliasBtn", appModalCard).onclick = async () => {
    try { await engine.setGroupAlias(grp.id, $("#grpAliasInput", appModalCard).value); closeModal(); }
    catch (err) { $("#modalErr", appModalCard).textContent = err.message; }
  };
  $("#leaveGrpBtn", appModalCard).onclick = async () => {
    await engine.leaveGroup(grp.id);
    activeConvId = engine.staceyDmId();
    closeModal();
    await renderConversations();
    await renderMessages();
  };
  if ($("#grpPhotoViewBtn", appModalCard)) $("#grpPhotoViewBtn", appModalCard).onclick = () => openPhotoLightbox(grp.photoUrl, grp.title);
  $("#grpPhotoUploadBtn", appModalCard).onclick = () => $("#grpPhotoFile", appModalCard).click();
  $("#grpPhotoFile", appModalCard).onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > MAX_MEDIA_BYTES) { $("#modalErr", appModalCard).textContent = "Photo exceeds 25 MB limit."; return; }
    try { const up = await engine.uploadMedia(file, file.name); await engine.updateGroupPhoto(grp.id, up.url); closeModal(); }
    catch (err) { $("#modalErr", appModalCard).textContent = err.message; }
  };

  (async () => {
    const listEl = $("#grpMembersList", appModalCard);
    try {
      const res = await engine.apiFetch(`/api/groups/${encodeURIComponent(grp.id)}/members?viewer=${encodeURIComponent(engine.user.username)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      listEl.innerHTML = "";
      for (const m of data.members || []) {
        const row = document.createElement("div");
        row.className = "search-user-row";
        const avHtml = m.photoUrl ? `<img src="${escapeHtml(m.photoUrl)}" alt="" />` : escapeHtml(m.avatar);
        const handleText = m.username ? ` (@${escapeHtml(m.username)})` : "";
        const roleTag = m.isAdmin ? ' <span class="scholar-tag">Admin</span>' : (m.isModerator ? ' <span class="scholar-tag">Mod</span>' : "");
        const selfTag = m.isSelf ? ' <span class="muted-small">(You)</span>' : "";
        row.innerHTML = `<div style="display:flex;align-items:center;gap:8px;min-width:0;"><div class="conv-avatar" style="width:26px;height:26px;font-size:10.5px;">${avHtml}</div><span><strong>${escapeHtml(m.displayName)}</strong>${handleText}${roleTag}${selfTag}</span></div>`;
        const btns = document.createElement("div");
        btns.style.display = "flex";
        btns.style.gap = "4px";
        if (m.username && !m.isSelf) {
          const v = document.createElement("button");
          v.className = "mini-btn";
          v.textContent = "Profile";
          v.onclick = () => openPublicProfileViewer(m.username);
          btns.appendChild(v);
        }
        if (isAdmin && !m.isSelf && !m.isAdmin && m.username) {
          const kick = document.createElement("button");
          kick.className = "mini-btn";
          kick.style.color = "var(--rose)";
          kick.textContent = "Remove";
          kick.onclick = async () => {
            await engine.apiFetch(`/api/groups/${encodeURIComponent(grp.id)}/kick`, {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ username: engine.user.username, targetUsername: m.username })
            });
            closeModal();
            await engine.syncFromServer();
          };
          btns.appendChild(kick);
        }
        row.appendChild(btns);
        listEl.appendChild(row);
      }
    } catch {
      listEl.innerHTML = (grp.members || []).map((u) => `<div class="search-user-row"><span>@${escapeHtml(u)}</span></div>`).join("");
    }
  })();
};

newGroupBtn.onclick = () => {
  let groupPhotoUrl = "";
  openModal(`
    <h3>Create a New Group</h3>
    <p>You start as Admin. Other members join by permission invite or invite code.</p>
    <input id="modalGroupTitle" class="input-field" placeholder="e.g. algorithms-study" />
    <div style="display:flex;align-items:center;gap:10px;">
      <input type="file" id="newGrpPhotoFile" accept="image/*" class="hidden" />
      <button type="button" class="mini-btn" id="newGrpPhotoBtn">${icons.camera(13)} Upload Group Photo</button>
      <span id="newGrpPhotoStatus" class="muted-small"></span>
    </div>
    <div class="auth-error" id="modalErr"></div>
    <div class="modal-actions"><button class="btn-ghost" id="mCancel">Cancel</button><button class="btn-primary" id="mConfirm">Create Group</button></div>
  `);
  $("#mCancel", appModalCard).onclick = closeModal;
  $("#newGrpPhotoBtn", appModalCard).onclick = () => $("#newGrpPhotoFile", appModalCard).click();
  $("#newGrpPhotoFile", appModalCard).onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > MAX_MEDIA_BYTES) { $("#modalErr", appModalCard).textContent = "Photo exceeds 25 MB."; return; }
    const up = await engine.uploadMedia(file, file.name);
    groupPhotoUrl = up.url;
    $("#newGrpPhotoStatus", appModalCard).textContent = `Selected: ${file.name}`;
  };
  $("#mConfirm", appModalCard).onclick = async () => {
    try {
      const group = await engine.createGroup($("#modalGroupTitle", appModalCard).value.trim(), groupPhotoUrl);
      activeConvId = group.id;
      switchTab("chats");
      closeModal();
    } catch (err) { $("#modalErr", appModalCard).textContent = err.message; }
  };
};

joinCodeBtn.onclick = () => {
  openModal(`
    <h3>Join Group via Invite Code</h3>
    <input id="joinCodeInput" class="input-field" placeholder="Enter group invite code…" />
    <div class="auth-error" id="modalErr"></div>
    <div class="modal-actions"><button class="btn-ghost" id="mCancel">Cancel</button><button class="btn-primary" id="mJoin">Join</button></div>
  `);
  $("#mCancel", appModalCard).onclick = closeModal;
  $("#mJoin", appModalCard).onclick = async () => {
    try {
      const grp = await engine.joinGroupByCode($("#joinCodeInput", appModalCard).value.trim());
      activeConvId = grp.id;
      closeModal();
      switchTab("chats");
    } catch (err) { $("#modalErr", appModalCard).textContent = err.message; }
  };
};

newDmBtn.onclick = () => {
  openModal(`
    <h3>Start Direct Message</h3>
    <p>Enter any registered XY Chat username.</p>
    <input id="modalDmUser" class="input-field" placeholder="Search @username…" />
    <div class="search-results" id="dmSearchResults"></div>
    <div class="auth-error" id="modalErr"></div>
    <div class="modal-actions"><button class="btn-ghost" id="mCancel">Cancel</button><button class="btn-primary" id="mConfirm">Start DM</button></div>
  `);
  $("#mCancel", appModalCard).onclick = closeModal;
  const input = $("#modalDmUser", appModalCard);
  const resultsEl = $("#dmSearchResults", appModalCard);
  const runSearch = async () => {
    try {
      const res = await engine.apiFetch(`/api/users/search?q=${encodeURIComponent(input.value)}&exclude=${encodeURIComponent(engine.user.username)}`);
      const data = await res.json();
      resultsEl.innerHTML = "";
      for (const u of data.users || []) {
        const row = document.createElement("div");
        row.className = "search-user-row";
        row.innerHTML = `<span>${u.isPrivate ? `@${escapeHtml(u.username)} ${icons.lock(12)}` : `<strong>${escapeHtml(u.name)}</strong> (@${escapeHtml(u.username)})`}</span>`;
        const pick = document.createElement("button");
        pick.className = "mini-btn";
        pick.textContent = "Message";
        pick.onclick = async () => { const c = await engine.startDm(u.username); activeConvId = c.id; switchTab("chats"); closeModal(); };
        row.appendChild(pick);
        resultsEl.appendChild(row);
      }
    } catch {}
  };
  input.oninput = runSearch;
  runSearch();
  $("#mConfirm", appModalCard).onclick = async () => {
    try { const c = await engine.startDm(input.value); activeConvId = c.id; switchTab("chats"); closeModal(); }
    catch (err) { $("#modalErr", appModalCard).textContent = err.message; }
  };
};

inviteMemberBtn.onclick = () => {
  openModal(`
    <h3>Invite Member to Group</h3>
    <p>They will receive a permission request and must Accept before joining.</p>
    <input id="modalInviteUser" class="input-field" placeholder="Search @username…" />
    <div class="search-results" id="invSearchResults"></div>
    <div class="auth-error" id="modalErr"></div>
    <div class="modal-actions"><button class="btn-ghost" id="mCancel">Cancel</button><button class="btn-primary" id="mConfirm">Send Invite</button></div>
  `);
  $("#mCancel", appModalCard).onclick = closeModal;
  const input = $("#modalInviteUser", appModalCard);
  const resultsEl = $("#invSearchResults", appModalCard);
  const runSearch = async () => {
    try {
      const res = await engine.apiFetch(`/api/users/search?q=${encodeURIComponent(input.value)}&exclude=${encodeURIComponent(engine.user.username)}`);
      const data = await res.json();
      resultsEl.innerHTML = "";
      for (const u of data.users || []) {
        const row = document.createElement("div");
        row.className = "search-user-row";
        row.innerHTML = `<span>@${escapeHtml(u.username)}</span>`;
        const pick = document.createElement("button");
        pick.className = "mini-btn";
        pick.textContent = "Invite";
        pick.onclick = async () => {
          try { await engine.inviteToGroup(activeConvId, u.username); closeModal(); showToast("Invite sent", "success"); }
          catch (err) { $("#modalErr", appModalCard).textContent = err.message; }
        };
        row.appendChild(pick);
        resultsEl.appendChild(row);
      }
    } catch {}
  };
  input.oninput = runSearch;
  runSearch();
  $("#mConfirm", appModalCard).onclick = async () => {
    try { await engine.inviteToGroup(activeConvId, input.value); closeModal(); showToast("Invite sent", "success"); }
    catch (err) { $("#modalErr", appModalCard).textContent = err.message; }
  };
};

/* ---------------- CAMERA / MEDIA / VOICE ---------------- */

attachBtn.onclick = () => mediaFileInput.click();
mediaFileInput.onchange = async () => {
  const file = mediaFileInput.files[0];
  if (!file) return;
  if (file.size > MAX_MEDIA_BYTES) { showToast("File exceeds 25 MB limit.", "error"); mediaFileInput.value = ""; return; }
  try {
    showToast(`Preparing ${file.name}…`);
    const uploaded = await engine.uploadMedia(file, file.name);
    setPendingAttachment(uploaded);
  } catch (err) { showToast(err.message, "error"); }
  mediaFileInput.value = "";
};

cameraBtn.onclick = async () => {
  if (!navigator.mediaDevices?.getUserMedia) { mediaFileInput.click(); return; }
  let stream = null, vidRec = null, chunks = [];
  openModal(`
    <h3>Camera · Photo or Short Video (≤25 MB)</h3>
    <video id="camPreview" autoplay muted playsinline style="width:100%;border-radius:12px;background:#000;max-height:260px;"></video>
    <div class="auth-error" id="camErr"></div>
    <div class="modal-actions" style="flex-wrap:wrap;">
      <button class="btn-ghost" id="camCancel">Cancel</button>
      <button class="btn-primary" id="camSnap">${icons.camera(14)} Snap Photo</button>
      <button class="btn-primary" id="camRec">Record Video</button>
    </div>
  `);
  const stopStream = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); };
  $("#camCancel", appModalCard).onclick = () => { stopStream(); closeModal(); };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    $("#camPreview", appModalCard).srcObject = stream;
  } catch {
    $("#camErr", appModalCard).textContent = "Camera unavailable — use the attach button to choose a file.";
    $("#camSnap", appModalCard).disabled = true;
    $("#camRec", appModalCard).disabled = true;
    return;
  }
  $("#camSnap", appModalCard).onclick = () => {
    const video = $("#camPreview", appModalCard);
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    canvas.getContext("2d").drawImage(video, 0, 0);
    canvas.toBlob(async (blob) => {
      stopStream(); closeModal();
      if (blob) setPendingAttachment(await engine.uploadMedia(blob, `photo-${Date.now()}.png`));
    }, "image/png");
  };
  const recBtn = $("#camRec", appModalCard);
  recBtn.onclick = () => {
    if (vidRec && vidRec.state === "recording") { vidRec.stop(); recBtn.textContent = "Saving…"; return; }
    chunks = [];
    vidRec = new MediaRecorder(stream);
    vidRec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    vidRec.onstop = async () => {
      stopStream(); closeModal();
      const blob = new Blob(chunks, { type: "video/webm" });
      if (blob.size > MAX_MEDIA_BYTES) return showToast("Video exceeded 25 MB limit.", "error");
      setPendingAttachment(await engine.uploadMedia(blob, `video-${Date.now()}.webm`));
    };
    vidRec.start();
    recBtn.textContent = "⏹ Stop & Attach";
  };
};

voiceBtn.onclick = async () => {
  if (engine.mode === "offline") return;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return showToast("Microphone unavailable.", "error");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    voiceChunks = [];
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) voiceChunks.push(e.data); };
    mediaRecorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      clearInterval(voiceInterval);
      voiceRecBar.classList.add("hidden");
      if (voiceChunks.length === 0) return;
      const blob = new Blob(voiceChunks, { type: "audio/webm" });
      if (blob.size > MAX_MEDIA_BYTES) return showToast("Voice note exceeds 25 MB.", "error");
      const up = await engine.uploadMedia(blob, `voice-${Date.now()}.webm`);
      await engine.sendMessage({ conversationId: activeConvId, text: "Voice note", attachment: up });
    };
    mediaRecorder.start();
    voiceSeconds = 0;
    voiceTimer.textContent = "Recording 0:00…";
    voiceRecBar.classList.remove("hidden");
    voiceInterval = setInterval(() => {
      voiceSeconds += 1;
      voiceTimer.textContent = `Recording ${Math.floor(voiceSeconds / 60)}:${String(voiceSeconds % 60).padStart(2, "0")}…`;
    }, 1000);
  } catch { showToast("Microphone access denied.", "error"); }
};
voiceStopBtn.onclick = () => { if (mediaRecorder && mediaRecorder.state === "recording") mediaRecorder.stop(); };
voiceCancelBtn.onclick = () => {
  voiceChunks = [];
  if (mediaRecorder && mediaRecorder.state === "recording") {
    mediaRecorder.onstop = () => { clearInterval(voiceInterval); voiceRecBar.classList.add("hidden"); };
    mediaRecorder.stop();
  }
};

/* ---------------- PROFILE & LOGOUT ---------------- */

function openProfileModal() {
  const u = engine.user;
  let pendingPhotoUrl = u.photoUrl || "";
  openModal(`
    <h3>Profile · @${escapeHtml(u.username)}</h3>
    <div style="display:flex;align-items:center;gap:14px;">
      <div class="conv-avatar clickable" id="profAvatarPreview" style="width:60px;height:60px;font-size:19px;">
        ${u.photoUrl ? `<img src="${escapeHtml(u.photoUrl)}" alt="" />` : escapeHtml(u.avatar || "U")}
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;">
        <input type="file" id="profPhotoFile" accept="image/*" class="hidden" />
        <button type="button" class="mini-btn" id="profPhotoUploadBtn">${icons.camera(13)} Upload Profile Photo</button>
        ${u.photoUrl ? '<button type="button" class="btn-ghost" id="profPhotoViewBtn" style="padding:4px 10px;font-size:11.5px;">View Photo</button>' : ""}
      </div>
    </div>
    <div class="auth-form">
      <label>Display Name <input id="profName" class="input-field" value="${escapeHtml(u.name)}" /></label>
      <label>Bio <input id="profBio" class="input-field" value="${escapeHtml(u.bio || "")}" /></label>
      <label>Course of Study <input id="profCourse" class="input-field" value="${escapeHtml(u.courseOfStudy || "")}" placeholder="e.g. Computer Science" /></label>
      <label>
        Profile Visibility
        <select id="profVisibility" class="input-field">
          <option value="public" ${u.profileVisibility !== "private" ? "selected" : ""}>Public (others can see your profile info)</option>
          <option value="private" ${u.profileVisibility === "private" ? "selected" : ""}>Private (hide profile info from others)</option>
        </select>
      </label>
      <div class="perk-list">
        <strong>Xytrox Learn Account Verification:</strong>
        ${u.hasXytroxLearn
          ? `<div>✦ Verified &amp; linked to <strong>@${escapeHtml(u.xytroxLearnUsername)}</strong></div>
             <button type="button" class="mini-btn" id="unlinkLearnBtn" style="align-self:flex-start;color:var(--rose);">Unlink Account</button>`
          : `<div class="muted-small">Enter your Xytrox Learn username. A 6-digit code (valid 10 mins) will be sent to your Xytrox Learn notifications.</div>
             <div style="display:flex;gap:6px;">
               <input id="learnUserInput" class="input-field" value="${escapeHtml(sessionStorage.getItem("xy_pending_learn_user") || "")}" placeholder="Xytrox Learn @username" style="padding:7px 10px;font-size:12.5px;" />
               <button type="button" class="mini-btn" id="sendLearnCodeBtn">Send Code</button>
             </div>
             <div id="learnCodeStep" class="${sessionStorage.getItem("xy_pending_learn_user") ? "" : "hidden"}" style="display:flex;gap:6px;margin-top:4px;">
               <input id="learnCodeInput" class="input-field" placeholder="Enter 6-digit code" style="padding:7px 10px;font-size:12.5px;" />
               <button type="button" class="btn-primary" id="verifyLearnCodeBtn" style="padding:7px 12px;font-size:12px;">Verify</button>
             </div>
             <div id="learnStatusMsg" class="muted-small"></div>`
        }
      </div>
      <div class="auth-error" id="modalErr"></div>
    </div>
    <div class="modal-actions">
      <button class="btn-ghost" id="mLogout" style="color:var(--rose);margin-right:auto;">Log Out</button>
      <button class="btn-ghost" id="mCancel">Close</button>
      <button class="btn-primary" id="mSave">Save Profile</button>
    </div>
  `);
  $("#mCancel", appModalCard).onclick = closeModal;
  $("#mLogout", appModalCard).onclick = async () => { closeModal(); await handleLogout(); };
  if ($("#profPhotoViewBtn", appModalCard)) $("#profPhotoViewBtn", appModalCard).onclick = () => openPhotoLightbox(u.photoUrl, `@${u.username}`);
  $("#profPhotoUploadBtn", appModalCard).onclick = () => $("#profPhotoFile", appModalCard).click();
  $("#profPhotoFile", appModalCard).onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > MAX_MEDIA_BYTES) { $("#modalErr", appModalCard).textContent = "Photo exceeds 25 MB limit."; return; }
    try {
      const up = await engine.uploadMedia(file, file.name);
      pendingPhotoUrl = up.url;
      $("#profAvatarPreview", appModalCard).innerHTML = `<img src="${escapeHtml(pendingPhotoUrl)}" alt="" />`;
    } catch (err) { $("#modalErr", appModalCard).textContent = err.message; }
  };
  if ($("#unlinkLearnBtn", appModalCard)) {
    $("#unlinkLearnBtn", appModalCard).onclick = async () => {
      const r = await engine.apiFetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: u.username, unlinkXytroxLearn: true }) });
      const d = await r.json();
      if (r.ok) { await rememberKnownAccount(d.user); await engine.updateUser(d.user); openProfileModal(); }
    };
  }
  if ($("#sendLearnCodeBtn", appModalCard)) {
    $("#sendLearnCodeBtn", appModalCard).onclick = async () => {
      const errEl = $("#modalErr", appModalCard), statusEl = $("#learnStatusMsg", appModalCard);
      errEl.textContent = ""; statusEl.textContent = "";
      const learnUsername = $("#learnUserInput", appModalCard).value.trim();
      try {
        const res = await engine.apiFetch("/api/xytrox-learn/request-code", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ xyUsername: u.username, learnUsername })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Denied");
        statusEl.textContent = data.message;
        sessionStorage.setItem("xy_pending_learn_user", learnUsername);
        $("#learnCodeStep", appModalCard).classList.remove("hidden");
      } catch (err) { errEl.textContent = err.message; }
    };
    $("#verifyLearnCodeBtn", appModalCard).onclick = async () => {
      const errEl = $("#modalErr", appModalCard);
      errEl.textContent = "";
      try {
        const res = await engine.apiFetch("/api/xytrox-learn/verify-code", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ xyUsername: u.username, learnUsername: $("#learnUserInput", appModalCard).value.trim(), code: $("#learnCodeInput", appModalCard).value.trim() })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Verification denied");
        sessionStorage.removeItem("xy_pending_learn_user");
        await rememberKnownAccount(data.user);
        await engine.updateUser(data.user);
        openProfileModal();
      } catch (err) { errEl.textContent = err.message; }
    };
  }
  $("#mSave", appModalCard).onclick = async () => {
    try {
      const res = await engine.apiFetch("/api/profile", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: u.username,
          name: $("#profName", appModalCard).value,
          bio: $("#profBio", appModalCard).value,
          courseOfStudy: $("#profCourse", appModalCard).value,
          profileVisibility: $("#profVisibility", appModalCard).value,
          photoUrl: pendingPhotoUrl
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      await rememberKnownAccount(data.user);
      await engine.updateUser(data.user);
      closeModal();
      showToast("Profile updated", "success");
    } catch (err) { $("#modalErr", appModalCard).textContent = err.message; }
  };
}
openProfileBtn.onclick = openProfileModal;

async function handleLogout() {
  openModal(`
    <h3>Log Out of XY Chat?</h3>
    <p>Are you sure you want to log out of <strong>@${escapeHtml(engine.user?.username || "your account")}</strong>? Any queued offline messages remain saved locally.</p>
    <div class="modal-actions">
      <button class="btn-ghost" id="mCancelLogout">Cancel</button>
      <button class="btn-primary" id="mConfirmLogout" style="background:var(--rose);">Yes, Log Out</button>
    </div>
  `);
  $("#mCancelLogout", appModalCard).onclick = closeModal;
  $("#mConfirmLogout", appModalCard).onclick = async () => {
    closeModal();
    await engine.logout();
    activeConvId = null;
    activeTab = "chats";
    screenMode = "landing";
    renderExperience();
  };
}
logoutBtn.onclick = handleLogout;

function autoResizeComposer() {
  messageInput.style.height = "auto";
  messageInput.style.height = `${Math.min(messageInput.scrollHeight, 120)}px`;
}

messageInput.addEventListener("input", () => {
  autoResizeComposer();
  if (activeConvId) {
    engine.setDraft(activeConvId, messageInput.value);
    engine.sendTyping(activeConvId, Boolean(messageInput.value.trim()));
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => engine.sendTyping(activeConvId, false), 2500);
  }
});

messageInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    composerForm.requestSubmit();
  }
});

composerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = messageInput.value.trim();
  if (!text && !pendingAttachment) return;
  messageInput.value = "";
  autoResizeComposer();
  const replyTo = pendingReplyTo;
  const attachment = pendingAttachment;
  pendingReplyTo = null;
  replyPreviewBar.classList.add("hidden");
  setPendingAttachment(null);
  engine.sendTyping(activeConvId, false);
  await engine.sendMessage({ conversationId: activeConvId, text, attachment, replyTo });
});

modeSelect.addEventListener("change", () => engine.setManualMode(modeSelect.value));
searchInput.addEventListener("input", () => renderConversations());
themeToggle.addEventListener("click", () => {
  const html = document.documentElement;
  html.dataset.theme = html.dataset.theme === "dark" ? "light" : "dark";
});
mobileMenuBtn.addEventListener("click", () => sidebar.classList.toggle("open"));

async function bootAppUI() {
  if (!activeConvId) activeConvId = engine.staceyDmId();
  renderUserCard();
  updateModeUI();
  updateNotifBadge();
  await renderInvites();
  await renderConversations();
  await renderMessages();
  messageInput.value = engine.getDraft(activeConvId);
  autoResizeComposer();
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

await engine.init();
if (engine.user) {
  activeConvId = engine.staceyDmId();
  screenMode = "app";
  renderExperience();
  await bootAppUI();
} else {
  screenMode = "landing";
  renderExperience();
}
