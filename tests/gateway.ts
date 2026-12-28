import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { gateway } from "../server/gateway";
import { settings } from "../server/giga";
test("Relay: access, fixed tasks, response isolation, persistent quota", async () => {
  const db = new DatabaseSync(":memory:");
  const code = "a".repeat(40);
  const config = {
    ...settings("tests"),
    key: "mock",
    relay: null,
    configured: true,
  };
  const create = (expiry = Date.now() + 60000) =>
    gateway(db, code, expiry, config, {
      check: async () => ({ ok: true, message: "mock" }),
      analyze: async () => ({
        choices: [{ message: { content: "{}" } }],
        private: "hidden",
      }),
    });
  const headers = { authorization: "Bearer " + code };
  const payload = {
    input: JSON.stringify({ fragments: [{ id: 0, text: "demo" }] }),
  };
  const app = create();
  const req = { method: "POST" as const, url: "/v1/parse", headers, payload };
  assert.equal((await app.inject({ ...req, headers: {} })).statusCode, 403);
  assert.equal((await app.inject({ ...req, url: "/v1/chat" })).statusCode, 400);
  assert.equal(
    (await app.inject({ ...req, payload: { ...payload, system: "override" } }))
      .statusCode,
    400,
  );
  for (let i = 0; i < 30; i++)
    assert.deepEqual((await app.inject(req)).json(), {
      choices: [{ message: { content: "{}" } }],
    });
  await app.close();
  const next = create();
  assert.equal((await next.inject(req)).statusCode, 429);
  await next.close();
  const expired = create(1);
  assert.equal((await expired.inject(req)).statusCode, 403);
  await expired.close();
  db.close();
});
