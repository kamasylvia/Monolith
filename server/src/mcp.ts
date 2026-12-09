/* ──────────────────────────────────────────────
   Monolith MCP — Cloudflare Workers 路由
   通过 Streamable HTTP（无状态） served 全部 30 个工具，
   与 stdio 版复用同一套 register*Tools 注册函数。
   認证：只认 MCP_API_TOKEN（/api/admin/* 同样认它）。
   ────────────────────────────────────────────── */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { Context } from "hono";
import { registerPostTools } from "../../mcp-server/src/tools/posts.js";
import { registerCommentTools } from "../../mcp-server/src/tools/comments.js";
import { registerMediaTools } from "../../mcp-server/src/tools/media.js";
import { registerAnalyticsTools } from "../../mcp-server/src/tools/analytics.js";
import { registerSettingsTools } from "../../mcp-server/src/tools/settings.js";
import { registerPageTools } from "../../mcp-server/src/tools/pages.js";
import { registerTaxonomyTools } from "../../mcp-server/src/tools/taxonomy.js";
import { registerBackupTools } from "../../mcp-server/src/tools/backup.js";
import { setClientOverrides } from "../../mcp-server/src/client.js";
import { secretEquals } from "./security/secret-compare.js";
import type { Bindings } from "./index.js";

function buildServer(): McpServer {
  const server = new McpServer(
    { name: "monolith-blog", version: "1.0.0" },
    { capabilities: { logging: {} } }
  );
  registerPostTools(server);
  registerCommentTools(server);
  registerMediaTools(server);
  registerAnalyticsTools(server);
  registerSettingsTools(server);
  registerPageTools(server);
  registerTaxonomyTools(server);
  registerBackupTools(server);
  return server;
}

export async function handleMcp(c: Context<{ Bindings: Bindings }>): Promise<Response> {
  const authHeader = c.req.header("Authorization");
  const token = c.env.MCP_API_TOKEN;
  if (!token || !authHeader?.startsWith("Bearer ") || !(await secretEquals(authHeader.slice(7), token))) {
    return c.json({ error: "未认证" }, 401);
  }

  // 工具的下游请求打回本 Worker 同源 /api/admin/*，认证直接透传本 token
  //（中间件同样认 MCP_API_TOKEN；并发请求的覆盖值恒等，无竞态）。
  setClientOverrides({ apiUrl: new URL(c.req.url).origin, bearer: token });

  const server = buildServer();
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(c.req.raw);
  } finally {
    await server.close().catch(() => {});
  }
}
