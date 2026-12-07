import { XyOfflineEngine, MAX_MEDIA_BYTES } from "./offlineEngine.js";

const $ = (sel, root = document) => root.querySelector(sel);

const experienceOverlay = $("#experienceOverlay");
const groupListEl = $("#groupList");
const dmListEl = $("#dmList");
const invitesSection = $("#invitesSection");
const invitesList = $("#invitesList");
const inviteBadge = $("#inviteBadge");
const messagesWrap = $("#messagesWrap");
const feedsWrap = $("#feedsWrap");
const peopleWrap = $("#peopleWrap");
const composerWrap = $("#composerWrap");
const activeAvatar = $("#activeAvatar");
const activeTitle = $("#activeTitle");
const activeSubtitle = $("#activeSubtitle");
const messageInput = $("#messageInput");
const composerForm = $("#composerForm");
const searchInput = $("#searchInput");
const modeSelect = $("#modeSelect");
const signalDot = $("#signalDot");
const signalLabel = $("#signalLabel");
const modeBanner = $("#modeBanner");
const outboxCountEl = $("#outboxCount");
const dataStatsEl = $("#dataStats");
const themeToggle = $("#themeToggle");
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
const feedMediaBtn = $("#feedMediaBtn");
const feedFileInput = $("#feedFileInput");
const feedMediaLabel = $("#feedMediaLabel");
const postFeedBtn = $("#postFeedBtn");
const feedsListEl = $("#feedsList");
const peopleSearchInput = $("#peopleSearchInput");
const peopleListEl = $("#peopleList");

let screenMode = "landing";
let activeTab = "chats";
let conversations = [];
let activeConvId = null;
let loadedAttachments = new Set();
let pendingFeedMedia = null;
let mediaRecorder = null;
let voiceChunks = [];
let voiceInterval = null;
let voiceSeconds = 0;
let deferredInstallPrompt = null;

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const btn = document.getElementById("installAppBtn");
  if (btn) btn.classList.remove("hidden");
});

const KNOWN_ACCOUNTS_KEY = "xy_chat_known_accounts";

async function sha256Hex(str) {
  if (crypto?.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(str || "")));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return "";
}

function getKnownAccounts() {
  try {
    return JSON.parse(localStorage.getItem(KNOWN_ACCOUNTS_KEY) || "{}");
  } catch {
    return {};
  }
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
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatStatus(msg) {
  if (msg.status === "queued") return { text: "⏳ Queued", cls: "queued" };
  if (msg.status === "sent-offline") return { text: "⚡ Sent Offline", cls: "sent-offline" };
  if (msg.status === "mesh-delivered" || msg.viaMesh) return { text: "⚡ Mesh delivered", cls: "mesh-delivered" };
  if (msg.status === "sending") return { text: "↗ Sending", cls: "" };
  if (msg.status === "read") return { text: "✓✓ Read", cls: "" };
  return { text: "✓ Delivered", cls: "" };
}

function setAvatarContent(el, convOrUser) {
  if (convOrUser?.photoUrl) {
    el.innerHTML = `<img src="${escapeHtml(convOrUser.photoUrl)}" alt="${escapeHtml(convOrUser.title || convOrUser.name || "Photo")}" />`;
  } else {
    el.textContent = convOrUser?.avatar || "#";
  }
}

const engine = new XyOfflineEngine(async (eventType) => {
  if (eventType === "session-expired") {
    await engine.logout();
    activeConvId = null;
    screenMode = "login";
    renderExperience();
    return;
  }
  if (screenMode !== "app") return;
  if (eventType === "mode") updateModeUI();
  if (eventType === "telemetry") updateTelemetryUI();
  if (eventType === "outbox") updateOutboxUI();
  if (eventType === "user") renderUserCard();
  if (eventType === "feeds") renderFeeds();
  if (eventType === "message" || eventType === "refresh") {
    renderInvites();
    renderConversations();
    renderMessages();
    updateOutboxUI();
    updateTelemetryUI();
  }
});

/* ---------------- EXPERIENCE OVERLAY ---------------- */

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
    <div class="aurora-bg">
      <div class="aurora-orb aurora-orb-1"></div>
      <div class="aurora-orb aurora-orb-2"></div>
    </div>
    <div class="landing-center">
      <div class="orbital-loader" style="margin-bottom:14px;">
        <div class="orbital-core" style="width:64px;height:64px;font-size:28px;border-radius:18px;">X</div>
      </div>
      <span class="badge-pill">✦ XY Chat · Pronounced "Zie Chat"</span>
      <h1 class="landing-headline">Welcome to <span class="gradient-text">XY Chat</span></h1>
      <p class="landing-sub">
        Private, offline-first social chat. Each account has its own isolated workspace, public/private profile controls, and verified Xytrox Learn integration.
      </p>
      <div class="landing-actions">
        <button class="btn-primary" id="goSignupBtn">Create Account →</button>
        <button class="btn-ghost" id="goLoginBtn">Log In</button>
        <button class="btn-ghost ${deferredInstallPrompt ? "" : "hidden"}" id="installAppBtn">⬇ Install App</button>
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
    <div class="aurora-bg">
      <div class="aurora-orb aurora-orb-1"></div>
      <div class="aurora-orb aurora-orb-2"></div>
    </div>
    <div class="auth-card">
      <span class="badge-pill">✦ XY Chat · Sign Up</span>
      <h2>Create Your XY Chat Account</h2>
      <p class="sub">Your chats and data stay private to your own account. You can link &amp; verify Xytrox Learn from your Profile.</p>
      <form id="signupForm" class="auth-form">
        <label>Username <input type="text" id="suUsername" class="input-field" placeholder="e.g. alex_study" required /></label>
        <label>Display Name <input type="text" id="suName" class="input-field" placeholder="e.g. Alex" required /></label>
        <label>Password / PIN <input type="password" id="suPassword" class="input-field" placeholder="Choose a password or PIN" required /></label>
        <label>Bio (optional) <input type="text" id="suBio" class="input-field" placeholder="On XY Chat" /></label>
        <label>
          Profile Privacy
          <select id="suVisibility" class="input-field">
            <option value="public">Public (others can view your profile info)</option>
            <option value="private">Private (hide profile info from others)</option>
          </select>
        </label>
        <div class="auth-error" id="suError"></div>
        <button type="submit" class="btn-primary">Sign Up &amp; Launch →</button>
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
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: $("#suUsername", experienceOverlay).value,
          name: $("#suName", experienceOverlay).value,
          password: $("#suPassword", experienceOverlay).value,
          bio: $("#suBio", experienceOverlay).value,
          profileVisibility: $("#suVisibility", experienceOverlay).value
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Sign up failed");
      await rememberKnownAccount(data.user, $("#suPassword", experienceOverlay).value);
      await engine.setUser(data.user);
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
    <div class="aurora-bg">
      <div class="aurora-orb aurora-orb-1"></div>
      <div class="aurora-orb aurora-orb-2"></div>
    </div>
    <div class="auth-card">
      <span class="badge-pill">✦ XY Chat · Log In</span>
      <h2>Welcome Back to XY Chat</h2>
      <p class="sub">Sign in to your own isolated XY Chat workspace.</p>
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
      await engine.setUser(data.user);
      activeConvId = engine.staceyDmId();
      screenMode = "loading";
      renderExperience();
    } catch (err) {
      // Allow offline login if account exists in local device vault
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
    `Opening private workspace for @${u?.username || "you"}…`,
    `Loading your isolated IndexedDB & Local Mesh…`,
    `Connecting Stacey AI Chatbot & Social Feeds…`,
    `Ready!`
  ];
  experienceOverlay.innerHTML = `
    <div class="aurora-bg">
      <div class="aurora-orb aurora-orb-1"></div>
      <div class="aurora-orb aurora-orb-2"></div>
    </div>
    <div class="loader-wrap">
      <div class="orbital-loader">
        <div class="orbital-ring"></div>
        <div class="orbital-ring orbital-ring-2"></div>
        <div class="orbital-core">X</div>
      </div>
      <h2 style="margin:0 0 8px;">Launching XY Chat</h2>
      <p id="loaderStatusText" style="color:var(--text-secondary);font-size:13.5px;min-height:22px;">${escapeHtml(stages[0])}</p>
      <div class="progress-track"><div class="progress-fill" id="loaderBar" style="width:15%"></div></div>
      <div id="loaderPct" style="font-size:12px;font-weight:700;color:var(--purple-300);">15%</div>
    </div>
  `;
  let step = 0;
  let pct = 15;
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
      }, 260);
    }
  }, 320);
}

