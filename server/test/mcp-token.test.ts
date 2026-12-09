import { test } from "vitest";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app } from "../src/index.ts";
import { TursoAdapter } from "../src/storage/db/turso.ts";
import { removeTempDir, flushPendingTempDirs } from "./test-utils.ts";
import { afterAll } from "vitest";

afterAll(async () => {
  TursoAdapter.closeAllForTests();
  await flushPendingTempDirs();
});

const TOKEN = "test-mcp-token-for-admin-api";

async function createHarness() {
  const directory = await mkdtemp(join(tmpdir(), "monolith-mcptoken-"));
  const databaseUrl = `file:${join(directory, "test.db")}`;
  const adapter = new TursoAdapter(databaseUrl);
  await adapter.ensureCoreTables();
  const env = {
    DB_PROVIDER: "turso",
    TURSO_URL: databaseUrl,
    JWT_SECRET: "test-mcp-token-secret",
    MCP_API_TOKEN: TOKEN,
    SITE_ORIGIN: "https://test.monolith.local",
    BUCKET: {},
  };
  const executionCtx = { waitUntil: () => {}, passThroughOnException: () => {} };
  const request = (path: string, init?: RequestInit) =>
    app.request(path, init, env as never, executionCtx as never);
  return { directory, adapter, request };
}

test("MCP_API_TOKEN grants admin access without JWT", async () => {
  const h = await createHarness();
  try {
    const noAuth = await h.request("/api/admin/posts");
    assert.equal(noAuth.status, 401);

    const wrong = await h.request("/api/admin/posts", {
      headers: { Authorization: "Bearer wrong-token" },
    });
    assert.equal(wrong.status, 401);

    const ok = await h.request("/api/admin/posts", {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(ok.status, 200);
    assert.ok(Array.isArray(await ok.json()));
  } finally {
    h.adapter.close();
    await removeTempDir(h.directory);
  }
});

test("JWT login still works when MCP_API_TOKEN is set", async () => {
  const h = await createHarness();
  try {
    const me = await h.request("/api/auth/me", {
      headers: { Authorization: "Bearer definitely-not-a-jwt" },
    });
    assert.equal(me.status, 200);
    assert.equal((await me.json() as { authenticated: boolean }).authenticated, false);
  } finally {
    h.adapter.close();
    await removeTempDir(h.directory);
  }
});
