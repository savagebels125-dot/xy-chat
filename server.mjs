import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createInitialData } from "./data/seed.mjs";
import { generateStaceyChatReply } from "./aiEngine.mjs";
import { DbStore } from "./dbStore.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = process.env.XY_DATA_DIR ? path.resolve(process.env.XY_DATA_DIR) : path.join(__dirname, "data");
const PORT = Number(process.env.PORT || 4174);
const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
const LEARN_CODE_TTL_MS = 10 * 60 * 1000;
const START_TIME = Date.now();

const store = new DbStore({ dataDir: DATA_DIR, createInitialData });
await store.init();

const XYTROX_LEARN_DB_PATH = path.resolve(__dirname, "..", "xytrox-learn", "data", "db.json");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json; charset=utf-8"
};

// Simple in-memory rate limiter (180 req/min per IP)
const rateMap = new Map();
function checkRateLimit(ip) {
  const now = Date.now();
  const entry = rateMap.get(ip) || { count: 0, resetAt: now + 60000 };
  if (now > entry.resetAt) {
    entry.count = 1;
    entry.resetAt = now + 60000;
  } else {
    entry.count += 1;
  }
  rateMap.set(ip, entry);
  return entry.count <= 180;
}

function loadDb() {
  return store.loadDb();
}

function saveDb(data) {
  store.saveDb(data);
}

function normalizeUsername(raw) {
  return String(raw || "")
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, "");
}

function hashSecret(secret) {
  return crypto.createHash("sha256").update(String(secret || "")).digest("hex");
}

function hashPasswordScrypt(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 32).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash) return true;
  if (storedHash.startsWith("scrypt:")) {
    const [, salt, hash] = storedHash.split(":");
    const derived = crypto.scryptSync(String(password || ""), salt, 32).toString("hex");
    return crypto.timingSafeEqual(Buffer.from(derived, "hex"), Buffer.from(hash, "hex"));
  }
  return hashSecret(password) === storedHash;
}

function issueSessionToken(user) {
  const token = crypto.randomBytes(24).toString("hex");
  user.sessions = Array.isArray(user.sessions) ? user.sessions.slice(-9) : [];
  user.sessions.push({ token, createdAt: Date.now() });
  return token;
}

function makeAvatar(nameOrUser) {
  const clean = String(nameOrUser || "U").trim().replace(/^@/, "");
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase() || "U";
}

function staceyDmIdFor(username) {
  return `dm-stacey--${normalizeUsername(username)}`;
}

function lookupXytroxLearnDb() {
  try {
    if (!fs.existsSync(XYTROX_LEARN_DB_PATH)) return null;
    return JSON.parse(fs.readFileSync(XYTROX_LEARN_DB_PATH, "utf-8"));
  } catch {
    return null;
  }
}

function lookupXytroxLearnAccount(username) {
  const raw = lookupXytroxLearnDb();
  const profile = raw?.profile;
  if (!profile) return null;
  const learnUser = normalizeUsername(profile.username);
  if (learnUser && learnUser === username) {
    return {
      username: learnUser,
      name: profile.name || username,
      bio: profile.bio || "Xytrox Learn Scholar",
      courseOfStudy: profile.courseOfStudy || "",
      tier: profile.tier === "pro" ? "pro" : "free"
    };
  }
  return null;
}

function pushXytroxLearnNotification({ learnUsername, xyUsername, code }) {
  try {
    if (!fs.existsSync(XYTROX_LEARN_DB_PATH)) return false;
    const raw = JSON.parse(fs.readFileSync(XYTROX_LEARN_DB_PATH, "utf-8"));
    if (normalizeUsername(raw?.profile?.username) !== learnUsername) return false;

    raw.notifications = Array.isArray(raw.notifications) ? raw.notifications : [];
    raw.notifications.unshift({
      id: `notif-xy-${Date.now().toString(36)}`,
      type: "xy-chat-link",
      title: "XY Chat Verification Code",
      message: `Confirmation code for @${xyUsername}: ${code} (expires in 10 mins)`,
      code,
      xyUsername,
      expiresAt: Date.now() + LEARN_CODE_TTL_MS,
      createdAt: Date.now(),
      read: false
    });
    raw.notifications = raw.notifications.slice(0, 25);
    fs.writeFileSync(XYTROX_LEARN_DB_PATH, JSON.stringify(raw, null, 2), "utf-8");
    return true;
  } catch {
    return false;
  }
}

function ensureUserStaceyDm(db, username) {
  const u = normalizeUsername(username);
  if (!u || u === "stacey") return null;
  const dmId = staceyDmIdFor(u);
  let conv = db.conversations.find((c) => c.id === dmId);
  if (!conv) {
    conv = {
      id: dmId,
      type: "dm",
      participants: [u, "stacey"],
      title: "Stacey (Xytrox AI)",
      subtitle: "@stacey · Optional AI Assistant",
      avatar: "ST",
      photoUrl: "",
      createdAt: Date.now()
    };
    db.conversations.push(conv);
    db.messages.push({
      id: `msg-stacey-welcome-${u}-${Date.now()}`,
      conversationId: dmId,
      senderId: "stacey",
      senderUsername: "stacey",
      senderName: "Stacey (Xytrox AI)",
      isAi: true,
      text: `Hey @${u}! I'm Stacey, your optional Xytrox AI assistant inside XY Chat. Ask me anything—I only see messages you send directly here.`,
      createdAt: Date.now(),
      status: "delivered",
      reactions: {}
    });
  }
  return conv;
}

function requireRegisteredUser(db, rawUsername, req = null) {
  const u = normalizeUsername(rawUsername);
  if (!u) return null;
  const user = db.users.find((usr) => usr.username === u && !usr.isVirtual) || null;
  if (!user) return null;
  if (req) {
    const token = req.headers["x-session-token"];
    if (token && Array.isArray(user.sessions) && user.sessions.length > 0) {
      if (!user.sessions.some((s) => s.token === token)) return null;
    }
  }
  return user;
}

function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, sessions, ...safe } = user;
  return {
    ...safe,
    settings: {
      readReceipts: user.settings?.readReceipts !== false,
      showOnlineStatus: user.settings?.showOnlineStatus !== false,
      enableStacey: user.settings?.enableStacey !== false,
      staceyAllowContext: Boolean(user.settings?.staceyAllowContext),
      notificationsEnabled: user.settings?.notificationsEnabled !== false
    }
  };
}

function sanitizePublicProfile(user, viewerUsername, db = null) {
  if (!user) return null;
  const viewer = normalizeUsername(viewerUsername);
  const isOwner = viewer === user.username;
  const mutualGroups = db && viewer
    ? db.conversations.filter((c) => c.type === "group" && c.members?.includes(viewer) && c.members?.includes(user.username)).length
    : 0;
  const showOnline = user.settings?.showOnlineStatus !== false;

  if (user.profileVisibility === "private" && !isOwner) {
    return {
      username: user.username,
      avatar: user.avatar,
      photoUrl: "",
      profileVisibility: "private",
      isPrivate: true,
      mutualGroups,
      lastSeenAt: showOnline ? user.lastSeenAt || null : null
    };
  }
  return {
    username: user.username,
    name: user.name,
    avatar: user.avatar,
    photoUrl: user.photoUrl || "",
    bio: user.bio || "",
    courseOfStudy: user.courseOfStudy || "",
    hasXytroxLearn: Boolean(user.hasXytroxLearn),
    profileVisibility: user.profileVisibility || "public",
    isPrivate: false,
    mutualGroups,
    lastSeenAt: showOnline ? user.lastSeenAt || null : null
  };
}