/* ---------------- NAVIGATION & TABS ---------------- */

function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll(".nav-tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });

  messagesWrap.classList.toggle("hidden", tab !== "chats");
  composerWrap.classList.toggle("hidden", tab !== "chats");
  feedsWrap.classList.toggle("hidden", tab !== "feeds");
  peopleWrap.classList.toggle("hidden", tab !== "people");

  if (tab === "feeds") {
    activeAvatar.textContent = "📰";
    activeTitle.textContent = "XY Chat Feeds";
    activeSubtitle.textContent = "Posts from everyone on XY Chat (≤25 MB media)";
    renamePeerBtn.classList.add("hidden");
    groupInfoBtn.classList.add("hidden");
    inviteMemberBtn.classList.add("hidden");
    if (engine.mode !== "offline") {
      engine.fetchFeedsFromServer().then(() => renderFeeds());
    } else {
      renderFeeds();
    }
  } else if (tab === "people") {
    activeAvatar.textContent = "🧭";
    activeTitle.textContent = "Discover People";
    activeSubtitle.textContent = "Public profiles show info · Private profiles stay hidden";
    renamePeerBtn.classList.add("hidden");
    groupInfoBtn.classList.add("hidden");
    inviteMemberBtn.classList.add("hidden");
    renderPeople();
  } else {
    renderConversations();
    renderMessages();
  }
}

document.querySelectorAll(".nav-tab").forEach((btn) => {
  btn.onclick = () => {
    switchTab(btn.dataset.tab);
    sidebar.classList.remove("open");
  };
});

menuBackBtn.onclick = () => {
  if (sidebar.classList.contains("open")) {
    sidebar.classList.remove("open");
  } else if (activeTab !== "chats") {
    switchTab("chats");
  } else if (activeConvId !== engine.staceyDmId()) {
    activeConvId = engine.staceyDmId();
    renderConversations();
    renderMessages();
  }
};

headerBackBtn.onclick = () => {
  if (activeTab !== "chats") {
    switchTab("chats");
  } else if (window.innerWidth <= 780) {
    sidebar.classList.add("open");
  } else if (activeConvId !== engine.staceyDmId()) {
    activeConvId = engine.staceyDmId();
    renderConversations();
    renderMessages();
  }
};

/* ---------------- MAIN CHAT UI ---------------- */

function renderUserCard() {
  const u = engine.user;
  if (!u) return;
  setAvatarContent(userAvatar, u);
  userNameDisplay.innerHTML = `${escapeHtml(u.name)} ${u.hasXytroxLearn ? '<span class="scholar-tag" title="Verified Xytrox Learn">✦</span>' : ""}`;
  const vis = u.profileVisibility === "private" ? "🔒 Private" : "🌐 Public";
  userHandleDisplay.textContent = `@${u.username} · ${vis}`;
}

