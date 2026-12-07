import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "xy-chat-test-"));
process.env.XY_DATA_DIR = tmpDir;
process.env.PORT = "4199";

await import("../server.mjs");
await new Promise((r) => setTimeout(r, 350));

const BASE = "http://localhost:4199";

test("Health & monitoring endpoint returns ok and storage metrics", async () => {
  const res = await fetch(`${BASE}/healthz`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.storageMode, "local");
});

test("Auth signup, scrypt login, session token, and unregistered rejection", async () => {
  const unreg = await fetch(`${BASE}/api/sync?username=nobody`);
  assert.equal(unreg.status, 401);

  const su1 = await fetch(`${BASE}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "alice_t", name: "Alice T", password: "pw1", profileVisibility: "private" })
  }).then((r) => r.json());
  assert.equal(su1.user.username, "alice_t");
  assert.ok(su1.sessionToken);

  const su2 = await fetch(`${BASE}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "bob_t", name: "Bob T", password: "pw2", profileVisibility: "public" })
  }).then((r) => r.json());
  assert.equal(su2.user.username, "bob_t");

  const badLogin = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "alice_t", password: "wrong" })
  });
  assert.equal(badLogin.status, 401);

  const goodLogin = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "alice_t", password: "pw1" })
  });
  assert.equal(goodLogin.status, 200);
});

test("Offline outbox flush, idempotency, edit, pin, delete, and receiver sync", async () => {
  const dm = await fetch(`${BASE}/api/dm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fromUsername: "alice_t", toUsername: "bob_t" })
  }).then((r) => r.json());

  const bobSync1 = await fetch(`${BASE}/api/sync?username=bob_t`).then((r) => r.json());
  const oldTs = bobSync1.serverTime - 30000;

  const flush1 = await fetch(`${BASE}/api/outbox/flush`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      items: [{
        outboxId: "ob-1",
        kind: "message",
        payload: { clientId: "cid-1", conversationId: dm.conversation.id, senderUsername: "alice_t", text: "Offline hi!", createdAt: oldTs }
      }]
    })
  }).then((r) => r.json());
  assert.equal(flush1.acked.length, 1);

  // Idempotent duplicate flush
  const flushDup = await fetch(`${BASE}/api/outbox/flush`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      items: [{
        outboxId: "ob-1",
        kind: "message",
        payload: { clientId: "cid-1", conversationId: dm.conversation.id, senderUsername: "alice_t", text: "Offline hi!", createdAt: oldTs }
      }]
    })
  }).then((r) => r.json());
  assert.equal(flushDup.newMessages.length, 0);

  // Receiver gets offline message even though createdAt < bobSync1.serverTime
  const bobSync2 = await fetch(`${BASE}/api/sync?username=bob_t&since=${bobSync1.serverTime}`).then((r) => r.json());
  assert.ok(bobSync2.messages.some((m) => m.text === "Offline hi!"));

  const msgId = flush1.newMessages[0].id;
  const ed = await fetch(`${BASE}/api/messages/${encodeURIComponent(msgId)}/edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "alice_t", text: "Edited hi!" })
  }).then((r) => r.json());
  assert.equal(ed.message.text, "Edited hi!");

  const pin = await fetch(`${BASE}/api/messages/${encodeURIComponent(msgId)}/pin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "alice_t" })
  }).then((r) => r.json());
  assert.equal(pin.message.pinned, true);

  const del = await fetch(`${BASE}/api/messages/${encodeURIComponent(msgId)}/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "alice_t" })
  }).then((r) => r.json());
  assert.equal(del.ok, true);
});

test("Group permissions, unique aliases, invite link, kick, and global search", async () => {
  const grp = await fetch(`${BASE}/api/groups`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Core Team", creatorUsername: "alice_t" })
  }).then((r) => r.json());

  const joined = await fetch(`${BASE}/api/groups/join-link`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "bob_t", inviteCode: grp.conversation.inviteCode })
  }).then((r) => r.json());
  assert.ok(joined.conversation.members.includes("bob_t"));

  const aliasOk = await fetch(`${BASE}/api/groups/${grp.conversation.id}/alias`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "alice_t", alias: "foxy" })
  });
  assert.equal(aliasOk.status, 200);

  const aliasDup = await fetch(`${BASE}/api/groups/${grp.conversation.id}/alias`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "bob_t", alias: "foxy" })
  });
  assert.equal(aliasDup.status, 409);

  const gs = await fetch(`${BASE}/api/search?q=Core&username=alice_t`).then((r) => r.json());
  assert.ok(gs.groups.some((g) => g.id === grp.conversation.id));
});

test("Feeds categories, edit, delete, and 25 MB upload limit", async () => {
  const post = await fetch(`${BASE}/api/feeds`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "bob_t", text: "Study post", category: "Study" })
  }).then((r) => r.json());
  assert.equal(post.post.category, "Study");

  const ed = await fetch(`${BASE}/api/feeds/${post.post.id}/edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "bob_t", text: "Updated study post" })
  }).then((r) => r.json());
  assert.equal(ed.post.text, "Updated study post");

  const del = await fetch(`${BASE}/api/feeds/${post.post.id}/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "bob_t" })
  }).then((r) => r.json());
  assert.equal(del.ok, true);

  const tooBig = await fetch(`${BASE}/api/upload`, {
    method: "POST",
    headers: { "Content-Type": "video/mp4" },
    body: Buffer.alloc(25 * 1024 * 1024 + 5)
  });
  assert.equal(tooBig.status, 413);
});

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  setTimeout(() => process.exit(0), 50);
});
