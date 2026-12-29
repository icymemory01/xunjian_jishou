# 寻建 · xunjian_jishou

寻建是一个面向建筑建材供需双方的智能撮合与信用展示平台：项目方发布需求、拆解材料清单、上传标书并查看报价；供应商入驻、维护已核验货源；平台通过人工核验与规则匹配连接双方，并归集企业资质、履约、商会荣誉、违规通报、举报 / 更新线索、黑名单与商会公开公告，形成可追溯的企业信用档案。

**平台只做信息撮合与信用展示，不设支付、资金池、履约担保或供应链金融。**

- 线上地址：<https://xunjian-jishou.wwyl-room.cn>
- 本项目是独立的新架构与独立数据库，部署在 `/opt/xunjian-jishou/`；原 `xunjian.wwyl-room.cn` 站点（`/opt/xunjian/`）未改动。
- 线上示例企业、项目、货源、信用记录与公告均为**虚构演示数据**，不代表真实企业信用。

## 架构

```
Browser（原生 ES Modules SPA，Hash 路由，移动端适配）
   │  fetch /api/*（同源、HttpOnly 会话 Cookie）
   ▼
Nginx（TLS 终止、反代 127.0.0.1:8788、SPA 静态文件）
   ▼
Node 24（零第三方依赖）
   ├─ server/server.js              HTTP 入口、安全响应头、路由分发
   ├─ server/src/schema.sql         SQLite 数据结构（20 张表）
   ├─ server/src/db.js              node:sqlite 封装（WAL、外键、事务）
   ├─ server/src/security.js        scrypt 密码、OTP、令牌、滑动窗口限流
   ├─ server/src/session.js         HttpOnly / SameSite=Lax / Secure 会话
   ├─ server/src/context.js         角色判定、企业成员、项目归属与权限
   ├─ server/src/routes/*.js        按实体拆分的 REST API
   └─ server/src/services/*.js      匹配评分、价格参考、信用测算、AI、标书解析、公告抓取
site/
   ├─ index.html                    单页外壳
   ├─ css/style.css                 设计系统与响应式
   └─ js/                           api / store / ui / main + views/*（页面模块）
```

与旧版“整站状态同步”不同，本架构按实体提供 API（项目、货源、报价、锁定、企业、成员、线索、公告等），写操作在服务端校验角色与数据归属。

## 身份与权限

- **访客**：可看首页介绍、聚合数量与平台规则；项目大厅、货源大厅、智能匹配、信用中心、公告等数据页面需要登录。AI 助手可回答通用问题。
- **个人**：手机号 + 邮箱 + 密码注册（演示环境短信验证码直接显示在页面）；可发布个人项目、提交信用线索、创建企业（成为第一负责人，待平台审核）、按名称 + 统一社会信用代码申请加入企业、接受或拒绝企业邀请、退出企业、申请成为平台管理员。管理员申请在注册时可选，也可在个人中心补申请。
- **企业负责人**：企业通过平台审核后生效；所有已生效负责人共享企业项目、供应商、货源、报价、锁定与信用线索。任一负责人可邀请成员、审批加入 / 退出；第一负责人退出前必须先转交第一负责人；第一负责人可在企业中心转交。
- **平台管理员**：叠加在个人账号上的审核权限，由总管理审批。保留个人项目、信用线索等个人能力，但**不能创建或加入企业、不能接受企业邀请**。在工作台处理企业、项目、供应商、货源、线索核验及公告归档。
- **总管理**：由 `server/.env` 的 `XUNJIAN_SUPER_ADMIN_IDENTIFIERS` 手机号 / 邮箱识别，注册或登录时自动获得总管理标记。可审批 / 撤销管理员，并处理所有平台核验工作；不给管理员代码入口。
- 企业状态：`pending_review`（待平台审核）、`active`（已通过）、`rejected`（已驳回）。非 active 企业及未生效负责人不能发布项目、维护供应商 / 货源、邀请或审批成员；创建人可取消待审核或被驳回的企业注册，恢复个人身份。