function updateModeUI() {
  const mode = engine.mode;
  signalDot.className = "dot";
  modeBanner.className = "mode-banner hidden";

  voiceBtn.disabled = mode === "offline";
  voiceBtn.title = mode === "offline"
    ? "Voice notes are only available in Online mode"
    : "Record voice note";

  offlineBehaviorBar.classList.toggle("hidden", mode !== "offline");
  optSendDirect.classList.toggle("active", engine.offlineBehavior === "send");
  optQueueLater.classList.toggle("active", engine.offlineBehavior === "queue");

  if (mode === "online") {
    signalLabel.textContent = "Online";
  } else if (mode === "low-signal") {
    signalDot.classList.add("low-signal");
    signalLabel.textContent = "Low Signal (2G)";
    modeBanner.textContent = "Low-Signal Data Saver active: compact delta sync, batched sends, and paused media until tapped.";
    modeBanner.classList.remove("hidden");
  } else {
    signalDot.classList.add("offline");
    signalLabel.textContent = "Offline Mesh";
    modeBanner.textContent = engine.offlineBehavior === "send"
      ? "Offline Mode (Direct Send): messages send immediately via Local Mesh without waiting."
      : "Offline Mode (Queue): messages are queued in Outbox until internet returns.";
    modeBanner.classList.remove("hidden");
    modeBanner.classList.add("offline");
  }
}

optSendDirect.onclick = () => engine.setOfflineBehavior("send");
optQueueLater.onclick = () => engine.setOfflineBehavior("queue");

async function updateOutboxUI() {
  const items = await engine.getOutbox();
  outboxCountEl.textContent = `${items.length} queued`;
}

function updateTelemetryUI() {
  dataStatsEl.textContent = `${formatBytes(engine.bytesUsed)} / ${formatBytes(engine.bytesSaved)}`;
}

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
    (c) => c.title.toLowerCase().includes(query) || (c.subtitle || "").toLowerCase().includes(query)
  );

  groupListEl.innerHTML = "";
  dmListEl.innerHTML = "";

  for (const conv of filtered) {
    const btn = document.createElement("button");
    btn.className = `conv-item ${conv.id === activeConvId ? "active" : ""}`;
    const avHtml = conv.photoUrl
      ? `<img src="${escapeHtml(conv.photoUrl)}" alt="" />`
      : escapeHtml(conv.avatar || "#");
    btn.innerHTML = `
      <div class="conv-avatar">${avHtml}</div>
      <div class="conv-meta">
        <div class="conv-title">${escapeHtml(conv.title)}</div>
        <div class="conv-sub">${escapeHtml(conv.subtitle || "")}</div>
      </div>
    `;
    btn.onclick = () => {
      activeConvId = conv.id;
      if (activeTab !== "chats") switchTab("chats");
      sidebar.classList.remove("open");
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
      activeSubtitle.textContent = active.subtitle || "";
      messageInput.placeholder = `Message ${active.title}…`;
      const isGrp = active.type === "group";
      const isPeerDm = active.type === "dm" && !active.id.startsWith("dm-stacey");
      renamePeerBtn.classList.toggle("hidden", !isPeerDm);
      inviteMemberBtn.classList.toggle("hidden", !isGrp);
      groupInfoBtn.classList.toggle("hidden", !isGrp);
    }
  }
}

function renderMediaNode(att, msgId) {
  const wrap = document.createElement("div");
  const isDeferred = engine.mode === "low-signal" && !loadedAttachments.has(msgId);
  const sizeLabel = att.sizeBytes ? formatBytes(att.sizeBytes) : `${att.sizeKb || 0} KB`;

  if (isDeferred) {
    wrap.className = "attachment-card";
    wrap.innerHTML = `<span>📎 ${escapeHtml(att.name)} (${sizeLabel})</span>`;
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
    wrap.innerHTML = `<span>📎 ${escapeHtml(att.name || "Attachment")} · ${sizeLabel}</span>`;
  }
  return wrap;
}

