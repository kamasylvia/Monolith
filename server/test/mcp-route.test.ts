import { afterAll, test, vi } from "vitest";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app } from "../src/index.ts";
import { TursoAdapter } from "../src/storage/db/turso.ts";
import { removeTempDir, flushPendingTempDirs } from "./test-utils.ts";

afterAll(async () => {
  TursoAdapter.closeAllForTests();
  await flushPendingTempDirs();
});

const TOKEN = "test-mcp-route-token";

type Harness = {
  directory: string;
  adapter: TursoAdapter;
  request: (path: string, init?: RequestInit) => Promise<Response>;
};

async function createHarness(): Promise<Harness> {
  const directory = await mkdtemp(join(tmpdir(), "monolith-mcproute-"));
  const databaseUrl = `file:${join(directory, "test.db")}`;
  const adapter = new TursoAdapter(databaseUrl);
  await adapter.ensureCoreTables();
  await adapter.createPost({
    slug: "mcp-hello",
    title: "MCP Hello",
    content: "# hi",
    published: true,
    listed: true,
  });
  const env = {
    DB_PROVIDER: "turso",
    TURSO_URL: databaseUrl,
    JWT_SECRET: "test-mcp-route-secret",
    MCP_API_TOKEN: TOKEN,
    SITE_ORIGIN: "https://test.monolith.local",
    BUCKET: {},
  };
  const executionCtx = { waitUntil: () => {}, passThroughOnException: () => {} };
  const request = (path: string, init?: RequestInit) =>
    app.request(path, init, env as never, executionCtx as never);

  // 工具的下游子请求打回本应用：app.request 自举，不出网
  const realFetch = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    (input: unknown, init?: RequestInit) => {
      const url = String(typeof input === "string" ? input : (input as Request).url);
      const mcpOrigin = "http://localhost";
      if (url.startsWith(`${mcpOrigin}/api/`)) {
        return app.request(
          url.slice(mcpOrigin.length),
          { ...init, headers: { ...(init?.headers as Record<string, string>), host: "localhost" } },
          env as never,
          executionCtx as never
        );
      }
      return realFetch(input as never, init);
    }
  );
  return { directory, adapter, request };
}

function mcpCall(id: number, method: string, params: unknown) {
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  };
}

async function rpc(h: Harness, id: number, method: string, params: unknown) {
  const res = await h.request("/mcp", mcpCall(id, method, params));
  assert.equal(res.status, 200);
  const text = await res.text();
  const payload = JSON.parse(text.includes("data:") ? text.split("\n").find((l) => l.startsWith("data:"))!.slice(5) : text);
  assert.equal(payload.jsonrpc, "2.0");
  assert.equal(payload.id, id);
  assert.ok(!payload.error, JSON.stringify(payload.error));
  return payload.result;
}

test("POST /mcp requires MCP_API_TOKEN", async () => {
  const h = await createHarness();
  try {
    assert.equal((await h.request("/mcp", { method: "POST" })).status, 401);
    assert.equal(
      (
        await h.request("/mcp", {
          method: "POST",
          headers: { Authorization: "Bearer no-such-token" },
        })
      ).status,
      401
    );
  } finally {
    vi.unstubAllGlobals();
    h.adapter.close();
    await removeTempDir(h.directory);
  }
});

test("MCP handshake lists 30 tools and reads posts end to end", async () => {
  const h = await createHarness();
  try {
    const init = await rpc(h, 1, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test", version: "0" },
    });
    assert.equal(init.serverInfo.name, "monolith-blog");

    const tools = await rpc(h, 2, "tools/list", {});
    assert.equal(tools.tools.length, 30);

    const posts = await rpc(h, 3, "tools/call", {
      name: "list_posts",
      arguments: { limit: 5 },
    });
    const text = posts.content[0].text as string;
    assert.ok(text.includes("mcp-hello"), text.slice(0, 200));
  } finally {
    vi.unstubAllGlobals();
    h.adapter.close();
    await removeTempDir(h.directory);
  }
});