## 业务规则

- **项目与材料**：发布后待平台人工核验；核验通过才进入项目大厅和匹配。材料逐项记录数量、已锁定与剩余缺口；修改已上线项目会重新进入待核验；已有报价或锁定记录的材料不能删除；材料数量不能低于已锁定量。
- **供应商与货源**：企业负责人登记供应商，人工核验后才能新增货源；货源人工核验后上线。同一供应商、同一材料、同一规格只允许一个待核验或已上线货源。编辑供应商或货源会重新进入核验。急售货必须填写原因、批次、仓库、生产日期、使用限制与检测说明。货源可选下线和重新提交。
- **匹配评分**：供应规模 25%、地区运距 15%、报价竞争力 25%、质量等级 15%、资质达标 20%。高安全项目（桥梁 / 隧道 / 主体结构）在匹配与报价中自动屏蔽急售与经济型货源。匹配分只作对接参考。
- **报价**：企业负责人只能使用本企业已核验、已上线的同品类货源报价；高安全项目不能用急售 / 经济型货源；同一供应商对同一项目材料只保留一条报价，重复提交为更新；不能对本企业（或本企业成员）发布的项目报价。
- **锁定供货意向**：项目发布方在已上线项目中查看报价，可按剩余可锁定数量记录意向，也可释放；锁定只是意向记录，不是订单、合同、付款或履约担保。
- **价格提示**：同品类正常有效货源 ≥3 条时以中位价为参考；不足 3 条时使用供应商申报成本兜底；低于参考的 75% 或低于申报成本时只提示，不自动下架，由管理员人工复核；急售 / 经济型不按普通低价异常处理。
- **信用**：管理员录入资质、履约、荣誉、违规通报、风险名单；用户可提交举报或更新线索，管理员采纳后归档并可同时生成信用记录；已采纳线索在信用档案中单独展示。信用分 = 核验基准分 + 荣誉加分（每条 +2，上限 +10）− 违规扣分（每条 −6，上限 −30）− 风险名单扣分（−25）。信用分、匹配分、商会信息均不构成平台担保，也不替代司法信用或第三方检测结论。
- **公告归档**：管理员手动保存或粘贴公开链接抓取；服务端拒绝本机 / 内网目标（SSRF 防护，仅 http/https、仅 80/443，重定向逐跳校验）。抓取结果需人工核对后归档，保留来源链接与归档时间。

## 本地运行

要求 Node.js ≥ 22.5（使用内置 `node:sqlite`，无需 `npm install`）。

```powershell
# 方式一：不写入演示数据
Copy-Item server/.env.example server/.env   # 按需修改
node server/server.js                        # http://127.0.0.1:8788

# 方式二：写入本地演示数据
# 在 server/.env 设置 XUNJIAN_SEED_DEMO=1（本地开发不设置 XUNJIAN_SEED_SAFE）
node server/server.js
```

重置数据（会删除数据库与上传文件，谨慎）：

```powershell
node server/scripts/reset-db.js --yes --seed
```

本地开发演示账号（`XUNJIAN_SEED_SAFE` 未设为 1 时；密码均为 `XunjianDemo2026`）：

| 身份 | 手机号 |
| --- | --- |
| 总管理 | 13800000001 |
| 平台管理员 | 13800000002 |
| 企业负责人（杭州筑诚建材） | 13800000003 |
| 企业负责人（宁波宏远建材） | 13800000004 |
| 企业负责人（苏州恒基钢构） | 13800000005 |
| 企业负责人（绍兴安泰水泥，待审核） | 13800000006 |
| 个人（林溪，有企业邀请） | 13800000007 |
| 个人（何川，管理员申请待审批） | 13800000008 |
| 个人（苏然，有加入申请） | 13800000009 |
| 企业负责人（浙江远建置业） | 13800000010 |
| 企业负责人（湖州迅达贸易，含风险名单） | 13800000011 |

