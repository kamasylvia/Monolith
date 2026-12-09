# AGENTS.md — kamasylvia/Monolith fork 约定

本仓是 `one-ea/Monolith` 的 fork。默认分支 `dev`；`main` 永远是上游的纯镜像。

## 分支政策（强制）

- `main`：只接受上游同步（ff-only），**禁止直接提交任何 fork 内容**。
- `dev`：承载所有 fork 私有内容（`mcp-server/`、sync workflow、`package.json` 的 allowScripts 等）。
- 上游有更新时，`main` 快进、`dev` 按需 merge 上游（手动执行，冲突手动解）。

## 同步机制

`.github/workflows/sync-upstream.yml` 双通道，绝不 force-push：

1. 定时/手动：上游 `main` → fork `main` + azure `main`（含 tags）。
2. fork `dev` 一有 push：自动推 azure `dev`（含 tags）。

所需 secrets：`GH_SYNC_PAT`（含 workflow scope）、`AZURE_GIT_PAT`。

## 项目管理：issues-as-memory

- 总账 issue：`Development ledger`（已置顶），正文只放精选索引 + 教训链接。
- 一个主题一个 issue：Goal / Status / Acceptance / References 结构，全英文。
- commit 关联：`Fixes #N` / `Refs #N`。
- 本地 `.work/` 台账停用（已退役），历史教训见各 issue 评论。
