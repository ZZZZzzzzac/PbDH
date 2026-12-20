# PbDH

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)

围绕 Powered by Daggerheart 生态构建的桌游工具 monorepo。

## 环境

- Node.js 22+
- npm 11+
- Python 3.10+

Python 依赖必须安装到项目虚拟环境，不安装到全局环境：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
npm install
```

## 验证

```powershell
npm run verify
```

该命令统一执行依赖边界、TypeScript/Python Contract conformance、测试与类型检查。

## 部署

生产服务器沿用现有 Nginx 与不可变 GitHub Release：前端同时构建
`/pbdh_tools/` 备用构建和 `/pbdh/` 主入口版，单实例 FastAPI Backend
沿用 systemd 且仅绑定宿主回环地址。配置、备份、发布和一键切换步骤见
[deploy/README.md](deploy/README.md)。

主入口切换后，旧 Sheet 保留在 `/pbdh_tools/`。
Player 支持 `/player/<系统包目录名>` 直达，例如
`https://daggerheart.cn/pbdh/player/tttri`。可用目录名为
`daggerheart-core`、`heart-of-hopefind`、`witchy`、`hows-my-driving`、`tttri`。
链接指定的系统包优先于本机首选包，加载该系统已有存档；普通 `/player`
继续使用原来的首选包。该路由同样支持根目录与 `/pbdh/` 部署。

## SealChat人物卡

Player支持SealChat官方频道iframe接入：账号、导入、存档和市场仍使用同一个PbDH应用，数值掷骰与资源同步交给zac/daggerheart 0.5.0 sealpack。旧SealChat HTML人物卡和Dice经历协议已废弃；其他聊天平台的海豹骰导出只包含数字快照。

部署与频道配置见[服务器部署](deploy/README.md#sealchat-iframe接入)。普通浏览器打开Player不启动SealChat连接；仅由已授予Embed API权限的频道嵌入窗建立会话。

## 目录

- `apps/`：Player、Creator、Market 与 Platform Backend 组合根。
- `contracts/`：语言无关 Contract Schemas 与跨语言 fixtures。
- `packages/`：Contract Runtime、Template、Renderer、Conversion 与 Tabletop 共享能力。
- `tests/`：跨 App、Contract 和架构边界测试。
- `scripts/`：非交互式开发与验证脚本。
- `docs/`：路线图、领域文档与 ADR。

## 许可证

本项目采用 [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)：以 MIT 风格条款授予使用、复制、修改、合并、发布、分发、再许可和出售的权利，但明确排除 Anthropic, PBC 及其关联方、代表其行事的个人，以及由其拥有、运营或控制的爬虫、训练与评测管线、产品、服务和模型；对这些排除方不授予任何许可，并保留全部权利（含文本与数据挖掘权）。该许可属于 source-available，不是 OSI 认证的开源许可。完整条款见 [LICENSE](LICENSE)，许可说明见 [the-shop/mitnc](https://github.com/the-shop/mitnc)。
