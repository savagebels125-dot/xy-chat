// Persistent Storage Adapter for XY Chat
// Uses Turso (LibSQL HTTP API) when TURSO_DATABASE_URL + TURSO_AUTH_TOKEN are set,
// and falls back to local disk (data/db.json + data/uploads/) when running locally.

import fs from "node:fs";
import path from "node:path";

export class DbStore {
  constructor({ dataDir, createInitialData }) {
    this.dataDir = dataDir;
    this.dbPath = path.join(dataDir, "db.json");
    this.uploadsDir = path.join(dataDir, "uploads");
    this.createInitialData = createInitialData;

    this.tursoUrl = (process.env.TURSO_DATABASE_URL || "").trim().replace(/^libsql:\/\//, "https://").replace(/\/+$/, "");
    this.tursoToken = (process.env.TURSO_AUTH_TOKEN || "").trim();
    this.useTurso = Boolean(this.tursoUrl && this.tursoToken);

    this.cache = null;
    this.saveQueue = Promise.resolve();
  }

  async tursoExec(sql, args = []) {
    const res = await fetch(`${this.tursoUrl}/v2/pipeline`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.tursoToken}`
      },
      body: JSON.stringify({
        requests: [
          {
            type: "execute",
            stmt: {
              sql,
              args: args.map((v) =>
                v === null || v === undefined
                  ? { type: "null" }
                  : typeof v === "number"
                  ? { type: "integer", value: String(Math.trunc(v)) }
                  : { type: "text", value: String(v) }
              )
            }
          },
          { type: "close" }
        ]
      })
    });
    if (!res.ok) {
      throw new Error(`Turso HTTP ${res.status}`);
    }
    const data = await res.json();
    const first = data?.results?.[0];
    if (first?.type === "error") {
      throw new Error(first.error?.message || "Turso SQL error");
    }
    return first?.response?.result || null;
  }

  async init() {
    if (this.useTurso) {
      await this.tursoExec("CREATE TABLE IF NOT EXISTS kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
      await this.tursoExec("CREATE TABLE IF NOT EXISTS kv_uploads (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data_b64 TEXT NOT NULL)");
      const result = await this.tursoExec("SELECT value FROM kv_store WHERE key = ?", ["main_db"]);
      const rowVal = result?.rows?.[0]?.[0]?.value;
      if (rowVal) {
        this.cache = JSON.parse(rowVal);
      } else {
        this.cache = this.createInitialData();
        this.cache.pendingLearnLinks = [];
        await this.persistTursoDb(this.cache);
      }
      console.log("XY Chat storage: Turso Cloud SQLite connected");
      return;
    }

    // Local disk fallback
    this.cache = this.loadLocalDb();
    console.log("XY Chat storage: Local disk (data/db.json)");
  }

  loadLocalDb() {
    try {
      if (fs.existsSync(this.dbPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.dbPath, "utf-8"));
        if (!Array.isArray(parsed.groupInvites)) parsed.groupInvites = [];
        if (!Array.isArray(parsed.feeds)) parsed.feeds = [];
        if (!Array.isArray(parsed.pendingLearnLinks)) parsed.pendingLearnLinks = [];
        return parsed;
      }
    } catch (err) {
      console.error("Failed to read db.json, resetting:", err.message);
    }
    const initial = this.createInitialData();
    initial.pendingLearnLinks = [];
    this.writeLocalDb(initial);
    return initial;
  }

  writeLocalDb(data) {
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf-8");
    fs.renameSync(tmpPath, this.dbPath);
  }

  async persistTursoDb(data) {
    await this.tursoExec(
      "INSERT INTO kv_store (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ["main_db", JSON.stringify(data)]
    );
  }

  loadDb() {
    if (!this.useTurso) {
      this.cache = this.loadLocalDb();
      return this.cache;
    }
    if (!this.cache) {
      this.cache = this.createInitialData();
      this.cache.pendingLearnLinks = [];
    }
    if (!Array.isArray(this.cache.groupInvites)) this.cache.groupInvites = [];
    if (!Array.isArray(this.cache.feeds)) this.cache.feeds = [];
    if (!Array.isArray(this.cache.pendingLearnLinks)) this.cache.pendingLearnLinks = [];
    return this.cache;
  }

  saveDb(data) {
    this.cache = data;
    if (!this.useTurso) {
      this.writeLocalDb(data);
      return;
    }
    const snapshot = JSON.stringify(data);
    this.saveQueue = this.saveQueue
      .then(() =>
        this.tursoExec(
          "INSERT INTO kv_store (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
          ["main_db", snapshot]
        )
      )
      .catch((err) => console.error("Turso save error:", err.message));
  }

  async saveUpload(fileId, mime, buffer) {
    if (this.useTurso) {
      await this.tursoExec(
        "INSERT INTO kv_uploads (id, mime, data_b64) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET mime = excluded.mime, data_b64 = excluded.data_b64",
        [fileId, mime, buffer.toString("base64")]
      );
      return;
    }
    fs.mkdirSync(this.uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(this.uploadsDir, fileId), buffer);
  }

  async getUpload(fileId) {
    if (this.useTurso) {
      const res = await this.tursoExec("SELECT mime, data_b64 FROM kv_uploads WHERE id = ?", [fileId]);
      const row = res?.rows?.[0];
      if (!row) return null;
      return {
        mime: row[0]?.value || "application/octet-stream",
        buffer: Buffer.from(row[1]?.value || "", "base64")
      };
    }
    const target = path.normalize(path.join(this.uploadsDir, fileId));
    if (!target.startsWith(this.uploadsDir) || !fs.existsSync(target)) return null;
    return {
      mime: null,
      buffer: fs.readFileSync(target)
    };
  }
}