> 线上部署开启 `XUNJIAN_SEED_SAFE=1` 时，上述手机号 / 邮箱 / 密码全部随机生成且不公布；这些本地账号在线上不存在。线上请使用已有的总管理标识注册个人账号，或使用管理员审批后的账号；示例账号仅作为示例内容的归属人，不提供公开登录入口。

## 环境变量（server/.env）

| 变量 | 说明 |
| --- | --- |
| `HOST` / `PORT` | 监听地址与端口，默认 `127.0.0.1` / `8788` |
| `XUNJIAN_PUBLIC_ORIGIN` | 站点公开地址（只用于说明） |
| `XUNJIAN_COOKIE_SECURE` | `1` 时会话 Cookie 仅走 HTTPS |
| `XUNJIAN_SUPER_ADMIN_IDENTIFIERS` | 总管理手机号 / 邮箱，逗号分隔；匹配的个人账号注册 / 登录时自动成为总管理 |
| `XUNJIAN_SEED_DEMO` | 空库首次启动是否写入演示数据 |
| `XUNJIAN_SEED_SAFE` | `1` 时随机化演示账号登录标识与密码（公开部署建议开启） |
| `XUNJIAN_OTP_MODE` | 当前仅实现 `demo`（验证码直接返回页面）。正式运营前必须替换为真实短信通道 |
| `XUNJIAN_AI_BASE_URL` / `XUNJIAN_AI_API_KEY` / `XUNJIAN_AI_MODEL` | OpenAI 兼容大模型配置；未配置时 AI 助手、标书识别、货源润色使用本地规则兜底 |
| `XUNJIAN_DATA_DIR` / `XUNJIAN_UPLOADS_DIR` | 可选，独立数据 / 上传目录 |

## API 概览

- 认证：`POST /api/auth/request-code`、`/register`、`/login-password`、`/login-code`、`/logout`、`/password/reset`；`GET /api/auth/me`
- 个人中心：`GET /api/account/overview`；`POST /api/account/admin-apply`、`/enterprise/create`、`/enterprise/join`、`/enterprise/cancel`、`/enterprise/exit`、`/invitations/:id/accept|reject`、`/join-requests/:id/cancel`、`/exit-requests/:id/cancel`
- 企业：`GET /api/enterprise/overview`；`POST /api/enterprise/invitations`、`/invitations/:id/cancel`、`/join-requests/:id/approve|reject`、`/exit-requests/:id/approve|reject`、`/transfer-primary`；`POST|PUT /api/suppliers`、`/api/suppliers/:id`
- 项目：`GET /api/projects`、`GET /api/projects/:id`、`POST /api/projects`、`PUT /api/projects/:id`、`POST /api/projects/:id/close`、`/quotes`、`/locks`、`POST /api/locks/:id/release`、`GET /api/matching?projectId=`
- 货源：`GET /api/offers`、`GET /api/offers/:id`、`POST /api/offers`、`PUT /api/offers/:id`、`POST /api/offers/:id/offline|resubmit`
- 信用与公告：`GET /api/enterprises`、`GET /api/enterprises/:id`、`POST /api/clues`、`GET /api/announcements`、`GET /api/announcements/:id`
- 平台工作台（管理员）：`GET /api/admin/overview`；`POST /api/admin/projects/:id/approve|reject`、`/enterprises/:id/approve|reject`、`/suppliers/:id/approve|reject`、`/offers/:id/approve|reject`、`/clues/:id/accept|reject`、`/credit-records`、`/announcements/fetch`、`/announcements`；总管理：`GET /api/admin/admins`、`POST /api/admin/admin-applications/:id/approve|reject`、`/admin/admins/:id/revoke`
- AI 与文件：`POST /api/ai/chat`、`/ai/polish`、`/ai/parse-bid`、`POST /api/uploads?kind=bid|image`、`GET /uploads/:id`（需登录，按文件归属与关联关系校验）
- 基础：`GET /api/bootstrap`、`GET /api/health`

