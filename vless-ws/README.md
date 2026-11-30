# VLESS + WebSocket 节点

Node.js 手写 VLESS + WebSocket 服务端，无 Xray、无模板，只依赖 `ws` 库。

## 部署（Render 免费档，新加坡区）

- Runtime：Docker（`Dockerfile`，node:22-alpine）
- 服务端口：Render 注入的 `$PORT`
- 环境变量：`UUID`（节点 UUID）、`WS_PATH`（默认 `/vless`）
- 健康检查：`/health`
- 入口：`https://<服务名>.onrender.com:443`，TLS 由 Render 终结，内网明文 WebSocket

## 本地文件

- `server.js`：服务端（TCP/UDP，VLESS 协议解析）
- `Dockerfile` / `package.json` / `package-lock.json`：镜像构建
- `render.yaml`：Render Blueprint 配置
- `test-client.js` / `ip-check.js`：香港 VPS 外网实拨测试脚本（不随仓库部署）

## Loon 配置（部署后替换地址和 UUID）

```
VLESS-SIN = vless,<服务名>.onrender.com,443,"<UUID>",tls=true,ws=true,ws-path=/vless
```
