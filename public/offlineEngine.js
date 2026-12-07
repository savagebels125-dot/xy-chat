// XY Chat (Zie Chat) — Per-User Isolated Offline Storage, Direct Offline Send / Queue Option, Feeds & Local Mesh

const DB_VERSION = 1;
const MESH_CHANNEL = "xy-chat-mesh-v4";
const SESSION_KEY = "xy_chat_active_user";
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024; // 25 MB

function openUserDb(username) {
  const dbName = `xyChatDB_user_${username}`;
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("conversations")) db.createObjectStore("conversations", { keyPath: "id" });
      if (!db.objectStoreNames.contains("messages")) {
        const msgStore = db.createObjectStore("messages", { keyPath: "id" });
        msgStore.createIndex("by_conv", "conversationId", { unique: false });
        msgStore.createIndex("by_created", "createdAt", { unique: false });
      }
      if (!db.objectStoreNames.contains("invites")) db.createObjectStore("invites", { keyPath: "id" });
      if (!db.objectStoreNames.contains("feeds")) db.createObjectStore("feeds", { keyPath: "id" });
      if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "outboxId" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function readBlobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export class XyOfflineEngine {
  constructor(onUpdate) {
    this.onUpdate = onUpdate;
    this.db = null;
    this.user = null;
    this.mesh = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(MESH_CHANNEL) : null;
    this.mode = navigator.onLine ? "online" : "offline";
    this.manualMode = null;
    this.offlineBehavior = "send";
    this.lastSyncAt = 0;
    this.etag = null;
    this.bytesUsed = 0;
    this.bytesSaved = 0;
    this.eventSource = null;
    this.pollTimer = null;
    this.flushTimer = null;
    this.retryDelay = 1500;
    this.tabId = `tab-${Math.random().toString(36).slice(2, 8)}`;
  }

  staceyDmId() {
    return this.user ? `dm-stacey--${this.user.username}` : "dm-stacey";
  }

  async init() {
    if (this.mesh) {
      this.mesh.onmessage = async (ev) => {
        const data = ev.data;
        if (!data || data.originTab === this.tabId || !this.db || !this.user) return;
        if (data.type === "mesh-message" && data.message) {
          const msg = { ...data.message, viaMesh: true };
          const convId = msg.conversationId || "";
          const u = this.user.username;
          const isStaceyForOther = convId.startsWith("dm-stacey--") && convId !== this.staceyDmId();
          if (isStaceyForOther) return;
          const convs = await this.getConversations();
          if (!convs.some((c) => c.id === convId)) {
            if (convId.startsWith("dm-") && convId.includes(u)) {
              const peer = msg.senderUsername || "peer";
              await this.putOne("conversations", {
                id: convId,
                type: "dm",
                participants: [u, peer].sort(),
                title: `@${peer}`,
                subtitle: `Direct message · @${peer}`,
                avatar: peer.slice(0, 2).toUpperCase()
              });
            } else if (data.conversation) {
              await this.putOne("conversations", data.conversation);
            }
          }
          await this.putOne("messages", msg);
          this.emit("message", msg);
        } else if (data.type === "mesh-delete" && data.messageId) {
          await this.removeMessageLocally(data.messageId);
          this.emit("refresh");
        } else if (data.type === "mesh-reaction" && data.payload) {
          await this.applyReactionLocally(data.payload.messageId, data.payload.emoji, data.payload.userId);
          this.emit("refresh");
        } else if (data.type === "mesh-feed" && data.post) {
          await this.putOne("feeds", data.post);
          this.emit("feeds");
        }
      };
    }

    window.addEventListener("online", () => this.evaluateConnection());
    window.addEventListener("offline", () => this.evaluateConnection());
    if (navigator.connection && typeof navigator.connection.addEventListener === "function") {
      navigator.connection.addEventListener("change", () => this.evaluateConnection());
    }

    try {
      const saved = localStorage.getItem(SESSION_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.username) {
          await this.openForUser(parsed);
        }
      }
    } catch {
      localStorage.removeItem(SESSION_KEY);
    }
  }

  async openForUser(user) {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    this.user = user;
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    this.db = await openUserDb(user.username);
    this.lastSyncAt = (await this.getMeta("lastSyncAt")) || 0;
    this.bytesUsed = (await this.getMeta("bytesUsed")) || 0;
    this.bytesSaved = (await this.getMeta("bytesSaved")) || 0;
    this.offlineBehavior = (await this.getMeta("offlineBehavior")) || "send";
    this.etag = null;

    const existingConvs = await this.getConversations();
    if (existingConvs.length === 0) {
      await this.putOne("conversations", {
        id: this.staceyDmId(),
        type: "dm",
        participants: [user.username, "stacey"],
        title: "Stacey (Xytrox)",
        subtitle: "@stacey · AI Chatbot",
        avatar: "ST",
        photoUrl: ""
      });
    }

    await this.evaluateConnection();
  }

  async setUser(user) {
    await this.openForUser(user);
  }

  async updateUser(user) {
    this.user = user;
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    this.emit("user", user);
  }

  async logout() {
    this.stopTransport();
    if (this.flushTimer) clearTimeout(this.flushTimer);
    localStorage.removeItem(SESSION_KEY);
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    this.user = null;
    this.lastSyncAt = 0;
    this.etag = null;
    this.bytesUsed = 0;
    this.bytesSaved = 0;
  }

  async setOfflineBehavior(behavior) {
    this.offlineBehavior = behavior === "queue" ? "queue" : "send";
    if (this.db) await this.setMeta("offlineBehavior", this.offlineBehavior);
    this.emit("mode", { mode: this.mode });
  }

  emit(type, detail = null) {
    if (this.onUpdate) this.onUpdate(type, detail);
  }

  async getMeta(key) {
    if (!this.db) return null;
    const row = await reqPromise(this.db.transaction("meta", "readonly").objectStore("meta").get(key));
    return row ? row.value : null;
  }

  async setMeta(key, value) {
    if (!this.db) return;
    const tx = this.db.transaction("meta", "readwrite");
    tx.objectStore("meta").put({ key, value });
    await txDone(tx);
  }

  async clearStore(storeName) {
    if (!this.db) return;
    const tx = this.db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).clear();
    await txDone(tx);
  }

  async putOne(storeName, item) {
    if (!this.db) return;
    const tx = this.db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(item);
    await txDone(tx);
  }

  async putMany(storeName, items) {
    if (!this.db || !items || items.length === 0) return;
    const tx = this.db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    for (const item of items) store.put(item);
    await txDone(tx);
  }

  async getConversations() {
    if (!this.db) return [];
    return reqPromise(this.db.transaction("conversations", "readonly").objectStore("conversations").getAll());
  }

  async getInvites() {
    if (!this.db) return [];
    return reqPromise(this.db.transaction("invites", "readonly").objectStore("invites").getAll());
  }

  async getFeeds() {
    if (!this.db) return [];
    const list = await reqPromise(this.db.transaction("feeds", "readonly").objectStore("feeds").getAll());
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }

  async getMessages(conversationId) {
    if (!this.db || !conversationId) return [];
    const idx = this.db.transaction("messages", "readonly").objectStore("messages").index("by_conv");
    const list = await reqPromise(idx.getAll(conversationId));
    return list.sort((a, b) => a.createdAt - b.createdAt);
  }

  async getOutbox() {
    if (!this.db) return [];
    return reqPromise(this.db.transaction("outbox", "readonly").objectStore("outbox").getAll());
  }

  async removeOutbox(outboxIds) {
    if (!this.db || !outboxIds.length) return;
    const tx = this.db.transaction("outbox", "readwrite");
    const store = tx.objectStore("outbox");
    for (const id of outboxIds) store.delete(id);
    await txDone(tx);
  }

  setManualMode(mode) {
    this.manualMode = mode === "auto" ? null : mode;
    this.evaluateConnection();
  }

  async evaluateConnection() {
    if (!this.user) return;
    let nextMode = "online";
    if (this.manualMode) {
      nextMode = this.manualMode;
    } else if (!navigator.onLine) {
      nextMode = "offline";
    } else if (navigator.connection) {
      const eff = navigator.connection.effectiveType;
      if (navigator.connection.saveData || eff === "slow-2g" || eff === "2g") {
        nextMode = "low-signal";
      }
    }

    this.mode = nextMode;
    this.stopTransport();

    if (this.mode === "online") {
      await this.syncFromServer(false);
      await this.flushOutbox();
      this.startSse();
    } else if (this.mode === "low-signal") {
      await this.syncFromServer(true);
      await this.flushOutbox();
      this.startLowSignalPoll();
    }

    this.emit("mode", { mode: this.mode });
  }

  stopTransport() {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  startSse() {
    if (typeof EventSource === "undefined" || !this.user) return;
    this.eventSource = new EventSource("/api/events");
    this.eventSource.addEventListener("message", async (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        const convs = await this.getConversations();
        if (!convs.some((c) => c.id === msg.conversationId)) {
          await this.syncFromServer(this.mode === "low-signal");
        }
        const updatedConvs = await this.getConversations();
        if (updatedConvs.some((c) => c.id === msg.conversationId)) {
          await this.mergeServerMessage(msg);
          this.emit("message", msg);
        }
      } catch {}
    });
    this.eventSource.addEventListener("message-deleted", async (ev) => {
      try {
        const d = JSON.parse(ev.data);
        if (d.id) await this.removeMessageLocally(d.id);
        if (d.clientId) await this.removeMessageLocally(d.clientId);
        this.emit("refresh");
      } catch {}
    });
    this.eventSource.addEventListener("conversation", async (ev) => {
      try {
        const rawConv = JSON.parse(ev.data);
        const u = this.user?.username;
        const belongs =
          (rawConv.type === "dm" && rawConv.participants?.includes(u)) ||
          (rawConv.type === "group" && rawConv.members?.includes(u));
        if (belongs) {
          let conv = rawConv;
          if (conv.type === "dm" && !conv.id.startsWith("dm-stacey")) {
            const peer = (conv.participants || []).find((p) => p !== u) || u;
            conv = {
              ...conv,
              title: `@${peer}`,
              subtitle: `Direct message · @${peer}`,
              avatar: peer.slice(0, 2).toUpperCase()
            };
          }
          await this.putOne("conversations", conv);
          this.emit("refresh");
        }
      } catch {}
    });
    this.eventSource.addEventListener("invite", async (ev) => {
      try {
        const inv = JSON.parse(ev.data);
        if (inv.toUsername === this.user?.username) {
          await this.putOne("invites", inv);
          this.emit("refresh");
        }
      } catch {}
    });
    this.eventSource.addEventListener("feed", async (ev) => {
      try {
        const post = JSON.parse(ev.data);
        await this.putOne("feeds", post);
        this.emit("feeds");
      } catch {}
    });
  }

  startLowSignalPoll() {
    this.pollTimer = setInterval(() => {
      if (this.mode === "low-signal") this.syncFromServer(true);
    }, 8000);
  }

  async recordTraffic(used, saved = 0) {
    this.bytesUsed += used;
    this.bytesSaved += saved;
    await this.setMeta("bytesUsed", this.bytesUsed);
    await this.setMeta("bytesSaved", this.bytesSaved);
    this.emit("telemetry", { bytesUsed: this.bytesUsed, bytesSaved: this.bytesSaved });
  }

  async syncFromServer(compact = false) {
    if (this.mode === "offline" || !this.user) return;
    try {
      const headers = {};
      if (this.etag) headers["If-None-Match"] = this.etag;
      const url = `/api/sync?since=${this.lastSyncAt}&username=${encodeURIComponent(this.user.username)}${compact ? "&compact=1" : ""}`;
      const res = await fetch(url, { headers });

      if (res.status === 401) {
        this.emit("session-expired");
        return;
      }
      if (res.status === 304) {
        await this.recordTraffic(0, 2400);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const newEtag = res.headers.get("ETag");
      if (newEtag) this.etag = newEtag;

      const text = await res.text();
      const data = JSON.parse(text);

      if (compact && data.m) {
        const expanded = data.m.map((m) => ({
          id: m.i,
          conversationId: m.c,
          senderId: m.s,
          senderUsername: m.u,
          senderName: m.n,
          text: m.x,
          attachment: m.a || null,
          createdAt: m.at,
          status: m.st || "delivered",
          reactions: m.r || {}
        }));
        for (const msg of expanded) await this.mergeServerMessage(msg);
        if (Array.isArray(data.inv)) {
          await this.clearStore("invites");
          await this.putMany("invites", data.inv);
        }
        if (Array.isArray(data.f)) await this.putMany("feeds", data.f);
        this.lastSyncAt = data.t || Date.now();
        await this.recordTraffic(text.length, Math.max(0, 2200 - text.length));
      } else {
        if (Array.isArray(data.conversations)) await this.putMany("conversations", data.conversations);
        if (Array.isArray(data.messages)) {
          for (const msg of data.messages) await this.mergeServerMessage(msg);
        }
        if (Array.isArray(data.invites)) {
          await this.clearStore("invites");
          await this.putMany("invites", data.invites);
        }
        if (Array.isArray(data.feeds)) await this.putMany("feeds", data.feeds);
        this.lastSyncAt = data.serverTime || Date.now();
        await this.recordTraffic(text.length, 0);
      }

      await this.setMeta("lastSyncAt", this.lastSyncAt);
      this.retryDelay = 1500;
      this.emit("refresh");
      this.emit("feeds");
    } catch {
      if (!this.manualMode) {
        this.mode = "offline";
        this.emit("mode", { mode: "offline" });
      }
    }
  }

  async mergeServerMessage(serverMsg) {
    if (!this.db) return;
    const tx = this.db.transaction("messages", "readwrite");
    const store = tx.objectStore("messages");
    if (serverMsg.clientId) {
      const existing = await reqPromise(store.get(serverMsg.clientId));
      if (existing) store.delete(serverMsg.clientId);
    }
    store.put(serverMsg);
    await txDone(tx);
  }

  async uploadMedia(fileOrBlob, filename = "media") {
    if (fileOrBlob.size > MAX_MEDIA_BYTES) {
      throw new Error("File exceeds the 25 MB maximum limit.");
    }
    if (this.mode !== "offline") {
      try {
        const res = await fetch("/api/upload", {
          method: "POST",
          headers: {
            "Content-Type": fileOrBlob.type || "application/octet-stream",
            "X-File-Name": encodeURIComponent(filename)
          },
          body: fileOrBlob
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Upload failed");
        return data;
      } catch {}
    }
    const dataUrl = await readBlobAsDataUrl(fileOrBlob);
    return {
      url: dataUrl,
      name: filename,
      mimeType: fileOrBlob.type || "application/octet-stream",
      sizeBytes: fileOrBlob.size
    };
  }

  async sendMessage({ conversationId, text, attachment = null }) {
    if (!this.user) return null;
    const clientId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const isOffline = this.mode === "offline";
    const initialStatus = isOffline
      ? (this.offlineBehavior === "queue" ? "queued" : "sent-offline")
      : "sending";

    const msg = {
      id: clientId,
      clientId,
      conversationId,
      senderId: this.user.id,
      senderUsername: this.user.username,
      senderName: this.user.name,
      senderHasXytroxLearn: Boolean(this.user.hasXytroxLearn),
      text: String(text || "").trim(),
      attachment,
      createdAt: Date.now(),
      status: initialStatus,
      reactions: {}
    };

    await this.putOne("messages", msg);

    if (!isOffline || this.offlineBehavior === "send") {
      if (this.mesh) {
        const convs = await this.getConversations();
        const conv = convs.find((c) => c.id === conversationId) || null;
        this.mesh.postMessage({
          type: "mesh-message",
          originTab: this.tabId,
          conversation: conv,
          message: { ...msg, status: isOffline ? "sent-offline" : "mesh-delivered" }
        });
      }
    }

    await this.putOne("outbox", {
      outboxId: `ob-${clientId}`,
      kind: "message",
      createdAt: msg.createdAt,
      payload: msg
    });
    this.emit("message", msg);
    this.emit("outbox");

    if (isOffline && conversationId === this.staceyDmId() && this.offlineBehavior === "send") {
      setTimeout(async () => {
        const reply = {
          id: `stacey-local-${Date.now()}`,
          conversationId: this.staceyDmId(),
          senderId: "stacey",
          senderUsername: "stacey",
          senderName: "Stacey (Xytrox)",
          text: `Stacey (Offline): You're offline right now, so I can't reach my cloud AI brain, but your message "${String(text).slice(0, 60)}" was sent locally! Switch back to Online for full AI replies.`,
          createdAt: Date.now(),
          status: "sent-offline",
          reactions: {}
        };
        await this.putOne("messages", reply);
        this.emit("message", reply);
      }, 240);
    }

    if (!isOffline) this.scheduleFlush();
    return msg;
  }

  async removeMessageLocally(msgId) {
    if (!this.db || !msgId) return;
    const tx = this.db.transaction("messages", "readwrite");
    tx.objectStore("messages").delete(msgId);
    await txDone(tx);
  }

  async deleteMessage(msgId) {
    await this.removeMessageLocally(msgId);
    if (this.mesh) {
      this.mesh.postMessage({ type: "mesh-delete", originTab: this.tabId, messageId: msgId });
    }
    if (this.mode !== "offline" && this.user) {
      try {
        await fetch(`/api/messages/${encodeURIComponent(msgId)}/delete`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: this.user.username })
        });
      } catch {}
    }
    this.emit("refresh");
  }

  async toggleReaction(messageId, emoji) {
    const userId = this.user?.username || "you";
    await this.applyReactionLocally(messageId, emoji, userId);
    if (this.mesh) {
      this.mesh.postMessage({
        type: "mesh-reaction",
        originTab: this.tabId,
        payload: { messageId, emoji, userId }
      });
    }
    await this.putOne("outbox", {
      outboxId: `ob-react-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind: "reaction",
      createdAt: Date.now(),
      payload: { messageId, emoji, userId }
    });
    this.emit("refresh");
    this.emit("outbox");
    if (this.mode !== "offline") this.scheduleFlush();
  }

  async applyReactionLocally(messageId, emoji, userId) {
    if (!this.db) return;
    const tx = this.db.transaction("messages", "readwrite");
    const store = tx.objectStore("messages");
    const msg = await reqPromise(store.get(messageId));
    if (msg) {
      msg.reactions = msg.reactions || {};
      const list = msg.reactions[emoji] || [];
      if (list.includes(userId)) {
        msg.reactions[emoji] = list.filter((u) => u !== userId);
        if (msg.reactions[emoji].length === 0) delete msg.reactions[emoji];
      } else {
        msg.reactions[emoji] = [...list, userId];
      }
      store.put(msg);
    }
    await txDone(tx);
  }

  scheduleFlush() {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    const delay = this.mode === "low-signal" ? 1200 : 80;
    this.flushTimer = setTimeout(() => this.flushOutbox(), delay);
  }

  async flushOutbox() {
    if (this.mode === "offline" || !this.user) return;
    const items = await this.getOutbox();
    if (items.length === 0) return;

    try {
      const bodyStr = JSON.stringify({ items });
      const res = await fetch("/api/outbox/flush", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyStr
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      await this.recordTraffic(bodyStr.length, 0);
      await this.removeOutbox((data.acked || []).map((a) => a.outboxId));

      if (Array.isArray(data.newMessages)) {
        for (const msg of data.newMessages) await this.mergeServerMessage(msg);
      }
      this.lastSyncAt = data.serverTime || Date.now();
      await this.setMeta("lastSyncAt", this.lastSyncAt);
      this.retryDelay = 1500;
      this.emit("refresh");
      this.emit("outbox");
    } catch {
      const jitter = Math.floor(Math.random() * 400);
      setTimeout(() => {
        if (this.mode !== "offline") this.flushOutbox();
      }, this.retryDelay + jitter);
      this.retryDelay = Math.min(this.retryDelay * 2, 16000);
    }
  }

  async createGroup(title, photoUrl = "") {
    const res = await fetch("/api/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, photoUrl, creatorUsername: this.user.username })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to create group");
    await this.putOne("conversations", data.conversation);
    this.emit("refresh");
    return data.conversation;
  }

  async updateGroupPhoto(groupId, photoUrl) {
    const res = await fetch(`/api/groups/${encodeURIComponent(groupId)}/photo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: this.user.username, photoUrl })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to update photo");
    await this.putOne("conversations", data.conversation);
    this.emit("refresh");
    return data.conversation;
  }

  async updateGroupSettings(groupId, { title, description }) {
    const res = await fetch(`/api/groups/${encodeURIComponent(groupId)}/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: this.user.username, title, description })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to update group settings");
    await this.putOne("conversations", data.conversation);
    this.emit("refresh");
    return data.conversation;
  }

  async leaveGroup(groupId) {
    const res = await fetch(`/api/groups/${encodeURIComponent(groupId)}/leave`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: this.user.username })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to leave group");
    const tx = this.db.transaction("conversations", "readwrite");
    tx.objectStore("conversations").delete(groupId);
    await txDone(tx);
    this.emit("refresh");
  }

  async fetchFeedsFromServer() {
    if (this.mode === "offline") return;
    try {
      const res = await fetch("/api/feeds");
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.feeds)) {
        await this.putMany("feeds", data.feeds);
      }
    } catch {}
  }

  async setGroupAlias(groupId, alias) {
    const res = await fetch(`/api/groups/${encodeURIComponent(groupId)}/alias`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: this.user.username, alias })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to set group name");
    await this.putOne("conversations", data.conversation);
    await this.syncFromServer(this.mode === "low-signal");
    this.emit("refresh");
    return data.conversation;
  }

  async setContactAlias(targetUsername, alias) {
    const res = await fetch("/api/contacts/alias", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ownerUsername: this.user.username, targetUsername, alias })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to save contact name");
    await this.updateUser(data.user);
    await this.syncFromServer(this.mode === "low-signal");
    this.emit("refresh");
    return data.user;
  }

  async startDm(toUsername) {
    const res = await fetch("/api/dm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fromUsername: this.user.username, toUsername })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to start DM");
    await this.putOne("conversations", data.conversation);
    this.emit("refresh");
    return data.conversation;
  }

  async inviteToGroup(groupId, toUsername) {
    const res = await fetch(`/api/groups/${encodeURIComponent(groupId)}/invite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fromUsername: this.user.username, toUsername })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to send invite");
    return data.invite;
  }

  async respondToInvite(inviteId, action) {
    const res = await fetch(`/api/invites/${encodeURIComponent(inviteId)}/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: this.user.username, action })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to respond to invite");

    const tx = this.db.transaction("invites", "readwrite");
    tx.objectStore("invites").delete(inviteId);
    await txDone(tx);

    if (data.group) await this.putOne("conversations", data.group);
    await this.syncFromServer(this.mode === "low-signal");
    this.emit("refresh");
    return data;
  }

  async createFeedPost({ text, media = null }) {
    if (this.mode !== "offline") {
      try {
        const res = await fetch("/api/feeds", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: this.user.username, text, media })
        });
        const data = await res.json();
        if (res.ok && data.post) {
          await this.putOne("feeds", data.post);
          this.emit("feeds");
          return data.post;
        }
      } catch {}
    }
    const localPost = {
      id: `feed-local-${Date.now()}`,
      authorUsername: this.user.username,
      authorName: this.user.profileVisibility === "private" ? `@${this.user.username}` : this.user.name,
      authorAvatar: this.user.avatar,
      authorPhotoUrl: this.user.profileVisibility === "private" ? "" : (this.user.photoUrl || ""),
      authorHasXytroxLearn: Boolean(this.user.hasXytroxLearn),
      text,
      media,
      likes: [],
      comments: [],
      createdAt: Date.now()
    };
    await this.putOne("feeds", localPost);
    if (this.mesh) this.mesh.postMessage({ type: "mesh-feed", originTab: this.tabId, post: localPost });
    this.emit("feeds");
    return localPost;
  }

  async likeFeedPost(feedId) {
    if (this.mode !== "offline") {
      const res = await fetch(`/api/feeds/${encodeURIComponent(feedId)}/like`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: this.user.username })
      });
      const data = await res.json();
      if (res.ok && data.post) {
        await this.putOne("feeds", data.post);
        this.emit("feeds");
      }
    }
  }

  async commentFeedPost(feedId, text) {
    if (this.mode !== "offline") {
      const res = await fetch(`/api/feeds/${encodeURIComponent(feedId)}/comment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: this.user.username, text })
      });
      const data = await res.json();
      if (res.ok && data.post) {
        await this.putOne("feeds", data.post);
        this.emit("feeds");
      }
    }
  }
}