## 线上部署

- 服务器：`47.106.126.128`（Ubuntu 22.04，Node 24.21.0）
- 代码目录：`/opt/xunjian-jishou/`
- 数据：`/opt/xunjian-jishou/server/data/xunjian.db*`；上传：`/opt/xunjian-jishou/server/uploads/`
- systemd：`xunjian-jishou.service`，以 `xunjian` 用户运行，监听 `127.0.0.1:8788`
- Nginx：`/etc/nginx/conf.d/xunjian-jishou-wwyl-room.conf`（HTTP 301 → HTTPS）
- TLS：Certbot / Let's Encrypt，证书名 `xunjian-jishou.wwyl-room.cn`，自动续期
- 标书解析工具：服务器已安装 `pdftotext`（poppler-utils）与 `unzip`；.docx 通过 unzip 提取 `word/document.xml`，PDF 通过 pdftotext 提取文本
- 线上环境变量见 `/opt/xunjian-jishou/server/.env`（含 AI 配置，权限 600；不提交仓库）
- 仓库内 `deploy/xunjian-jishou.service`、`deploy/nginx-xunjian-jishou.conf` 为可复用的 systemd / Nginx 初始配置模板（证书由 Certbot 补充）

常用维护：

```bash
systemctl status xunjian-jishou
journalctl -u xunjian-jishou -f
systemctl restart xunjian-jishou
nginx -t && systemctl reload nginx
```

更新代码：将 `site/` 与 `server/`（不要覆盖 `server/.env`、`server/data`、`server/uploads`）上传到 `/opt/xunjian-jishou/`，然后 `chown -R xunjian:xunjian /opt/xunjian-jishou` 并重启服务。

## 测试

```powershell
node server/tests/smoke.mjs   # 启动临时服务与临时数据库的端到端 API 冒烟测试
```

覆盖：访客隔离、总管理注册、验证码、企业待审核读写关闭、管理员审核、供应商 / 货源生命周期与防重复、项目核验、高安全项目屏蔽、报价 / 锁定 / 释放、材料锁定数量保护、邀请 / 加入 / 退出 / 第一负责人转交、管理员申请 / 批准 / 撤销 / 重新申请、信用记录与线索采纳、公告与 SSRF 拒绝、上传与标书识别兜底、密码重置后会话失效等。

## 重要边界与限制

- **验证码为 demo 模式**：验证码会在页面直接显示，只适合演示；知道手机号的人可能借此登录。正式对外前必须接入真实短信通道并清除演示账号（或确认 `XUNJIAN_SEED_SAFE=1` 已生效且示例账号标识未公开）。
- **AI 仅辅助**：标书抽取、货源润色、AI 助手可能出错，审核与判断必须人工完成；未配置密钥或调用失败时回退本地规则。AI 助手不写入数据库。
- **不做交易**：报价、锁定供货意向、匹配分、信用分、商会公告均不构成成交、付款、合同、质量保证或平台担保；交易与履约由双方线下自主完成。未实现支付、资金池、履约担保、供应链金融、公开竞价 / 拍卖。
- **信用信息**：只归档公开与已核验信息；商会公告以原始来源为准；平台不做法律结论；暂无完整的企业申诉 / 信息更正 SLA、第三方检测接入、自动 AI 识图、现场抽检。
- **上传**：限制扩展名、大小与图片 / PDF / DOCX 文件头，但未接入病毒扫描；附件访问需登录，并按归属 / 关联关系校验。
- **运维**：目前使用单进程 Node + SQLite WAL，无自动备份 / 高可用 / 分布式会话 / 操作审计 / 二次验证；生产前应补齐数据库备份、监控、限流细化、真实短信、管理员二次验证与审计日志。
- **种子数据**：所有示例企业、人员、项目、货源、信用记录与公告均为虚构；`XUNJIAN_SEED_SAFE=1` 时其登录标识随机化，任何人不应将示例内容当作真实信用或商业信息。