async function renderMessages() {
  const msgs = await engine.getMessages(activeConvId);
  messagesWrap.innerHTML = "";

  if (msgs.length === 0) {
    const empty = document.createElement("div");
    empty.style.cssText = "margin:auto;text-align:center;color:var(--text-muted);font-size:13px;";
    empty.textContent = "No messages yet. Say hi!";
    messagesWrap.appendChild(empty);
    return;
  }

  const activeConv = conversations.find((c) => c.id === activeConvId);
  const myGroupAlias = activeConv?.type === "group" ? (activeConv.memberAliases?.[engine.user?.username] || "") : "";

  for (const msg of msgs) {
    const isMine = msg.senderUsername === engine.user?.username || msg.senderId === engine.user?.id;
    const row = document.createElement("div");
    row.className = `msg-row ${isMine ? "mine" : ""}`;

    const sender = document.createElement("div");
    sender.className = "msg-sender";
    const badge = msg.senderHasXytroxLearn ? ' <span class="scholar-tag" title="Xytrox Learn Verified">✦</span>' : "";
    const myAlias = engine.user?.contactAliases?.[msg.senderUsername];
    const displayName = myAlias || msg.senderName;
    if (isMine) {
      sender.innerHTML = `${myGroupAlias ? `You (as ${escapeHtml(myGroupAlias)})` : "You"}${badge}`;
    } else if (msg.senderUsername) {
      sender.innerHTML = `${escapeHtml(displayName)} (@${escapeHtml(msg.senderUsername)})${badge}`;
    } else {
      sender.innerHTML = `${escapeHtml(displayName)}${badge}`;
    }
    row.appendChild(sender);

    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    if (msg.text) bubble.textContent = msg.text;
    if (msg.attachment) bubble.appendChild(renderMediaNode(msg.attachment, msg.id));
    row.appendChild(bubble);

    const footer = document.createElement("div");
    footer.className = "msg-footer";
    const st = formatStatus(msg);
    const metaSpan = document.createElement("span");
    metaSpan.innerHTML = `${formatTime(msg.createdAt)} · <span class="status-badge ${st.cls}">${st.text}</span>`;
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
    const quickReact = document.createElement("button");
    quickReact.className = "react-add";
    quickReact.textContent = "+😀";
    quickReact.title = "React with emoji";
    reactBar.appendChild(quickReact);

    if (isMine) {
      const delBtn = document.createElement("button");
      delBtn.className = "msg-delete-btn";
      delBtn.textContent = "🗑";
      delBtn.title = "Delete message";
      delBtn.onclick = () => engine.deleteMessage(msg.id);
      footer.appendChild(delBtn);
    }

    footer.appendChild(reactBar);
    row.appendChild(footer);

    const picker = document.createElement("div");
    picker.className = "emoji-picker-row hidden";
    for (const em of ["⚡", "❤️", "😂", "🔥", "👏", "👍", "😮", "🎓"]) {
      const eb = document.createElement("button");
      eb.className = "emoji-opt";
      eb.textContent = em;
      eb.onclick = () => {
        picker.classList.add("hidden");
        engine.toggleReaction(msg.id, em);
      };
      picker.appendChild(eb);
    }
    quickReact.onclick = () => picker.classList.toggle("hidden");
    row.appendChild(picker);

    messagesWrap.appendChild(row);
  }
  messagesWrap.scrollTop = messagesWrap.scrollHeight;
}

/* ---------------- FEEDS & PEOPLE (PUBLIC / PRIVATE PROFILES) ---------------- */