function personalizeConversation(conv, viewerUsername, db) {
  if (!conv || conv.type !== "dm" || conv.id.startsWith("dm-stacey")) return conv;
  const viewer = normalizeUsername(viewerUsername);
  const viewerUser = db.users.find((u) => u.username === viewer);
  const peerUsername = (conv.participants || []).find((p) => p !== viewer) || viewer;
  const peer = db.users.find((u) => u.username === peerUsername);
  const isPrivate = peer?.profileVisibility === "private";
  const customAlias = viewerUser?.contactAliases?.[peerUsername] || "";
  const defaultTitle = peer && !isPrivate ? `${peer.name} (@${peerUsername})` : `@${peerUsername}`;
  const showOnline = peer?.settings?.showOnlineStatus !== false;
  return {
    ...conv,
    peerUsername,
    customAlias,
    peerLastSeenAt: showOnline ? (peer?.lastSeenAt || null) : null,
    title: customAlias || defaultTitle,
    subtitle: customAlias
      ? `Saved as "${customAlias}" · @${peerUsername}`
      : (isPrivate ? "Direct message · Private profile" : `Direct message · @${peerUsername}`),
    avatar: peer?.avatar || makeAvatar(customAlias || peerUsername),
    photoUrl: isPrivate ? "" : (peer?.photoUrl || "")
  };
}

function personalizeMessage(msg, viewerUser, db) {
  if (!msg || msg.senderUsername === "stacey" || msg.senderUsername === "system") return msg;
  const conv = db.conversations.find((c) => c.id === msg.conversationId);
  const senderUser = msg.senderUsername;
  const contactAlias = viewerUser?.contactAliases?.[senderUser] || "";

  if (conv?.type === "group") {
    const groupAlias = conv.memberAliases?.[senderUser] || "";
    const isPro = Boolean(viewerUser?.hasXytroxLearn && viewerUser?.xytroxLearnTier === "pro");
    if (groupAlias) {
      return {
        ...msg,
        senderName: contactAlias || groupAlias,
        senderUsername: isPro ? senderUser : "",
        groupAlias,
        actualUsernameRevealed: isPro
      };
    }
  }
  if (contactAlias) return { ...msg, senderName: contactAlias };
  return msg;
}

function readBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.destroy();
        reject(new Error("Payload exceeds limit"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const str = Buffer.concat(chunks).toString("utf-8");
        resolve(str ? JSON.parse(str) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function readRawBody(req, maxBytes = MAX_MEDIA_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.destroy();
        reject(new Error("File exceeds 25 MB limit"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Length": Buffer.byteLength(body),
    ...extraHeaders
  });
  res.end(body);
}

const sseClients = new Set();
function broadcastDelta(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function getScopedState(db, username, since = 0) {
  const u = normalizeUsername(username);
  if (!u) return { visibleConvs: [], scopedMessages: [], pendingInvites: [], feeds: [] };

  const viewerUser = db.users.find((usr) => usr.username === u);
  const blockedSet = new Set(viewerUser?.blockedUsers || []);
  const staceyDisabled = viewerUser?.settings?.enableStacey === false;

  const visibleConvs = db.conversations
    .filter((c) => {
      if (staceyDisabled && c.id.startsWith("dm-stacey")) return false;
      if (c.type === "dm") {
        if (!Array.isArray(c.participants) || !c.participants.includes(u)) return false;
        const peer = c.participants.find((p) => p !== u);
        if (peer && blockedSet.has(peer)) return false;
        return true;
      }
      if (c.type === "group") return Array.isArray(c.members) && c.members.includes(u);
      return false;
    })
    .map((c) => personalizeConversation(c, u, db));

  const convIds = new Set(visibleConvs.map((c) => c.id));
  const scopedMessages = db.messages
    .filter((m) => convIds.has(m.conversationId) && (m.syncedAt || m.createdAt) > since && !blockedSet.has(m.senderUsername))
    .map((m) => personalizeMessage(m, viewerUser, db));

  const pendingInvites = db.groupInvites.filter(
    (inv) => inv.toUsername === u && inv.status === "pending" && !blockedSet.has(inv.fromUsername)
  );
  const feeds = (db.feeds || []).filter((f) => f.createdAt > since && !blockedSet.has(f.authorUsername));

  return { visibleConvs, scopedMessages, pendingInvites, feeds };
}

function serveFileFromDir(baseDir, relPath, res, cacheHeader = "public, max-age=300") {
  const target = path.normalize(path.join(baseDir, relPath));
  if (!target.startsWith(baseDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  fs.readFile(target, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": cacheHeader,
      "X-Content-Type-Options": "nosniff"
    });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "local";
  if (!checkRateLimit(ip)) {
    return sendJson(res, 429, { error: "Too many requests. Please slow down." });
  }

  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = url.pathname;

  if (req.method === "GET" && (pathname === "/api/ping" || pathname === "/healthz")) {
    const db = loadDb();
    return sendJson(res, 200, {
      ok: true,
      ts: Date.now(),
      uptimeSec: Math.floor((Date.now() - START_TIME) / 1000),
      storageMode: store.useTurso ? "turso" : "local",
      usersCount: db.users.filter((u) => !u.isVirtual).length,
      messagesCount: db.messages.length
    });
  }

  // Raw media upload (max 25 MB)
  if (req.method === "POST" && pathname === "/api/upload") {
    try {
      const contentLen = Number(req.headers["content-length"] || 0);
      if (contentLen > MAX_MEDIA_BYTES) return sendJson(res, 413, { error: "Media file exceeds 25 MB limit." });
      const rawBuf = await readRawBody(req, MAX_MEDIA_BYTES);
      if (rawBuf.length === 0) return sendJson(res, 400, { error: "Empty file." });

      const mime = String(req.headers["content-type"] || "application/octet-stream").split(";")[0];
      const origName = decodeURIComponent(String(req.headers["x-file-name"] || "media"));
      const extFromMime = Object.entries(MIME_TYPES).find(([, v]) => v.startsWith(mime))?.[0] || path.extname(origName) || ".bin";
      const fileId = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}${extFromMime}`;
      await store.saveUpload(fileId, mime, rawBuf);
      return sendJson(res, 201, { url: `/uploads/${fileId}`, name: origName, mimeType: mime, sizeBytes: rawBuf.length });
    } catch (err) {
      return sendJson(res, 413, { error: err.message });
    }
  }

  if (req.method === "GET" && pathname.startsWith("/uploads/")) {
    const fileId = path.basename(pathname.slice("/uploads/".length));
    const item = await store.getUpload(fileId);
    if (!item) { res.writeHead(404); res.end("Not found"); return; }
    const ext = path.extname(fileId).toLowerCase();
    res.writeHead(200, {
      "Content-Type": item.mime || MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "public, max-age=86400",
      "Content-Length": item.buffer.length
    });
    res.end(item.buffer);
    return;
  }

  // Sign Up
  if (req.method === "POST" && pathname === "/api/auth/signup") {
    try {
      const body = await readBody(req);
      const username = normalizeUsername(body.username);
      const name = String(body.name || "").trim();
      const password = String(body.password || "");
      const visibility = body.profileVisibility === "private" ? "private" : "public";
      if (!username || username.length < 2) return sendJson(res, 400, { error: "Username must be at least 2 valid characters." });
      if (username === "stacey") return sendJson(res, 400, { error: "Username @stacey is reserved." });
      if (!name) return sendJson(res, 400, { error: "Display name is required." });
      if (!password || password.length < 3) return sendJson(res, 400, { error: "Password/PIN must be at least 3 characters." });

      const db = loadDb();
      if (db.users.some((u) => u.username === username)) {
        return sendJson(res, 409, { error: `Username @${username} is already taken. Try logging in.` });
      }

      const user = {
        id: `usr-${Date.now().toString(36)}`,
        username,
        name,
        avatar: makeAvatar(name),
        photoUrl: String(body.photoUrl || ""),
        bio: String(body.bio || "On XY Chat by Xytrox").trim(),
        courseOfStudy: String(body.courseOfStudy || "").trim(),
        profileVisibility: visibility,
        hasXytroxLearn: false,
        xytroxLearnUsername: "",
        xytroxLearnTier: "free",
        contactAliases: {},
        blockedUsers: [],
        settings: { readReceipts: true, showOnlineStatus: true, enableStacey: true, staceyAllowContext: false, notificationsEnabled: true },
        passwordHash: hashPasswordScrypt(password),
        sessions: [],
        lastSeenAt: Date.now(),
        isVirtual: false,
        createdAt: Date.now()
      };

      const sessionToken = issueSessionToken(user);
      db.users.push(user);
      ensureUserStaceyDm(db, username);
      db.lastSyncAt = Date.now();
      saveDb(db);
      return sendJson(res, 201, { user: sanitizeUser(user), sessionToken });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Log In
  if (req.method === "POST" && pathname === "/api/auth/login") {
    try {
      const body = await readBody(req);
      const username = normalizeUsername(body.username);
      const password = String(body.password || "");
      if (!username) return sendJson(res, 400, { error: "Username is required." });
      if (username === "stacey") return sendJson(res, 403, { error: "Cannot log in as @stacey." });

      const db = loadDb();
      let user = db.users.find((u) => u.username === username && !u.isVirtual);
      if (!user) {
        const rp = body.restoreProfile;
        if (rp && normalizeUsername(rp.username) === username) {
          const expectedHash = rp.passwordHash || "";
          if (expectedHash && (!password || hashSecret(password) !== expectedHash)) {
            return sendJson(res, 401, { error: "Incorrect password/PIN." });
          }
          user = {
            id: rp.id || `usr-${Date.now().toString(36)}`,
            username,
            name: String(rp.name || username).trim(),
            avatar: rp.avatar || makeAvatar(rp.name || username),
            photoUrl: String(rp.photoUrl || ""),
            bio: String(rp.bio || "On XY Chat by Xytrox").trim(),
            courseOfStudy: String(rp.courseOfStudy || "").trim(),
            profileVisibility: rp.profileVisibility === "private" ? "private" : "public",
            hasXytroxLearn: Boolean(rp.hasXytroxLearn),
            xytroxLearnUsername: String(rp.xytroxLearnUsername || ""),
            xytroxLearnTier: rp.xytroxLearnTier || "free",
            contactAliases: rp.contactAliases || {},
            blockedUsers: rp.blockedUsers || [],
            settings: rp.settings || { readReceipts: true, showOnlineStatus: true, enableStacey: true, staceyAllowContext: false, notificationsEnabled: true },
            passwordHash: password ? hashPasswordScrypt(password) : expectedHash,
            sessions: [],
            lastSeenAt: Date.now(),
            isVirtual: false,
            createdAt: rp.createdAt || Date.now()
          };
          db.users.push(user);
        } else {
          return sendJson(res, 404, { error: `No account found for @${username}. Sign up first!` });
        }
      } else {
        if (user.passwordHash && !verifyPassword(password, user.passwordHash)) {
          return sendJson(res, 401, { error: "Incorrect password/PIN." });
        }
        if (user.passwordHash && !user.passwordHash.startsWith("scrypt:") && password) {
          user.passwordHash = hashPasswordScrypt(password);
        }
      }

      user.lastSeenAt = Date.now();
      const sessionToken = issueSessionToken(user);
      ensureUserStaceyDm(db, username);
      saveDb(db);
      return sendJson(res, 200, { user: sanitizeUser(user), sessionToken });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Logout All Devices
  if (req.method === "POST" && pathname === "/api/auth/logout-all") {
    const body = await readBody(req);
    const db = loadDb();
    const user = requireRegisteredUser(db, body.username, req);
    if (!user) return sendJson(res, 401, { error: "Unauthorized." });
    user.sessions = [];
    saveDb(db);
    return sendJson(res, 200, { ok: true });
  }

  // Delete Account
  if (req.method === "POST" && pathname === "/api/auth/delete") {
    const body = await readBody(req);
    const db = loadDb();
    const user = requireRegisteredUser(db, body.username, req);
    if (!user) return sendJson(res, 401, { error: "Unauthorized." });
    const u = user.username;
    db.users = db.users.filter((usr) => usr.username !== u);
    db.conversations = db.conversations.filter((c) => !(c.type === "dm" && c.participants?.includes(u)));
    for (const grp of db.conversations) {
      if (grp.type === "group") {
        grp.members = (grp.members || []).filter((m) => m !== u);
        grp.admins = (grp.admins || []).filter((a) => a !== u);
      }
    }
    db.messages = db.messages.filter((m) => m.senderUsername !== u);
    db.feeds = (db.feeds || []).filter((f) => f.authorUsername !== u);
    db.lastSyncAt = Date.now();
    saveDb(db);
    return sendJson(res, 200, { ok: true });
  }

  // Export Account Data
  if (req.method === "GET" && pathname === "/api/account/export") {
    const db = loadDb();
    const user = requireRegisteredUser(db, url.searchParams.get("username"), req);
    if (!user) return sendJson(res, 401, { error: "Unauthorized." });
    const scoped = getScopedState(db, user.username, 0);
    return sendJson(res, 200, {
      exportedAt: new Date().toISOString(),
      account: sanitizeUser(user),
      conversations: scoped.visibleConvs,
      messages: scoped.scopedMessages,
      feeds: scoped.feeds.filter((f) => f.authorUsername === user.username)
    });
  }

  // Request Xytrox Learn Confirmation Code
  if (req.method === "POST" && pathname === "/api/xytrox-learn/request-code") {
    try {
      const body = await readBody(req);
      const xyUsername = normalizeUsername(body.xyUsername);
      const learnUsername = normalizeUsername(body.learnUsername);
      if (!xyUsername || !learnUsername) return sendJson(res, 400, { error: "Both usernames are required." });

      const db = loadDb();
      const xyUser = requireRegisteredUser(db, xyUsername, req);
      if (!xyUser) return sendJson(res, 404, { error: "XY Chat user not found." });

      const learnAcc = lookupXytroxLearnAccount(learnUsername);
      if (!learnAcc) return sendJson(res, 404, { error: `Denied: No Xytrox Learn account found for @${learnUsername}.` });

      const code = String(crypto.randomInt(100000, 999999));
      db.pendingLearnLinks = (db.pendingLearnLinks || []).filter((p) => p.xyUsername !== xyUsername);
      db.pendingLearnLinks.push({ xyUsername, learnUsername, code, expiresAt: Date.now() + LEARN_CODE_TTL_MS });
      saveDb(db);

      const sent = pushXytroxLearnNotification({ learnUsername, xyUsername, code });
      if (!sent) return sendJson(res, 500, { error: "Could not deliver confirmation code to Xytrox Learn notifications." });

      return sendJson(res, 200, {
        ok: true,
        expiresInMinutes: 10,
        message: `Confirmation code sent to @${learnUsername}'s Xytrox Learn notifications. It expires in 10 minutes.`
      });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Verify Xytrox Learn Confirmation Code
  if (req.method === "POST" && pathname === "/api/xytrox-learn/verify-code") {
    try {
      const body = await readBody(req);
      const xyUsername = normalizeUsername(body.xyUsername);
      const learnUsername = normalizeUsername(body.learnUsername);
      const code = String(body.code || "").trim().replace(/\s+/g, "");

      const db = loadDb();
      const pending = (db.pendingLearnLinks || []).find(
        (p) => p.xyUsername === xyUsername && (!learnUsername || p.learnUsername === learnUsername)
      );
      let verifiedLearnUser = learnUsername || pending?.learnUsername || "";
      let codeMatched = false;

      if (pending) {
        if (pending.expiresAt < Date.now()) {
          db.pendingLearnLinks = db.pendingLearnLinks.filter((p) => p.xyUsername !== xyUsername);
          saveDb(db);
          return sendJson(res, 403, { error: "Denied: Confirmation code expired (10-minute limit)." });
        }
        if (pending.code === code) {
          codeMatched = true;
          verifiedLearnUser = pending.learnUsername;
        }
      }

      if (!codeMatched && code.length === 6) {
        const learnDb = lookupXytroxLearnDb();
        const learnProfileUser = normalizeUsername(learnDb?.profile?.username);
        if (learnDb && (!verifiedLearnUser || learnProfileUser === verifiedLearnUser)) {
          const matchingNotif = (learnDb.notifications || []).find((n) => {
            const text = `${n.title || ""} ${n.body || ""} ${n.message || ""} ${n.code || ""}`;
            const notExpired = !n.expiresAt || n.expiresAt >= Date.now();
            const within10Min = !n.createdAt || (Date.now() - n.createdAt) <= LEARN_CODE_TTL_MS;
            return notExpired && within10Min && text.includes(code);
          });
          if (matchingNotif) {
            codeMatched = true;
            verifiedLearnUser = learnProfileUser;
          }
        }
      }

      if (!codeMatched) return sendJson(res, 403, { error: "Denied: Invalid Xytrox Learn confirmation code." });

      const user = requireRegisteredUser(db, xyUsername, req);
      if (!user) return sendJson(res, 404, { error: "User not found." });

      const learnAcc = lookupXytroxLearnAccount(verifiedLearnUser);
      user.hasXytroxLearn = true;
      user.xytroxLearnUsername = verifiedLearnUser;
      user.xytroxLearnTier = learnAcc?.tier || "free";
      if (learnAcc?.courseOfStudy && !user.courseOfStudy) user.courseOfStudy = learnAcc.courseOfStudy;

      db.pendingLearnLinks = db.pendingLearnLinks.filter((p) => p.xyUsername !== xyUsername);
      db.lastSyncAt = Date.now();
      saveDb(db);
      return sendJson(res, 200, { ok: true, user: sanitizeUser(user) });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Contact Nickname
  if (req.method === "POST" && pathname === "/api/contacts/alias") {
    try {
      const body = await readBody(req);
      const db = loadDb();
      const owner = requireRegisteredUser(db, body.ownerUsername, req);
      if (!owner) return sendJson(res, 401, { error: "Registered account required." });
      const target = normalizeUsername(body.targetUsername);
      if (!target) return sendJson(res, 400, { error: "Target username required." });
      owner.contactAliases = owner.contactAliases || {};
      const cleanAlias = String(body.alias || "").trim().slice(0, 40);
      if (cleanAlias) owner.contactAliases[target] = cleanAlias;
      else delete owner.contactAliases[target];
      db.lastSyncAt = Date.now();
      saveDb(db);
      return sendJson(res, 200, { user: sanitizeUser(owner) });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Block / Unblock User
  if (req.method === "POST" && pathname === "/api/users/block") {
    try {
      const body = await readBody(req);
      const db = loadDb();
      const owner = requireRegisteredUser(db, body.username, req);
      if (!owner) return sendJson(res, 401, { error: "Unauthorized." });
      const target = normalizeUsername(body.targetUsername);
      owner.blockedUsers = Array.isArray(owner.blockedUsers) ? owner.blockedUsers : [];
      if (owner.blockedUsers.includes(target)) {
        owner.blockedUsers = owner.blockedUsers.filter((u) => u !== target);
      } else if (target && target !== owner.username) {
        owner.blockedUsers.push(target);
      }
      db.lastSyncAt = Date.now();
      saveDb(db);
      return sendJson(res, 200, { user: sanitizeUser(owner) });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Report Abuse / Spam
  if (req.method === "POST" && pathname === "/api/reports") {
    try {
      const body = await readBody(req);
      const db = loadDb();
      const reporter = requireRegisteredUser(db, body.username, req);
      if (!reporter) return sendJson(res, 401, { error: "Unauthorized." });
      db.reports = db.reports || [];
      db.reports.push({
        id: `rep-${Date.now().toString(36)}`,
        reporter: reporter.username,
        targetType: body.targetType || "user",
        targetId: String(body.targetId || ""),
        reason: String(body.reason || "Inappropriate content").slice(0, 300),
        createdAt: Date.now()
      });
      saveDb(db);
      return sendJson(res, 201, { ok: true, message: "Report submitted for review." });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Profile & Settings Update
  if (req.method === "POST" && pathname === "/api/profile") {
    try {
      const body = await readBody(req);
      const db = loadDb();
      const user = requireRegisteredUser(db, body.username, req);
      if (!user) return sendJson(res, 404, { error: "User not found." });

      if (body.name !== undefined && String(body.name).trim()) {
        user.name = String(body.name).trim().slice(0, 48);
        user.avatar = makeAvatar(user.name);
      }
      if (body.bio !== undefined) user.bio = String(body.bio).trim().slice(0, 160);
      if (body.courseOfStudy !== undefined) user.courseOfStudy = String(body.courseOfStudy).trim().slice(0, 80);
      if (body.photoUrl !== undefined) user.photoUrl = String(body.photoUrl || "");
      if (body.profileVisibility === "private" || body.profileVisibility === "public") {
        user.profileVisibility = body.profileVisibility;
      }
      if (body.settings && typeof body.settings === "object") {
        user.settings = { ...(user.settings || {}), ...body.settings };
      }
      if (body.unlinkXytroxLearn) {
        user.hasXytroxLearn = false;
        user.xytroxLearnUsername = "";
        user.xytroxLearnTier = "free";
      }

      db.lastSyncAt = Date.now();
      saveDb(db);
      return sendJson(res, 200, { user: sanitizeUser(user) });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // View Profile
  if (req.method === "GET" && pathname.startsWith("/api/users/") && pathname.endsWith("/profile")) {
    const targetUsername = normalizeUsername(pathname.split("/")[3]);
    const viewer = normalizeUsername(url.searchParams.get("viewer") || "");
    const db = loadDb();
    const target = db.users.find((u) => u.username === targetUsername);
    if (!target) return sendJson(res, 404, { error: "User not found." });
    return sendJson(res, 200, { profile: sanitizePublicProfile(target, viewer, db) });
  }

  // Search Users
  if (req.method === "GET" && pathname === "/api/users/search") {
    const rawQ = String(url.searchParams.get("q") || "").trim().replace(/^@+/, "").toLowerCase();
    const exclude = normalizeUsername(url.searchParams.get("exclude") || "");
    const db = loadDb();
    const matches = db.users
      .filter((u) => !u.isVirtual && u.username !== exclude)
      .filter((u) => !rawQ || u.username.includes(rawQ) || (u.profileVisibility !== "private" && (u.name || "").toLowerCase().includes(rawQ)))
      .slice(0, 40)
      .map((u) => sanitizePublicProfile(u, exclude, db));
    return sendJson(res, 200, { users: matches });
  }

  // Global Search (People, Groups, Conversations, Messages, Media)
  if (req.method === "GET" && pathname === "/api/search") {
    const rawQ = String(url.searchParams.get("q") || "").trim().toLowerCase();
    const username = normalizeUsername(url.searchParams.get("username") || "");
    const db = loadDb();
    const user = requireRegisteredUser(db, username, req);
    if (!user) return sendJson(res, 401, { error: "Registered account required." });

    const { visibleConvs, scopedMessages } = getScopedState(db, user.username, 0);
    const people = db.users
      .filter((u) => !u.isVirtual && u.username !== user.username)
      .filter((u) => !rawQ || u.username.includes(rawQ) || (u.profileVisibility !== "private" && (u.name || "").toLowerCase().includes(rawQ)))
      .slice(0, 10)
      .map((u) => sanitizePublicProfile(u, user.username, db));
    const groups = visibleConvs.filter((c) => c.type === "group" && (!rawQ || c.title.toLowerCase().includes(rawQ)));
    const conversations = visibleConvs.filter((c) => !rawQ || c.title.toLowerCase().includes(rawQ));
    const messages = rawQ
      ? scopedMessages.filter((m) => (m.text || "").toLowerCase().includes(rawQ)).slice(-20).reverse()
      : [];
    const media = scopedMessages
      .filter((m) => m.attachment && (!rawQ || (m.attachment.name || "").toLowerCase().includes(rawQ)))
      .slice(-20)
      .reverse();

    return sendJson(res, 200, { people, groups, conversations, messages, media });
  }

  // Start DM
  if (req.method === "POST" && pathname === "/api/dm") {
    try {
      const body = await readBody(req);
      const from = normalizeUsername(body.fromUsername);
      const to = normalizeUsername(body.toUsername);
      if (!from || !to) return sendJson(res, 400, { error: "Both usernames required." });
      if (from === to) return sendJson(res, 400, { error: "Cannot DM yourself." });

      const db = loadDb();
      if (!requireRegisteredUser(db, from, req)) return sendJson(res, 401, { error: "Registered account required." });
      if (to === "stacey") {
        const conv = ensureUserStaceyDm(db, from);
        saveDb(db);
        return sendJson(res, 200, { conversation: conv });
      }

      const targetUser = db.users.find((u) => u.username === to && !u.isVirtual);
      if (!targetUser) return sendJson(res, 404, { error: `User @${to} not found.` });

      const pair = [from, to].sort();
      const dmId = `dm-${pair[0]}--${pair[1]}`;
      let conv = db.conversations.find((c) => c.id === dmId);
      if (!conv) {
        conv = {
          id: dmId,
          type: "dm",
          participants: pair,
          title: `@${to}`,
          subtitle: targetUser.profileVisibility === "private" ? "Direct message · Private profile" : `Direct message · ${targetUser.name}`,
          avatar: targetUser.avatar || makeAvatar(to),
          photoUrl: "",
          createdAt: Date.now()
        };
        db.conversations.push(conv);
        db.lastSyncAt = Date.now();
        saveDb(db);
        broadcastDelta("conversation", conv);
      }
      return sendJson(res, 200, { conversation: personalizeConversation(conv, from, db) });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Typing Indicator
  if (req.method === "POST" && pathname === "/api/typing") {
    const body = await readBody(req);
    const db = loadDb();
    const user = requireRegisteredUser(db, body.username, req);
    if (!user) return sendJson(res, 401, { error: "Unauthorized." });
    broadcastDelta("typing", {
      conversationId: body.conversationId,
      username: user.username,
      isTyping: Boolean(body.isTyping)
    });
    return sendJson(res, 200, { ok: true });
  }

  // Mark Conversation Read (Read Receipts)
  if (req.method === "POST" && pathname.startsWith("/api/conversations/") && pathname.endsWith("/read")) {
    const convId = pathname.split("/")[3];
    const body = await readBody(req);
    const db = loadDb();
    const user = requireRegisteredUser(db, body.username, req);
    if (!user) return sendJson(res, 401, { error: "Unauthorized." });
    if (user.settings?.readReceipts === false) return sendJson(res, 200, { ok: true, skipped: true });

    let changed = false;
    for (const m of db.messages) {
      if (m.conversationId === convId && m.senderUsername !== user.username && m.status !== "read") {
        m.status = "read";
        m.syncedAt = Date.now();
        changed = true;
      }
    }
    if (changed) {
      db.lastSyncAt = Date.now();
      saveDb(db);
      broadcastDelta("read-receipt", { conversationId: convId, reader: user.username });
    }
    return sendJson(res, 200, { ok: true });
  }

  // Clear Conversation History (for Stacey or DM/group)
  if (req.method === "POST" && pathname.startsWith("/api/conversations/") && pathname.endsWith("/clear")) {
    const convId = pathname.split("/")[3];
    const body = await readBody(req);
    const db = loadDb();
    const user = requireRegisteredUser(db, body.username, req);
    if (!user) return sendJson(res, 401, { error: "Unauthorized." });
    db.messages = db.messages.filter((m) => m.conversationId !== convId);
    db.lastSyncAt = Date.now();
    saveDb(db);
    return sendJson(res, 200, { ok: true });
  }

  // Create Group
  if (req.method === "POST" && pathname === "/api/groups") {
    try {
      const body = await readBody(req);
      const title = String(body.title || "").trim();
      const creator = normalizeUsername(body.creatorUsername);
      if (!title) return sendJson(res, 400, { error: "Group name is required." });
      if (!creator) return sendJson(res, 400, { error: "Creator username is required." });

      const db = loadDb();
      if (!requireRegisteredUser(db, creator, req)) return sendJson(res, 401, { error: "Registered account required." });

      const group = {
        id: `grp-${Date.now().toString(36)}`,
        type: "group",
        title: title.startsWith("#") ? title : `# ${title}`,
        subtitle: `1 member · Permission-protected`,
        description: String(body.description || "").trim(),
        announcement: "",
        invitePolicy: "all-members",
        inviteCode: crypto.randomBytes(5).toString("hex"),
        avatar: makeAvatar(title),
        photoUrl: String(body.photoUrl || ""),
        members: [creator],
        admins: [creator],
        moderators: [],
        memberAliases: {},
        createdAt: Date.now()
      };
      db.conversations.push(group);
      db.lastSyncAt = Date.now();
      saveDb(db);
      broadcastDelta("conversation", group);
      return sendJson(res, 201, { conversation: group });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Join Group via Invite Link Code
  if (req.method === "POST" && pathname === "/api/groups/join-link") {
    try {
      const body = await readBody(req);
      const db = loadDb();
      const user = requireRegisteredUser(db, body.username, req);
      if (!user) return sendJson(res, 401, { error: "Registered account required." });
      const code = String(body.inviteCode || "").trim();
      const group = db.conversations.find((c) => c.type === "group" && c.inviteCode === code);
      if (!group) return sendJson(res, 404, { error: "Invalid group invite code." });
      if (!group.members.includes(user.username)) {
        group.members.push(user.username);
        group.subtitle = `${group.members.length} members · Permission-protected`;
        db.lastSyncAt = Date.now();
        saveDb(db);
        broadcastDelta("conversation", group);
      }
      return sendJson(res, 200, { conversation: group });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Group Photo
  if (req.method === "POST" && pathname.startsWith("/api/groups/") && pathname.endsWith("/photo")) {
    try {
      const groupId = pathname.split("/")[3];
      const body = await readBody(req);
      const username = normalizeUsername(body.username);
      const db = loadDb();
      const group = db.conversations.find((c) => c.id === groupId && c.type === "group");
      if (!group) return sendJson(res, 404, { error: "Group not found." });
      if (!group.members.includes(username)) return sendJson(res, 403, { error: "Not a member." });
      group.photoUrl = String(body.photoUrl || "");
      db.lastSyncAt = Date.now();
      saveDb(db);
      broadcastDelta("conversation", group);
      return sendJson(res, 200, { conversation: group });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Group Settings (name, description, announcement, invitePolicy)
  if (req.method === "POST" && pathname.startsWith("/api/groups/") && pathname.endsWith("/settings")) {
    try {
      const groupId = pathname.split("/")[3];
      const body = await readBody(req);
      const db = loadDb();
      const user = requireRegisteredUser(db, body.username, req);
      if (!user) return sendJson(res, 401, { error: "Registered account required." });

      const group = db.conversations.find((c) => c.id === groupId && c.type === "group");
      if (!group) return sendJson(res, 404, { error: "Group not found." });
      if (!group.members.includes(user.username)) return sendJson(res, 403, { error: "Not a member." });

      if (body.title !== undefined && String(body.title).trim()) {
        const t = String(body.title).trim().slice(0, 60);
        group.title = t.startsWith("#") ? t : `# ${t}`;
      }
      if (body.description !== undefined) group.description = String(body.description).trim().slice(0, 160);
      if (body.announcement !== undefined) group.announcement = String(body.announcement).trim().slice(0, 300);
      if (body.invitePolicy === "admins-only" || body.invitePolicy === "all-members") {
        if ((group.admins || []).includes(user.username)) group.invitePolicy = body.invitePolicy;
      }

      db.lastSyncAt = Date.now();
      saveDb(db);
      broadcastDelta("conversation", group);
      return sendJson(res, 200, { conversation: group });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Group Role / Kick Member
  if (req.method === "POST" && pathname.startsWith("/api/groups/") && pathname.endsWith("/kick")) {
    const groupId = pathname.split("/")[3];
    const body = await readBody(req);
    const db = loadDb();
    const actor = requireRegisteredUser(db, body.username, req);
    if (!actor) return sendJson(res, 401, { error: "Unauthorized." });
    const group = db.conversations.find((c) => c.id === groupId && c.type === "group");
    if (!group) return sendJson(res, 404, { error: "Group not found." });
    if (!(group.admins || []).includes(actor.username) && !(group.moderators || []).includes(actor.username)) {
      return sendJson(res, 403, { error: "Only admins or moderators can remove members." });
    }
    const target = normalizeUsername(body.targetUsername);
    if ((group.admins || []).includes(target)) return sendJson(res, 403, { error: "Cannot remove an admin." });
    group.members = group.members.filter((m) => m !== target);
    group.moderators = (group.moderators || []).filter((m) => m !== target);
    group.subtitle = `${group.members.length} members · Permission-protected`;
    db.lastSyncAt = Date.now();
    saveDb(db);
    broadcastDelta("conversation", group);
    return sendJson(res, 200, { conversation: group });
  }

  if (req.method === "POST" && pathname.startsWith("/api/groups/") && pathname.endsWith("/role")) {
    const groupId = pathname.split("/")[3];
    const body = await readBody(req);
    const db = loadDb();
    const actor = requireRegisteredUser(db, body.username, req);
    if (!actor) return sendJson(res, 401, { error: "Unauthorized." });
    const group = db.conversations.find((c) => c.id === groupId && c.type === "group");
    if (!group) return sendJson(res, 404, { error: "Group not found." });
    if (!(group.admins || []).includes(actor.username)) return sendJson(res, 403, { error: "Only admins can assign roles." });
    const target = normalizeUsername(body.targetUsername);
    group.moderators = Array.isArray(group.moderators) ? group.moderators : [];
    if (body.role === "moderator" && !group.moderators.includes(target)) group.moderators.push(target);
    else if (body.role === "member") group.moderators = group.moderators.filter((m) => m !== target);
    db.lastSyncAt = Date.now();
    saveDb(db);
    broadcastDelta("conversation", group);
    return sendJson(res, 200, { conversation: group });
  }

  // Leave Group
  if (req.method === "POST" && pathname.startsWith("/api/groups/") && pathname.endsWith("/leave")) {
    try {
      const groupId = pathname.split("/")[3];
      const body = await readBody(req);
      const db = loadDb();
      const user = requireRegisteredUser(db, body.username, req);
      if (!user) return sendJson(res, 401, { error: "Registered account required." });

      const group = db.conversations.find((c) => c.id === groupId && c.type === "group");
      if (!group) return sendJson(res, 404, { error: "Group not found." });

      group.members = group.members.filter((m) => m !== user.username);
      group.admins = (group.admins || []).filter((a) => a !== user.username);
      group.moderators = (group.moderators || []).filter((m) => m !== user.username);
      if (group.memberAliases) delete group.memberAliases[user.username];
      group.subtitle = `${group.members.length} members · Permission-protected`;
      db.lastSyncAt = Date.now();
      saveDb(db);
      broadcastDelta("conversation", group);
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Group Alias
  if (req.method === "POST" && pathname.startsWith("/api/groups/") && pathname.endsWith("/alias")) {
    try {
      const groupId = pathname.split("/")[3];
      const body = await readBody(req);
      const db = loadDb();
      const user = requireRegisteredUser(db, body.username, req);
      if (!user) return sendJson(res, 401, { error: "Registered account required." });
      const group = db.conversations.find((c) => c.id === groupId && c.type === "group");
      if (!group) return sendJson(res, 404, { error: "Group not found." });
      if (!group.members.includes(user.username)) return sendJson(res, 403, { error: "Not a member." });

      group.memberAliases = group.memberAliases || {};
      const cleanAlias = String(body.alias || "").trim().slice(0, 32);
      if (cleanAlias) {
        const lower = cleanAlias.toLowerCase();
        const conflict = group.members.some((m) => m !== user.username && ((group.memberAliases[m] || "").toLowerCase() === lower || m.toLowerCase() === lower));
        if (conflict) return sendJson(res, 409, { error: `The group name "${cleanAlias}" is already taken in ${group.title}.` });
        group.memberAliases[user.username] = cleanAlias;
      } else {
        delete group.memberAliases[user.username];
      }
      db.lastSyncAt = Date.now();
      saveDb(db);
      broadcastDelta("conversation", group);
      return sendJson(res, 200, { conversation: group });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // List Group Members
  if (req.method === "GET" && pathname.startsWith("/api/groups/") && pathname.endsWith("/members")) {
    const groupId = pathname.split("/")[3];
    const viewerUsername = normalizeUsername(url.searchParams.get("viewer") || "");
    const db = loadDb();
    const viewer = requireRegisteredUser(db, viewerUsername, req);
    if (!viewer) return sendJson(res, 401, { error: "Registered account required." });
    const group = db.conversations.find((c) => c.id === groupId && c.type === "group");
    if (!group) return sendJson(res, 404, { error: "Group not found." });
    if (!group.members.includes(viewer.username)) return sendJson(res, 403, { error: "Not a member." });

    const isPro = Boolean(viewer.hasXytroxLearn && viewer.xytroxLearnTier === "pro");
    const members = group.members.map((mUsername) => {
      const usr = db.users.find((u) => u.username === mUsername);
      const groupAlias = group.memberAliases?.[mUsername] || "";
      const contactAlias = viewer.contactAliases?.[mUsername] || "";
      const isSelf = mUsername === viewer.username;
      const showActualUsername = isSelf || isPro || !groupAlias;
      const isPrivate = usr?.profileVisibility === "private";
      return {
        displayName: contactAlias || groupAlias || (isPrivate ? `@${mUsername}` : (usr?.name || `@${mUsername}`)),
        username: showActualUsername ? mUsername : "",
        avatar: usr?.avatar || makeAvatar(groupAlias || mUsername),
        photoUrl: !groupAlias && !isPrivate ? (usr?.photoUrl || "") : "",
        isAdmin: (group.admins || []).includes(mUsername),
        isModerator: (group.moderators || []).includes(mUsername),
        isSelf,
        hasGroupAlias: Boolean(groupAlias)
      };
    });
    return sendJson(res, 200, { members });
  }

  // Group Permission Invite
  if (req.method === "POST" && pathname.startsWith("/api/groups/") && pathname.endsWith("/invite")) {
    try {
      const groupId = pathname.split("/")[3];
      const body = await readBody(req);
      const fromUsername = normalizeUsername(body.fromUsername);
      const toUsername = normalizeUsername(body.toUsername);
      if (!fromUsername || !toUsername) return sendJson(res, 400, { error: "Usernames required." });
      if (toUsername === "stacey") return sendJson(res, 400, { error: "Stacey is in her own DM." });

      const db = loadDb();
      const group = db.conversations.find((c) => c.id === groupId && c.type === "group");
      if (!group) return sendJson(res, 404, { error: "Group not found." });
      if (!group.members.includes(fromUsername)) return sendJson(res, 403, { error: "Only members can invite." });
      if (group.invitePolicy === "admins-only" && !(group.admins || []).includes(fromUsername)) {
        return sendJson(res, 403, { error: "Only group admins can invite members." });
      }
      const targetUser = db.users.find((u) => u.username === toUsername && !u.isVirtual);
      if (!targetUser) return sendJson(res, 404, { error: `No registered user @${toUsername} found.` });
      if (group.members.includes(toUsername)) return sendJson(res, 409, { error: `@${toUsername} is already a member.` });
      const existingInvite = db.groupInvites.find((inv) => inv.groupId === groupId && inv.toUsername === toUsername && inv.status === "pending");
      if (existingInvite) return sendJson(res, 409, { error: `Invite already pending for @${toUsername}.` });

      const invite = {
        id: `inv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        groupId: group.id,
        groupTitle: group.title,
        fromUsername,
        toUsername,
        status: "pending",
        createdAt: Date.now()
      };
      db.groupInvites.push(invite);
      db.lastSyncAt = Date.now();
      saveDb(db);
      broadcastDelta("invite", invite);
      return sendJson(res, 201, { invite });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Respond to Group Invite
  if (req.method === "POST" && pathname.startsWith("/api/invites/") && pathname.endsWith("/respond")) {
    try {
      const inviteId = pathname.split("/")[3];
      const body = await readBody(req);
      const username = normalizeUsername(body.username);
      const action = body.action;
      const db = loadDb();
      const invite = db.groupInvites.find((i) => i.id === inviteId);
      if (!invite) return sendJson(res, 404, { error: "Invite not found." });
      if (invite.toUsername !== username) return sendJson(res, 403, { error: "Not your invite." });
      if (invite.status !== "pending") return sendJson(res, 400, { error: `Already ${invite.status}.` });

      invite.status = action === "accept" ? "accepted" : "declined";
      invite.respondedAt = Date.now();

      let joinedGroup = null;
      if (action === "accept") {
        const group = db.conversations.find((c) => c.id === invite.groupId && c.type === "group");
        if (group && !group.members.includes(username)) {
          group.members.push(username);
          group.subtitle = `${group.members.length} members · Permission-protected`;
          joinedGroup = group;
          const joinMsg = {
            id: `msg-join-${Date.now()}`,
            conversationId: group.id,
            senderId: "system",
            senderUsername: "system",
            senderName: "XY Chat",
            text: `@${username} accepted the invite and joined ${group.title}.`,
            createdAt: Date.now(),
            syncedAt: Date.now(),
            status: "delivered",
            reactions: {}
          };
          db.messages.push(joinMsg);
          broadcastDelta("message", joinMsg);
        }
      }
      db.lastSyncAt = Date.now();
      saveDb(db);
      if (joinedGroup) broadcastDelta("conversation", joinedGroup);
      return sendJson(res, 200, { invite, group: joinedGroup });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Message Edit, Pin, Delete
  if (req.method === "POST" && pathname.startsWith("/api/messages/") && pathname.endsWith("/edit")) {
    const msgId = decodeURIComponent(pathname.split("/")[3]);
    const body = await readBody(req);
    const db = loadDb();
    const user = requireRegisteredUser(db, body.username, req);
    if (!user) return sendJson(res, 401, { error: "Unauthorized." });
    const msg = db.messages.find((m) => m.id === msgId || m.clientId === msgId);
    if (!msg) return sendJson(res, 404, { error: "Message not found." });
    if (msg.senderUsername !== user.username) return sendJson(res, 403, { error: "Can only edit your own messages." });
    msg.text = String(body.text || "").trim().slice(0, 4000);
    msg.editedAt = Date.now();
    msg.syncedAt = Date.now();
    db.lastSyncAt = Date.now();
    saveDb(db);
    broadcastDelta("message-updated", msg);
    return sendJson(res, 200, { message: msg });
  }

  if (req.method === "POST" && pathname.startsWith("/api/messages/") && pathname.endsWith("/pin")) {
    const msgId = decodeURIComponent(pathname.split("/")[3]);
    const body = await readBody(req);
    const db = loadDb();
    const user = requireRegisteredUser(db, body.username, req);
    if (!user) return sendJson(res, 401, { error: "Unauthorized." });
    const msg = db.messages.find((m) => m.id === msgId || m.clientId === msgId);
    if (!msg) return sendJson(res, 404, { error: "Message not found." });
    msg.pinned = !msg.pinned;
    msg.syncedAt = Date.now();
    db.lastSyncAt = Date.now();
    saveDb(db);
    broadcastDelta("message-updated", msg);
    return sendJson(res, 200, { message: msg });
  }

  if (req.method === "POST" && pathname.startsWith("/api/messages/") && pathname.endsWith("/delete")) {
    try {
      const msgId = decodeURIComponent(pathname.split("/")[3]);
      const body = await readBody(req);
      const db = loadDb();
      const user = requireRegisteredUser(db, body.username, req);
      if (!user) return sendJson(res, 401, { error: "Registered account required." });

      const idx = db.messages.findIndex((m) => m.id === msgId || m.clientId === msgId);
      if (idx === -1) return sendJson(res, 404, { error: "Message not found." });
      const msg = db.messages[idx];
      if (msg.senderUsername !== user.username) return sendJson(res, 403, { error: "You can only delete your own messages." });

      db.messages.splice(idx, 1);
      db.lastSyncAt = Date.now();
      saveDb(db);
      broadcastDelta("message-deleted", { id: msg.id, clientId: msg.clientId, conversationId: msg.conversationId });
      return sendJson(res, 200, { ok: true, id: msg.id });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Social Feeds (with category filter, pagination, edit, delete, reactions)
  if (req.method === "GET" && pathname === "/api/feeds") {
    const category = String(url.searchParams.get("category") || "All");
    const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") || 30)));
    const db = loadDb();
    let all = [...(db.feeds || [])].sort((a, b) => b.createdAt - a.createdAt);
    if (category && category !== "All") {
      all = all.filter((f) => (f.category || "Community") === category);
    }
    return sendJson(res, 200, { feeds: all.slice(offset, offset + limit), total: all.length });
  }

  if (req.method === "POST" && pathname === "/api/feeds") {
    try {
      const body = await readBody(req);
      const db = loadDb();
      const user = requireRegisteredUser(db, body.username, req);
      if (!user) return sendJson(res, 401, { error: "Registered account required to post to feeds." });
      const post = {
        id: `feed-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        authorUsername: user.username,
        authorName: user.profileVisibility === "private" ? `@${user.username}` : user.name,
        authorAvatar: user.avatar || makeAvatar(user.username),
        authorPhotoUrl: user.profileVisibility === "private" ? "" : (user.photoUrl || ""),
        authorHasXytroxLearn: Boolean(user.hasXytroxLearn),
        category: String(body.category || "Community"),
        text: String(body.text || "").trim().slice(0, 2000),
        media: body.media || null,
        likes: [],
        reactions: {},
        comments: [],
        createdAt: Date.now()
      };
      db.feeds = db.feeds || [];
      db.feeds.unshift(post);
      db.lastSyncAt = Date.now();
      saveDb(db);
      broadcastDelta("feed", post);
      return sendJson(res, 201, { post });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (req.method === "POST" && pathname.startsWith("/api/feeds/") && pathname.endsWith("/edit")) {
    const feedId = pathname.split("/")[3];
    const body = await readBody(req);
    const db = loadDb();
    const user = requireRegisteredUser(db, body.username, req);
    if (!user) return sendJson(res, 401, { error: "Unauthorized." });
    const post = (db.feeds || []).find((f) => f.id === feedId);
    if (!post) return sendJson(res, 404, { error: "Post not found." });
    if (post.authorUsername !== user.username) return sendJson(res, 403, { error: "Can only edit your own post." });
    post.text = String(body.text || "").trim().slice(0, 2000);
    post.editedAt = Date.now();
    db.lastSyncAt = Date.now();
    saveDb(db);
    broadcastDelta("feed", post);
    return sendJson(res, 200, { post });
  }

  if (req.method === "POST" && pathname.startsWith("/api/feeds/") && pathname.endsWith("/delete")) {
    const feedId = pathname.split("/")[3];
    const body = await readBody(req);
    const db = loadDb();
    const user = requireRegisteredUser(db, body.username, req);
    if (!user) return sendJson(res, 401, { error: "Unauthorized." });
    const idx = (db.feeds || []).findIndex((f) => f.id === feedId);
    if (idx === -1) return sendJson(res, 404, { error: "Post not found." });
    if (db.feeds[idx].authorUsername !== user.username) return sendJson(res, 403, { error: "Can only delete your own post." });
    db.feeds.splice(idx, 1);
    db.lastSyncAt = Date.now();
    saveDb(db);
    broadcastDelta("feed-deleted", { id: feedId });
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && pathname.startsWith("/api/feeds/") && pathname.endsWith("/like")) {
    try {
      const feedId = pathname.split("/")[3];
      const body = await readBody(req);
      const db = loadDb();
      const user = requireRegisteredUser(db, body.username, req);
      if (!user) return sendJson(res, 401, { error: "Registered account required." });
      const post = (db.feeds || []).find((f) => f.id === feedId);
      if (!post) return sendJson(res, 404, { error: "Post not found." });
      post.likes = post.likes || [];
      if (post.likes.includes(user.username)) post.likes = post.likes.filter((u) => u !== user.username);
      else post.likes.push(user.username);
      db.lastSyncAt = Date.now();
      saveDb(db);
      broadcastDelta("feed", post);
      return sendJson(res, 200, { post });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (req.method === "POST" && pathname.startsWith("/api/feeds/") && pathname.endsWith("/comment")) {
    try {
      const feedId = pathname.split("/")[3];
      const body = await readBody(req);
      const text = String(body.text || "").trim().slice(0, 500);
      if (!text) return sendJson(res, 400, { error: "Comment required." });
      const db = loadDb();
      const user = requireRegisteredUser(db, body.username, req);
      if (!user) return sendJson(res, 401, { error: "Registered account required." });
      const post = (db.feeds || []).find((f) => f.id === feedId);
      if (!post) return sendJson(res, 404, { error: "Post not found." });
      post.comments = post.comments || [];
      post.comments.push({ id: `cmt-${Date.now().toString(36)}`, username: user.username, text, createdAt: Date.now() });
      db.lastSyncAt = Date.now();
      saveDb(db);
      broadcastDelta("feed", post);
      return sendJson(res, 200, { post });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Delta Sync
  if (req.method === "GET" && pathname === "/api/sync") {
    const since = Number(url.searchParams.get("since") || 0);
    const username = normalizeUsername(url.searchParams.get("username") || "");
    const compact = url.searchParams.get("compact") === "1";
    const db = loadDb();
    const regUser = requireRegisteredUser(db, username, req);
    if (!regUser) return sendJson(res, 401, { error: "Registered account required to sync." });
    regUser.lastSeenAt = Date.now();

    const learnAcc = regUser.hasXytroxLearn && regUser.xytroxLearnUsername
      ? lookupXytroxLearnAccount(regUser.xytroxLearnUsername)
      : null;
    if (learnAcc && regUser.xytroxLearnTier !== learnAcc.tier) {
      regUser.xytroxLearnTier = learnAcc.tier;
      saveDb(db);
    }
    ensureUserStaceyDm(db, regUser.username);
    const { visibleConvs, scopedMessages, pendingInvites, feeds } = getScopedState(db, regUser.username, since);
    const etag = `"${crypto
      .createHash("sha1")
      .update(`${regUser.username}:${since}:${scopedMessages.length}:${pendingInvites.length}:${feeds.length}:${db.lastSyncAt}`)
      .digest("hex")
      .slice(0, 12)}"`;

    if (req.headers["if-none-match"] === etag) {
      res.writeHead(304, { ETag: etag });
      res.end();
      return;
    }

    if (compact && since > 0) {
      return sendJson(
        res,
        200,
        {
          t: Date.now(),
          inv: pendingInvites,
          f: feeds,
          m: scopedMessages.map((m) => ({
            i: m.id, c: m.conversationId, s: m.senderId, u: m.senderUsername, n: m.senderName,
            x: m.text, a: m.attachment || null, r2: m.replyTo || null, fwd: m.forwarded || false,
            pin: m.pinned || false, ed: m.editedAt || null, at: m.createdAt, st: m.status, r: m.reactions || {}
          }))
        },
        { ETag: etag }
      );
    }

    return sendJson(res, 200, { serverTime: Date.now(), conversations: visibleConvs, messages: scopedMessages, invites: pendingInvites, feeds }, { ETag: etag });
  }

  // SSE Stream
  if (req.method === "GET" && pathname === "/api/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write(`event: connected\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
    sseClients.add(res);
    req.on("close", () => sseClients.delete(res));
    return;
  }

  // Outbox Flush (supports replyTo, forwarded, Stacey optional AI)
  if (req.method === "POST" && pathname === "/api/outbox/flush") {
    try {
      const body = await readBody(req);
      const items = Array.isArray(body.items) ? body.items : [];
      const db = loadDb();
      const acked = [];
      const createdMessages = [];

      for (const item of items) {
        if (item.kind === "message" && item.payload) {
          const p = item.payload;
          const exists = db.messages.find((m) => m.clientId && m.clientId === p.clientId);
          if (exists) {
            acked.push({ outboxId: item.outboxId, serverId: exists.id, status: "delivered" });
            continue;
          }

          const senderUser = requireRegisteredUser(db, p.senderUsername, req);
          if (!senderUser) continue;
          const senderUsername = senderUser.username;
          const convId = p.conversationId.startsWith("dm-stacey") ? staceyDmIdFor(senderUsername) : p.conversationId;

          const msg = {
            id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            clientId: p.clientId,
            conversationId: convId,
            senderId: senderUser.id,
            senderUsername,
            senderName: senderUser.name,
            senderHasXytroxLearn: Boolean(senderUser.hasXytroxLearn),
            text: String(p.text || "").slice(0, 4000),
            attachment: p.attachment || null,
            replyTo: p.replyTo || null,
            forwarded: Boolean(p.forwarded),
            createdAt: Number(p.createdAt) || Date.now(),
            syncedAt: Date.now(),
            status: "delivered",
            reactions: {}
          };
          db.messages.push(msg);
          createdMessages.push(msg);
          acked.push({ outboxId: item.outboxId, serverId: msg.id, status: "delivered" });

          if (convId === staceyDmIdFor(senderUsername) && senderUser.settings?.enableStacey !== false) {
            const history = db.messages.filter((m) => m.conversationId === convId).slice(-10);
            const aiReplyText = await generateStaceyChatReply({
              message: p.text || "(sent media)",
              history,
              user: senderUser
            });
            const replyMsg = {
              id: `msg-${Date.now() + 1}-${Math.random().toString(36).slice(2, 6)}`,
              conversationId: convId,
              senderId: "stacey",
              senderUsername: "stacey",
              senderName: "Stacey (Xytrox AI)",
              senderHasXytroxLearn: true,
              isAi: true,
              text: aiReplyText,
              createdAt: Date.now() + 2,
              syncedAt: Date.now() + 2,
              status: "delivered",
              reactions: {}
            };
            db.messages.push(replyMsg);
            createdMessages.push(replyMsg);
          }
        } else if (item.kind === "reaction" && item.payload) {
          const { messageId, emoji, userId } = item.payload;
          const msg = db.messages.find((m) => m.id === messageId || m.clientId === messageId);
          if (msg) {
            msg.reactions = msg.reactions || {};
            const list = msg.reactions[emoji] || [];
            if (list.includes(userId)) {
              msg.reactions[emoji] = list.filter((u) => u !== userId);
              if (msg.reactions[emoji].length === 0) delete msg.reactions[emoji];
            } else {
              msg.reactions[emoji] = [...list, userId];
            }
            msg.syncedAt = Date.now();
          }
          acked.push({ outboxId: item.outboxId, status: "delivered" });
        }
      }

      db.lastSyncAt = Date.now();
      saveDb(db);
      for (const msg of createdMessages) broadcastDelta("message", msg);

      return sendJson(res, 200, { ok: true, serverTime: db.lastSyncAt, acked, newMessages: createdMessages });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  const cleanPath = pathname === "/" ? "/index.html" : pathname;
  const cacheHdr = cleanPath === "/sw.js" ? "no-cache" : "public, max-age=300";
  return serveFileFromDir(PUBLIC_DIR, cleanPath, res, cacheHdr);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`XY Chat running at http://0.0.0.0:${PORT}`);
});