async function renderFeeds() {
  const feeds = await engine.getFeeds();
  feedsListEl.innerHTML = "";
  if (feeds.length === 0) {
    feedsListEl.innerHTML = `<p class="muted-small">No feed posts yet. Share the first update!</p>`;
    return;
  }

  for (const post of feeds) {
    const card = document.createElement("div");
    card.className = "feed-card";
    const liked = (post.likes || []).includes(engine.user?.username);
    const avHtml = post.authorPhotoUrl
      ? `<img src="${escapeHtml(post.authorPhotoUrl)}" alt="" />`
      : escapeHtml(post.authorAvatar || "U");
    card.innerHTML = `
      <div class="feed-author" style="cursor:pointer;" title="View profile">
        <div class="conv-avatar">${avHtml}</div>
        <div>
          <div style="font-weight:600;font-size:13.5px;">${escapeHtml(post.authorName)} ${post.authorHasXytroxLearn ? '<span class="scholar-tag">✦</span>' : ""}</div>
          <div class="muted-small">@${escapeHtml(post.authorUsername)} · ${formatTime(post.createdAt)}</div>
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

    const cmtInput = document.createElement("input");
    cmtInput.className = "input-field";
    cmtInput.style.cssText = "padding:6px 10px;font-size:12.5px;";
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
    alert("Media file exceeds the 25 MB maximum limit.");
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
  await engine.createFeedPost({ text, media: pendingFeedMedia });
  feedTextInput.value = "";
  pendingFeedMedia = null;
  feedMediaLabel.textContent = "";
  feedFileInput.value = "";
};

async function openPublicProfileViewer(username) {
  try {
    const res = await fetch(`/api/users/${encodeURIComponent(username)}/profile?viewer=${encodeURIComponent(engine.user.username)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load profile");
    const p = data.profile;

    const savedAlias = engine.user?.contactAliases?.[p.username] || "";
    const aliasSection = `
      <div class="perk-list" style="margin-top:4px;">
        <strong>Custom Contact Name (Only You See):</strong>
        <div style="display:flex;gap:6px;">
          <input id="aliasInput" class="input-field" value="${escapeHtml(savedAlias)}" placeholder="Save a custom name for @${escapeHtml(p.username)}" style="padding:7px 10px;font-size:12.5px;" />
          <button type="button" class="mini-btn" id="saveAliasBtn">Save</button>
        </div>
      </div>
    `;

    if (p.isPrivate) {
      openModal(`
        <h3>@${escapeHtml(p.username)}</h3>
        <div class="perk-list">
          <div>🔒 <strong>Private Profile</strong></div>
          <div>This user keeps their profile details private.</div>
        </div>
        ${aliasSection}
        <div class="modal-actions">
          <button class="btn-ghost" id="mClose">Close</button>
          <button class="btn-primary" id="mMsg">Message @${escapeHtml(p.username)}</button>
        </div>
      `);
    } else {
      const avHtml = p.photoUrl
        ? `<img src="${escapeHtml(p.photoUrl)}" alt="${escapeHtml(p.name)}" />`
        : escapeHtml(p.avatar);
      openModal(`
        <div style="display:flex;align-items:center;gap:12px;">
          <div class="conv-avatar clickable" id="pubProfAvatar" style="width:52px;height:52px;font-size:17px;">${avHtml}</div>
          <div>
            <h3 style="margin:0;">${escapeHtml(p.name)} ${p.hasXytroxLearn ? '<span class="scholar-tag">✦</span>' : ""}</h3>
            <div class="muted-small">@${escapeHtml(p.username)} · 🌐 Public Profile</div>
          </div>
        </div>
        <div class="perk-list">
          <div><strong>Bio:</strong> ${escapeHtml(p.bio || "—")}</div>
          ${p.courseOfStudy ? `<div><strong>Course:</strong> ${escapeHtml(p.courseOfStudy)}</div>` : ""}
          <div><strong>Xytrox Learn:</strong> ${p.hasXytroxLearn ? "✦ Verified Scholar" : "Not linked"}</div>
        </div>
        ${aliasSection}
        <div class="modal-actions">
          <button class="btn-ghost" id="mClose">Close</button>
          <button class="btn-primary" id="mMsg">Message @${escapeHtml(p.username)}</button>
        </div>
      `);
    }

    $("#saveAliasBtn", appModalCard).onclick = async () => {
      await engine.setContactAlias(p.username, $("#aliasInput", appModalCard).value);
      closeModal();
    };

    $("#mClose", appModalCard).onclick = closeModal;
    if (p.photoUrl && $("#pubProfAvatar", appModalCard)) {
      $("#pubProfAvatar", appModalCard).onclick = () => openPhotoLightbox(p.photoUrl, `${p.name} (@${p.username})`);
    }
    $("#mMsg", appModalCard).onclick = async () => {
      const conv = await engine.startDm(p.username);
      activeConvId = conv.id;
      closeModal();
      switchTab("chats");
    };
  } catch (err) {
    alert(err.message);
  }
}

async function renderPeople() {
  try {
    const q = peopleSearchInput.value.trim();
    const res = await fetch(`/api/users/search?q=${encodeURIComponent(q)}&exclude=${encodeURIComponent(engine.user.username)}`);
    const data = await res.json();
    peopleListEl.innerHTML = "";
    if (!data.users || data.users.length === 0) {
      peopleListEl.innerHTML = `<p class="muted-small">No other registered users found yet.</p>`;
      return;
    }
    for (const u of data.users) {
      const card = document.createElement("div");
      card.className = "person-card";
      const titleLine = u.isPrivate
        ? `@${escapeHtml(u.username)} <span class="muted-small">🔒 Private</span>`
        : `${escapeHtml(u.name)} ${u.hasXytroxLearn ? '<span class="scholar-tag">✦</span>' : ""}`;
      const subLine = u.isPrivate
        ? "Profile details are private"
        : `@${escapeHtml(u.username)} · ${escapeHtml(u.bio || "")}`;

      const avHtml = !u.isPrivate && u.photoUrl
        ? `<img src="${escapeHtml(u.photoUrl)}" alt="" />`
        : escapeHtml(u.avatar);
      card.innerHTML = `
        <div style="display:flex;align-items:center;gap:10px;">
          <div class="conv-avatar">${avHtml}</div>
          <div>
            <div style="font-weight:600;font-size:14px;">${titleLine}</div>
            <div class="muted-small">${subLine}</div>
          </div>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn-ghost" data-act="view" style="padding:7px 10px;font-size:12px;">View Profile</button>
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

/* ---------------- MODALS ---------------- */

function openModal(html) {
  appModalCard.innerHTML = html;
  appModal.classList.remove("hidden");
}

function closeModal() {
  appModal.classList.add("hidden");
  appModalCard.innerHTML = "";
}

appModal.addEventListener("click", (e) => {
  if (e.target === appModal) closeModal();
});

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
  if (conv?.photoUrl) {
    openPhotoLightbox(conv.photoUrl, conv.title);
  } else if (conv?.type === "dm") {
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
    <div class="modal-actions">
      <button class="btn-ghost" id="mCancel">Cancel</button>
      <button class="btn-primary" id="mSave">Save Name</button>
    </div>
  `);
  $("#mCancel", appModalCard).onclick = closeModal;
  $("#mSave", appModalCard).onclick = async () => {
    try {
      await engine.setContactAlias(peer, $("#dmAliasInput", appModalCard).value);
      closeModal();
    } catch (err) {
      $("#modalErr", appModalCard).textContent = err.message;
    }
  };
};

groupInfoBtn.onclick = () => {
  const grp = conversations.find((c) => c.id === activeConvId);
  if (!grp) return;
  const myAlias = grp.memberAliases?.[engine.user?.username] || "";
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
      <strong>Group Name &amp; Description:</strong>
      <input id="grpTitleInput" class="input-field" value="${escapeHtml(grp.title.replace(/^#\s*/, ""))}" placeholder="Group name" style="padding:7px 10px;font-size:12.5px;" />
      <input id="grpDescInput" class="input-field" value="${escapeHtml(grp.description || "")}" placeholder="Group description (optional)" style="padding:7px 10px;font-size:12.5px;" />
      <button type="button" class="mini-btn" id="saveGrpSettingsBtn" style="align-self:flex-start;">Save Group Settings</button>
    </div>
    <div class="perk-list">
      <strong>My Unique Name in This Group:</strong>
      <div class="muted-small">Choose a unique name here (e.g. "foxy"). Only Xytrox Learn Pro members can see your actual @username.</div>
      <div style="display:flex;gap:6px;">
        <input id="grpAliasInput" class="input-field" value="${escapeHtml(myAlias)}" placeholder="Unique group name (optional)" style="padding:7px 10px;font-size:12.5px;" />
        <button type="button" class="mini-btn" id="saveGrpAliasBtn">Save</button>
      </div>
    </div>
    <div class="perk-list">
      <strong>Group Members (${(grp.members || []).length}):</strong>
      <div id="grpMembersList" class="search-results" style="max-height:170px;">
        <span class="muted-small">Loading members…</span>
      </div>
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
        description: $("#grpDescInput", appModalCard).value
      });
      closeModal();
    } catch (err) {
      $("#modalErr", appModalCard).textContent = err.message;
    }
  };
  $("#leaveGrpBtn", appModalCard).onclick = async () => {
    await engine.leaveGroup(grp.id);
    activeConvId = engine.staceyDmId();
    closeModal();
    await renderConversations();
    await renderMessages();
  };
  (async () => {
    const listEl = $("#grpMembersList", appModalCard);
    try {
      const res = await fetch(`/api/groups/${encodeURIComponent(grp.id)}/members?viewer=${encodeURIComponent(engine.user.username)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load members");
      listEl.innerHTML = "";
      for (const m of data.members || []) {
        const row = document.createElement("div");
        row.className = "search-user-row";
        const avHtml = m.photoUrl ? `<img src="${escapeHtml(m.photoUrl)}" alt="" />` : escapeHtml(m.avatar);
        const handleText = m.username ? ` (@${escapeHtml(m.username)})` : "";
        const roleTag = m.isAdmin ? ' <span class="scholar-tag">Admin</span>' : "";
        const selfTag = m.isSelf ? ' <span class="muted-small">(You)</span>' : "";
        row.innerHTML = `
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            <div class="conv-avatar" style="width:26px;height:26px;font-size:10.5px;">${avHtml}</div>
            <span style="truncate;"><strong>${escapeHtml(m.displayName)}</strong>${handleText}${roleTag}${selfTag}</span>
          </div>
        `;
        if (m.username && !m.isSelf) {
          const viewBtn = document.createElement("button");
          viewBtn.className = "mini-btn";
          viewBtn.textContent = "Profile";
          viewBtn.onclick = () => openPublicProfileViewer(m.username);
          row.appendChild(viewBtn);
        }
        listEl.appendChild(row);
      }
    } catch {
      listEl.innerHTML = (grp.members || []).map((u) => `<div class="search-user-row"><span>@${escapeHtml(u)}</span></div>`).join("");
    }
  })();
  $("#saveGrpAliasBtn", appModalCard).onclick = async () => {
    try {
      await engine.setGroupAlias(grp.id, $("#grpAliasInput", appModalCard).value);
      closeModal();
    } catch (err) {
      $("#modalErr", appModalCard).textContent = err.message;
    }
  };
  if ($("#grpPhotoViewBtn", appModalCard)) {
    $("#grpPhotoViewBtn", appModalCard).onclick = () => openPhotoLightbox(grp.photoUrl, grp.title);
  }
  $("#grpPhotoUploadBtn", appModalCard).onclick = () => $("#grpPhotoFile", appModalCard).click();
  $("#grpPhotoFile", appModalCard).onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > MAX_MEDIA_BYTES) {
      $("#modalErr", appModalCard).textContent = "Photo exceeds 25 MB limit.";
      return;
    }
    try {
      const uploaded = await engine.uploadMedia(file, file.name);
      await engine.updateGroupPhoto(grp.id, uploaded.url);
      closeModal();
    } catch (err) {
      $("#modalErr", appModalCard).textContent = err.message;
    }
  };
};

newGroupBtn.onclick = () => {
  let groupPhotoUrl = "";
  openModal(`
    <h3>Create a New Group</h3>
    <p>You start as creator. Other members join only after accepting your permission invite.</p>
    <input id="modalGroupTitle" class="input-field" placeholder="e.g. algorithms-study" />
    <div style="display:flex;align-items:center;gap:10px;">
      <input type="file" id="newGrpPhotoFile" accept="image/*" class="hidden" />
      <button type="button" class="mini-btn" id="newGrpPhotoBtn">📷 Upload Group Photo (optional)</button>
      <span id="newGrpPhotoStatus" class="muted-small"></span>
    </div>
    <div class="auth-error" id="modalErr"></div>
    <div class="modal-actions">
      <button class="btn-ghost" id="mCancel">Cancel</button>
      <button class="btn-primary" id="mConfirm">Create Group</button>
    </div>
  `);
  $("#mCancel", appModalCard).onclick = closeModal;
  $("#newGrpPhotoBtn", appModalCard).onclick = () => $("#newGrpPhotoFile", appModalCard).click();
  $("#newGrpPhotoFile", appModalCard).onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > MAX_MEDIA_BYTES) {
      $("#modalErr", appModalCard).textContent = "Photo exceeds 25 MB limit.";
      return;
    }
    const up = await engine.uploadMedia(file, file.name);
    groupPhotoUrl = up.url;
    $("#newGrpPhotoStatus", appModalCard).textContent = `Selected: ${file.name}`;
  };
  $("#mConfirm", appModalCard).onclick = async () => {
    try {
      const title = $("#modalGroupTitle", appModalCard).value.trim();
      const group = await engine.createGroup(title, groupPhotoUrl);
      activeConvId = group.id;
      switchTab("chats");
      closeModal();
    } catch (err) {
      $("#modalErr", appModalCard).textContent = err.message;
    }
  };
};

newDmBtn.onclick = () => {
  openModal(`
    <h3>Start Direct Message</h3>
    <p>Enter any registered XY Chat username.</p>
    <input id="modalDmUser" class="input-field" placeholder="Search @username…" />
    <div class="search-results" id="dmSearchResults"></div>
    <div class="auth-error" id="modalErr"></div>
    <div class="modal-actions">
      <button class="btn-ghost" id="mCancel">Cancel</button>
      <button class="btn-primary" id="mConfirm">Start DM</button>
    </div>
  `);
  $("#mCancel", appModalCard).onclick = closeModal;
  const input = $("#modalDmUser", appModalCard);
  const resultsEl = $("#dmSearchResults", appModalCard);
  const runSearch = async () => {
    try {
      const res = await fetch(`/api/users/search?q=${encodeURIComponent(input.value)}&exclude=${encodeURIComponent(engine.user.username)}`);
      const data = await res.json();
      resultsEl.innerHTML = "";
      for (const u of data.users || []) {
        const row = document.createElement("div");
        row.className = "search-user-row";
        const label = u.isPrivate ? `@${escapeHtml(u.username)} 🔒` : `<strong>${escapeHtml(u.name)}</strong> (@${escapeHtml(u.username)})`;
        row.innerHTML = `<span>${label}</span>`;
        const pick = document.createElement("button");
        pick.className = "mini-btn";
        pick.textContent = "Message";
        pick.onclick = async () => {
          const conv = await engine.startDm(u.username);
          activeConvId = conv.id;
          switchTab("chats");
          closeModal();
        };
        row.appendChild(pick);
        resultsEl.appendChild(row);
      }
    } catch {}
  };
  input.oninput = runSearch;
  runSearch();
  $("#mConfirm", appModalCard).onclick = async () => {
    try {
      const conv = await engine.startDm(input.value);
      activeConvId = conv.id;
      switchTab("chats");
      closeModal();
    } catch (err) {
      $("#modalErr", appModalCard).textContent = err.message;
    }
  };
};

inviteMemberBtn.onclick = () => {
  openModal(`
    <h3>Invite Member to Group</h3>
    <p>Enter their username. They must <strong>Accept</strong> permission before joining.</p>
    <input id="modalInviteUser" class="input-field" placeholder="Search @username…" />
    <div class="search-results" id="invSearchResults"></div>
    <div class="auth-error" id="modalErr"></div>
    <div class="modal-actions">
      <button class="btn-ghost" id="mCancel">Cancel</button>
      <button class="btn-primary" id="mConfirm">Send Permission Request</button>
    </div>
  `);
  $("#mCancel", appModalCard).onclick = closeModal;
  const input = $("#modalInviteUser", appModalCard);
  const resultsEl = $("#invSearchResults", appModalCard);
  const runSearch = async () => {
    try {
      const res = await fetch(`/api/users/search?q=${encodeURIComponent(input.value)}&exclude=${encodeURIComponent(engine.user.username)}`);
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
          try {
            await engine.inviteToGroup(activeConvId, u.username);
            closeModal();
          } catch (err) {
            $("#modalErr", appModalCard).textContent = err.message;
          }
        };
        row.appendChild(pick);
        resultsEl.appendChild(row);
      }
    } catch {}
  };
  input.oninput = runSearch;
  runSearch();
  $("#mConfirm", appModalCard).onclick = async () => {
    try {
      await engine.inviteToGroup(activeConvId, input.value);
      closeModal();
    } catch (err) {
      $("#modalErr", appModalCard).textContent = err.message;
    }
  };
};

/* ---------------- CAMERA / MEDIA / VOICE ---------------- */

attachBtn.onclick = () => mediaFileInput.click();
mediaFileInput.onchange = async () => {
  const file = mediaFileInput.files[0];
  if (!file) return;
  if (file.size > MAX_MEDIA_BYTES) {
    alert("File exceeds the 25 MB maximum limit.");
    mediaFileInput.value = "";
    return;
  }
  try {
    const uploaded = await engine.uploadMedia(file, file.name);
    await engine.sendMessage({ conversationId: activeConvId, text: "", attachment: uploaded });
  } catch (err) {
    alert(err.message);
  }
  mediaFileInput.value = "";
};

cameraBtn.onclick = async () => {
  if (!navigator.mediaDevices?.getUserMedia) {
    mediaFileInput.click();
    return;
  }
  let stream = null;
  let vidRec = null;
  let chunks = [];
  openModal(`
    <h3>Camera · Take Photo or Short Video (≤25 MB)</h3>
    <video id="camPreview" autoplay muted playsinline style="width:100%;border-radius:12px;background:#000;max-height:260px;"></video>
    <div class="auth-error" id="camErr"></div>
    <div class="modal-actions" style="flex-wrap:wrap;">
      <button class="btn-ghost" id="camCancel">Cancel</button>
      <button class="btn-primary" id="camSnap">📸 Snap Photo</button>
      <button class="btn-primary" id="camRec">🎥 Record Short Video</button>
    </div>
  `);
  const stopStream = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); };
  $("#camCancel", appModalCard).onclick = () => { stopStream(); closeModal(); };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    $("#camPreview", appModalCard).srcObject = stream;
  } catch {
    $("#camErr", appModalCard).textContent = "Camera unavailable — choose a photo or video file instead.";
    $("#camSnap", appModalCard).disabled = true;
    $("#camRec", appModalCard).disabled = true;
    return;
  }
  $("#camSnap", appModalCard).onclick = async () => {
    const video = $("#camPreview", appModalCard);
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    canvas.getContext("2d").drawImage(video, 0, 0);
    canvas.toBlob(async (blob) => {
      stopStream();
      closeModal();
      if (blob) {
        const up = await engine.uploadMedia(blob, `photo-${Date.now()}.png`);
        await engine.sendMessage({ conversationId: activeConvId, text: "", attachment: up });
      }
    }, "image/png");
  };
  const recBtn = $("#camRec", appModalCard);
  recBtn.onclick = () => {
    if (vidRec && vidRec.state === "recording") { vidRec.stop(); recBtn.textContent = "Saving…"; return; }
    chunks = [];
    vidRec = new MediaRecorder(stream);
    vidRec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    vidRec.onstop = async () => {
      stopStream();
      closeModal();
      const blob = new Blob(chunks, { type: "video/webm" });
      if (blob.size > MAX_MEDIA_BYTES) return alert("Recorded video exceeded 25 MB limit.");
      const up = await engine.uploadMedia(blob, `video-${Date.now()}.webm`);
      await engine.sendMessage({ conversationId: activeConvId, text: "", attachment: up });
    };
    vidRec.start();
    recBtn.textContent = "⏹ Stop & Send Video";
  };
};

voiceBtn.onclick = async () => {
  if (engine.mode === "offline") return;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    alert("Microphone recording is not supported in this browser.");
    return;
  }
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
      if (blob.size > MAX_MEDIA_BYTES) return alert("Voice note exceeds 25 MB.");
      const up = await engine.uploadMedia(blob, `voice-${Date.now()}.webm`);
      await engine.sendMessage({ conversationId: activeConvId, text: "🎤 Voice note", attachment: up });
    };
    mediaRecorder.start();
    voiceSeconds = 0;
    voiceTimer.textContent = "Recording 0:00…";
    voiceRecBar.classList.remove("hidden");
    voiceInterval = setInterval(() => {
      voiceSeconds += 1;
      const m = Math.floor(voiceSeconds / 60);
      const s = String(voiceSeconds % 60).padStart(2, "0");
      voiceTimer.textContent = `Recording ${m}:${s}…`;
    }, 1000);
  } catch {
    alert("Microphone access denied or unavailable.");
  }
};

voiceStopBtn.onclick = () => { if (mediaRecorder && mediaRecorder.state === "recording") mediaRecorder.stop(); };
voiceCancelBtn.onclick = () => {
  voiceChunks = [];
  if (mediaRecorder && mediaRecorder.state === "recording") {
    mediaRecorder.onstop = () => { clearInterval(voiceInterval); voiceRecBar.classList.add("hidden"); };
    mediaRecorder.stop();
  }
};

/* ---------------- PROFILE (PRIVACY + VERIFIED XYTROX LEARN LINK) ---------------- */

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
        <button type="button" class="mini-btn" id="profPhotoUploadBtn">📷 Upload Profile Photo</button>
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
          : `<div class="muted-small">Enter your Xytrox Learn username. A 6-digit confirmation code will be sent to your Xytrox Learn notifications to confirm it's you.</div>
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

  if ($("#profPhotoViewBtn", appModalCard)) {
    $("#profPhotoViewBtn", appModalCard).onclick = () => openPhotoLightbox(u.photoUrl, `${u.name} (@${u.username})`);
  }
  $("#profPhotoUploadBtn", appModalCard).onclick = () => $("#profPhotoFile", appModalCard).click();
  $("#profPhotoFile", appModalCard).onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > MAX_MEDIA_BYTES) {
      $("#modalErr", appModalCard).textContent = "Photo exceeds 25 MB limit.";
      return;
    }
    try {
      const uploaded = await engine.uploadMedia(file, file.name);
      pendingPhotoUrl = uploaded.url;
      $("#profAvatarPreview", appModalCard).innerHTML = `<img src="${escapeHtml(pendingPhotoUrl)}" alt="" />`;
    } catch (err) {
      $("#modalErr", appModalCard).textContent = err.message;
    }
  };

  if ($("#unlinkLearnBtn", appModalCard)) {
    $("#unlinkLearnBtn", appModalCard).onclick = async () => {
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: u.username, unlinkXytroxLearn: true })
      });
      const data = await res.json();
      if (res.ok) { await engine.updateUser(data.user); openProfileModal(); }
    };
  }

  if ($("#sendLearnCodeBtn", appModalCard)) {
    $("#sendLearnCodeBtn", appModalCard).onclick = async () => {
      const errEl = $("#modalErr", appModalCard);
      const statusEl = $("#learnStatusMsg", appModalCard);
      errEl.textContent = "";
      statusEl.textContent = "";
      const learnUsername = $("#learnUserInput", appModalCard).value.trim();
      try {
        const res = await fetch("/api/xytrox-learn/request-code", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ xyUsername: u.username, learnUsername })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Denied");
        statusEl.textContent = data.message;
        sessionStorage.setItem("xy_pending_learn_user", learnUsername);
        $("#learnCodeStep", appModalCard).classList.remove("hidden");
      } catch (err) {
        errEl.textContent = err.message;
      }
    };

    $("#verifyLearnCodeBtn", appModalCard).onclick = async () => {
      const errEl = $("#modalErr", appModalCard);
      errEl.textContent = "";
      const learnUsername = $("#learnUserInput", appModalCard).value.trim();
      const code = $("#learnCodeInput", appModalCard).value.trim();
      try {
        const res = await fetch("/api/xytrox-learn/verify-code", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ xyUsername: u.username, learnUsername, code })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Verification denied");
        sessionStorage.removeItem("xy_pending_learn_user");
        await engine.updateUser(data.user);
        openProfileModal();
      } catch (err) {
        errEl.textContent = err.message;
      }
    };
  }

  $("#mSave", appModalCard).onclick = async () => {
    try {
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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
    } catch (err) {
      $("#modalErr", appModalCard).textContent = err.message;
    }
  };
}

openProfileBtn.onclick = openProfileModal;

async function handleLogout() {
  openModal(`
    <h3>Log Out of XY Chat?</h3>
    <p>Are you sure you want to log out of <strong>@${escapeHtml(engine.user?.username || "your account")}</strong>? Any queued offline messages will remain saved locally until you log back in.</p>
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

messageInput.addEventListener("input", autoResizeComposer);
messageInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    composerForm.requestSubmit();
  }
});

composerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = messageInput.value.trim();
  if (!text) return;
  messageInput.value = "";
  autoResizeComposer();
  await engine.sendMessage({ conversationId: activeConvId, text });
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
  await renderInvites();
  await renderConversations();
  await renderMessages();
  await updateOutboxUI();
  updateTelemetryUI();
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
