# 寻建 · 钢材急售专区

> 只做急售信息撮合与风险分级展示，不做质检、不碰资金、不做交易担保。

面向钢材尾货、余料、旧库存的轻量急售信息撮合平台。**本站只做急售，不再发布或展示常规新货货源；常规新货与质保资料齐全的货源在 `xunjian.wwyl-room.cn`。**

当前版本按《急售区_网站设计文档》及最新分工口径实现：包含首页、急售区、卖家中心、帮助与规则、平台运营台与登录注册（另含与主站 SSO 登录联动），不再包含货源大厅/常规货源，也不再包含旧版寻建的项目需求、投标解析、AI 助手、AI 润色、报价锁定、企业团队、商会信用、超级管理员等扩展功能。

- 线上地址：<https://xunjian-jishou.wwyl-room.cn>
- 配色：参考旧站 `xunjian.wwyl-room.cn` 的 ocean 色系（蓝灰底 + 白色卡片 + 橙色强调）
- 技术栈：Node.js 24（零第三方运行时依赖）、`node:sqlite`、原生 HTTP 路由、原生 ES Modules SPA、哈希路由
- 数据/上传：SQLite 单文件 + 本地图片目录；图片上传仅用于卖家自行展示
- **共享数据库**：线上与 `xunjian.wwyl-room.cn` 共用 `/opt/xunjian/server/data/xunjian.db` 与 `users` 账号；新站业务表全部使用 `jsq_` 前缀，旧站业务表保持不变。详见下文“共享数据库模式”。

## 功能范围（只做急售）

### 板块
1. **首页**：急售定位声明；品类 + 规格 + 地域快捷搜索（只搜急售区）；行情参考区间提示；急售精选；规则入口；常规货源外链到 `xunjian.wwyl-room.cn`。
2. **急售区**：本站唯一的货源列表与详情。顶部固定风险提示；按品类、规格、价格偏离度、存放状态、资料情况、地域、卖家信用、用途标签筛选；严格档项目隐藏急售货源，主动查看需二次确认。`/offers` 旧链接会跳转到 xunjian 常规平台。
3. **卖家中心**：急售货源管理（在售/已下架/被拦截/申诉中）、额度与展示周期、买家留言与意向回复、信用面板、VIP 信息服务申请与数据统计；可设置本人项目类型（宽松档 / 严格档）。
4. **帮助与规则**：平台是什么/不是什么（含本站只做急售、常规在 xunjian 的说明）；急售区风险提示与用途分级；发布规范与禁止行为；异常低价、自动拦截与申诉；信用自检规则；争议处理；现场看货与锈蚀外观常识；免责说明。

### 角色
- **访客**：可浏览、搜索、筛选、查看详情与行情，无需登录。
- **普通用户（买家 / 卖家同一账号）**：登录后可发布急售货源、收藏、查看联系方式、留言/意向、举报、一键标记信息存疑；卖家可管理急售货源、申诉、回复留言、申请 VIP。
- **平台运营**：运营台审核拦截/申诉、举报/存疑、货源巡查强制下架、卖家违规记录、行情参考区间、VIP 申请。运营账号不能发布货源，不参与交易。

### 与主站账号联动（同一平台，两个界面）
- 急售区与主站 `xunjian.wwyl-room.cn` 是同一平台的两个互联界面：共用 `users` 账号表，密码哈希格式一致；同一手机号 / 邮箱在主站和急售区是同一个账号、同一密码，登录界面也用同一套登录 / 注册逻辑与账号体系。
- 急售货源卡片和详情显示风险摘要（无质保 / 锈蚀 / 存放）、无编号标识，以及浏览、咨询、意向、已回复和联系卖家次数；首页显示急售在售、卖家与咨询 / 意向统计。
- 主站顶部“急售”按钮会跳转到急售区；主站已登录时携带 2 分钟有效的一次性签名令牌，急售区验证后为同一账号建立自己的 `jsq_sessions` 登录会话。
- 急售区已登录时，点击任何指向 `xunjian.wwyl-room.cn` 的“常规货源”链接，会先向急售区获取一次性的 `aud=xunjian` 短时令牌，再跳转到主站并自动建立主站登录会话。因此登录一次后可以在两个界面之间带着当前账号来回。
- 主站端新增了 `GET /api/auth/sso-xunjian?token=...` 接收反向令牌，一次性令牌用 `sso_tokens` 表防重放，2 分钟过期；主站未登录时直接进入急售区，仍可使用急售区登录 / 注册。
- 主站账号如果是总管理 / 管理员，或手机号 / 邮箱在 `XUNJIAN_OPERATOR_IDENTIFIERS` 中，进入急售区后自动获得平台运营权限。
- 运维提示：当前 `/opt/xunjian/server/server.js` 已安装反向联动路由与 `sso_tokens` 防重放表；若以后升级主站代码，请保留 `handleXunjianSso` / `GET /api/auth/sso-xunjian`，否则急售区 → 主站会退回为普通跳转（需要用户在主站再登录一次）。两端 `XUNJIAN_SSO_SECRET` 必须保持一致。

### 价格与信用
- 每个品类维护 `市场参考下限 / 参考上限 / 可解释下限比例`（默认 0.65）。
- `价格 < 参考下限 × 可解释下限比例` → 异常区间：发布或规则更新后自动拦截，不公开展示；卖家可提交申诉说明，由运营复核恢复或维持下架。
- `可解释下限 ≤ 价格 < 参考下限` → 低价但可解释：必须填写低价原因并展示“低于参考区间”标记。
- 综合排序：信用分与资料完整度为主，VIP 小幅优先；**不是**“价格越低越靠前”。
- 卖家信用自检对象是“人与信息”，展示分值、等级和可解释指标（已核实违规、被拦截次数、平均响应时长、观察名单原因等）；图片/视频/编号/质保书照片不加分。具体公式见卖家中心信用面板及帮助与规则页。

### VIP（信息服务）
优先展示、更多同时在售额度（3 → 20）、更长展示周期（30 → 90 天）、货源数据统计。仅由运营在收到申请后线下确认开通，平台**不提供在线支付**，不收取交易佣金、保证金，不提供资金托管或担保。

### 平台边界（已写入页面与帮助规则）
不做自营/囤货/代采代销；不设资金池；不做担保交易、不代收代付、不参与结算；不提供质检报告、不出具质量结论、不判断锈蚀“可用/不可用”；不承诺实地勘察或现场复核；不以钢厂编号、质保书编号、视频作为平台背书；所有交易与验货由双方线下自主完成。

## 本地运行

要求：Node.js **>= 22.5**（本项目开发与线上使用 Node 24，需要内置 `node:sqlite`）。无需 `npm install`，运行时零第三方依赖。

```powershell
cd C:\Users\19857\xunjian_jishou

# 本地演示（会使用 server/.env；未配置时默认端口 8788）
$env:XUNJIAN_SEED_DEMO='1'
$env:XUNJIAN_SEED_SAFE='0'
$env:XUNJIAN_OPERATOR_IDENTIFIERS='13800000001'
node server/server.js
# 打开 http://127.0.0.1:8788
```

也可以复制 `server/.env.example` 为 `server/.env` 后填写，再执行 `npm start`。已有用户时不会重复写入演示数据。清空练习数据：

```powershell
node server/scripts/reset-db.js --yes             # 只清空 jsq_ 业务表与上传；保留 users 账号与旧站数据
node server/tests/smoke.mjs                       # 接口冒烟测试（自动使用临时目录与随机端口）
node server/tests/shared-db.mjs                   # 共享数据库回归：模拟旧站 users 表 + 旧表保留 + 共享账号
```

`reset-db.js` 在共享数据库模式下不会删除数据库文件，也不会清空 `users` 或 `xunjian` 旧站表。若本地需要从头写入演示账号，请停服后手动删除本地 `server/data/xunjian.db*`，再在 `XUNJIAN_SEED_DEMO=1` 下启动。

### 本地演示账号
仅 `XUNJIAN_SEED_SAFE=0` 时可用，全部为虚构数据：

| 角色 | 登录标识 | 密码 |
| --- | --- | --- |
| 平台运营 | 13800000001 | XunjianDemo2026 |
| 卖家（VIP） | 13800000002 | XunjianDemo2026 |
| 卖家 | 13800000003 | XunjianDemo2026 |
| 卖家 | 13800000004 | XunjianDemo2026 |
| 卖家（被拦截/观察名单示例） | 13800000005 | XunjianDemo2026 |
| 买家（宽松档） | 13800000006 | XunjianDemo2026 |
| 买家（严格档） | 13800000007 | XunjianDemo2026 |
| 买家（宽松档） | 13800000008 | XunjianDemo2026 |

公开部署请开启 `XUNJIAN_SEED_SAFE=1`：演示账号的手机号、邮箱、密码随机生成且不输出。平台运营需使用 `XUNJIAN_OPERATOR_IDENTIFIERS` 中配置的手机号或邮箱自行注册；用该标识注册的账号自动获得运营权限。兼容旧变量 `XUNJIAN_SUPER_ADMIN_IDENTIFIERS`（仅在未设置 `XUNJIAN_OPERATOR_IDENTIFIERS` 时回退读取）。

## 服务端配置（server/.env）

见 [server/.env.example](server/.env.example)，主要变量：

| 变量 | 说明 |
| --- | --- |
| `HOST` / `PORT` | 监听地址，线上为 `127.0.0.1:8788`（由 Nginx 反向代理） |
| `XUNJIAN_COOKIE_SECURE` | HTTPS 线上设为 `1` |
| `XUNJIAN_SSO_SECRET` | 与主站相同的 32 位以上随机密钥，用于验证主站“急售”登录令牌；两端必须一致 |
| `XUNJIAN_OPERATOR_IDENTIFIERS` | 平台运营登录标识，手机号/邮箱，逗号分隔；用该标识注册后自动成为运营 |
| `XUNJIAN_OPERATOR_CONTACT` | 帮助页展示的运营联系方式（可留空） |
| `XUNJIAN_SEED_DEMO` | 首次启动是否写入演示数据（线上建议 `0`） |
| `XUNJIAN_SEED_SAFE` | `1` 随机化演示账号；公开部署建议开启 |
| `XUNJIAN_OTP_MODE` | 当前仅支持 `demo`：验证码直接返回页面展示；**上线正式使用前必须接入真实短信并替换该模式** |
| `XUNJIAN_DATA_DIR` / `XUNJIAN_UPLOADS_DIR` | 数据目录与上传目录；线上共享模式 `XUNJIAN_DATA_DIR=/opt/xunjian/server/data`，上传目录仍为新站 `server/uploads` |

线上 `/opt/xunjian-jishou/server/.env` 由服务器本地维护，不提交到 Git。

## 共享数据库模式（与 xunjian.wwyl-room.cn）

线上新站通过 `XUNJIAN_DATA_DIR=/opt/xunjian/server/data` 使用旧站 SQLite 文件：

- **共享账号**：`users` 表共用。旧站账号（包括旧站 `is_admin=1` / `is_super_admin=1` 的账号）可直接用原密码登录新站，旧站管理员登录新站时自动视为平台运营；新站在线注册会写入旧站兼容字段（`id` 为 TEXT、`role=individual`、`company_name/contact/account/name/phone/email` 等），因此新站注册账号也可在旧站用同一手机号/密码登录。两站密码哈希格式一致（scrypt），修改密码会直接生效于同一 `users` 行。
- **表隔离**：新站业务表均为 `jsq_` 前缀（`jsq_listings`、`jsq_price_rules`、`jsq_sessions`、`jsq_otp_codes` 等）；旧站 `projects` / `suppliers` / `quotes` / `enterprises` / `sessions` / `otp_codes` 等表保持独立。新站启动时只会给旧 `users` 表补三个列（`project_type`、`vip_expires_at`、`is_operator`），不会重建或清空旧表。
- **登录态与 OTP**：两站会话表、验证码表各自独立，登录一个站不会自动登录另一个站；同一账号密码在两边通用。已有登录会话不会因另一站重置密码而自动失效（两边各自管理会话），高安全要求下需后续增加共享会话版本号或统一强制下线机制。
- **权限边界**：旧站管理员 → 新站运营；新站运营标识注册的账号只在新站拥有运营权限，不会自动获得旧站管理员权限。
- **数据清空约定**：急售区演示账号与演示货源已清空；`jsq_price_rules` 保留 12 条品类初始参考区间（平台规则配置，不是演示货源），运营可在运营台维护。`reset-db.js --yes` 只清空 `jsq_*` 业务表与上传目录，绝不清空旧站表或 `users`。
- **运维要求**：`xunjian` 与 `xunjian-jishou` 两个服务都以 `xunjian` 用户运行并同时写同一个 SQLite 文件（WAL、`busy_timeout=5000`）。`xunjian-jishou.service` 的 `ReadWritePaths` 已包含 `/opt/xunjian/server/data`。备份请同时覆盖该数据目录；新站上传文件仍在 `/opt/xunjian-jishou/server/uploads`，也需一并备份。

本地独立演示库也采用同一套兼容用户结构（TEXT id + 旧站字段），便于用同一套代码测试共享库模式。

## 目录结构

```
server/
  server.js                  HTTP 服务入口、静态文件、SPA 回退
  seed.js                    急售区演示数据（价格规则 + 虚构卖家/货源/举报/申诉/VIP 等）
  src/schema.sql             SQLite 表结构（共享 users + jsq_ 前缀业务表/会话表/OTP 表）
  src/defaults.js            12 条默认行情参考区间与初始化函数
  scripts/reset-db.js        只清空急售区 jsq_ 业务数据与上传，保留共享账号与旧站表
  src/routes/                auth / account / listings / seller / operator / misc / sso
  src/services/              pricing（行情与异常低价）、listing（发布/额度/排序/公开数据）、credit（信用自检）
  tests/smoke.mjs            接口冒烟测试（无第三方依赖）
  tests/shared-db.mjs        共享数据库/共享账号回归测试（含 SSO 相关测试）
site/
  index.html                 外壳、导航、页脚
  css/style.css              ocean 配色（来自旧站）
  js/main.js                 哈希路由、导航与登录态
  js/views/                  home / listings / publish / seller / operator / help / auth / cards
deploy/
  xunjian-jishou.service     systemd 单元
  nginx-xunjian-jishou.conf  Nginx 反向代理配置（Certbot 已补 443 与跳转）
```

## 编辑货源与关键规则
- 发布四步：基本信息 → 状态描述 → 资料情况 → 交易意向；提交前必须确认“平台不质检”及“不上传伪造担保素材”。
- 本站只发布急售货源：发布时必须选择适用场景标签、存放时长、锈蚀外观，并填写补充说明；提交 `zone=regular` 的常规发布请求会被拒绝，常规货源请到 xunjian。
- 发布向导已移除“常规/急售分区”选择；所有新发布与重新上架均由服务端统一按急售处理。
- 已下架/已过期货源可编辑并重新上架，上架时会重新按当前行情规则检查，并占用额度。
- 被拦截/申诉中的货源不能直接改价绕过；需到卖家中心提交申诉说明，由运营复核。
- 举报/存疑处理成立会使货源下架并给卖家记违规扣分；运营手动违规、规则变更导致的拦截也会进入信用记录。
- 上传图片：仅支持 JPEG/PNG/WebP/GIF，单张 ≤ 5MB，最多 6 张；未挂到在售货源上的图片仅上传者/运营可访问。

## 线上部署（摘要）

线上目录 `/opt/xunjian-jishou`，systemd 服务 `xunjian-jishou.service`，Nginx 站点 `xunjian-jishou.wwyl-room.cn`。更新步骤：

```bash
# 本地打包（排除 node_modules / data / uploads / .env / .git 等）
# 上传到服务器解压到 /opt/xunjian-jishou

# 服务器上：
# 1) 升级前同时备份新站与旧站数据目录（两个服务共享 xunjian.db）
systemctl stop xunjian-jishou xunjian
mkdir -p /opt/xunjian-jishou/backups/pre-upgrade-$(date +%Y%m%d%H%M%S)
# 按需备份 /opt/xunjian/server/data、/opt/xunjian-jishou/server/uploads 与旧版代码
# 2) 安装新代码与 systemd 单元（ReadWritePaths 需包含 /opt/xunjian/server/data）
# 3) .env 设置 XUNJIAN_DATA_DIR=/opt/xunjian/server/data，XUNJIAN_SEED_DEMO=0
# 4) 启动旧站与新站；新站启动时自动创建 jsq_ 表并补齐默认行情参考区间
systemctl daemon-reload
systemctl start xunjian xunjian-jishou
systemctl status xunjian xunjian-jishou
curl -sS https://xunjian.wwyl-room.cn/api/health
curl -sS https://xunjian-jishou.wwyl-room.cn/api/health
```

- 线上使用 `/opt/node/bin/node`；Nginx 证书由 Certbot 自动续期（当前证书至 2027-03-29）。
- 不要对共享库执行“删除数据库文件”的操作；`deploy/xunjian-jishou.service` 已允许写入 `/opt/xunjian/server/data`。
- 旧站 `https://xunjian.wwyl-room.cn`（`/opt/xunjian`）继续运行；账号与新站共享，旧站业务表与页面不变。

## 已知限制 / 上线前待办
- 验证码为演示模式（页面直接显示），正式使用前需接入真实短信通道并移除演示返回。
- 尚未实现在线支付；VIP 开通由运营线下确认，符合设计文档“平台不参与交易资金”的边界。
- 未实现第三方登录、邮件通知、站内即时聊天、2FA、操作审计日志、自动备份与异地容灾。
- 运营 `XUNJIAN_OPERATOR_IDENTIFIERS` 权限来自环境变量；请妥善保管服务器与 `.env`，运营账号注册后不要在控制台公开标识。
- 免责声明、规则文本需经专业法律审核；页面中的示例数据、价格区间和信用均为虚构演示或规则测算，不构成法律意见、市场报价或信用担保。
- 图片仅做扩展名 / 文件头 / 大小校验，未做内容安全审核或压缩；生产环境可考虑接入对象存储与内容审核。
- 当前两个站点共用一个 SQLite 文件（WAL），适合当前低并发场景；高并发或需要审计合规时建议迁移到独立对象存储与正式数据库。
- 共享账号意味着新站注册会改变旧站 `users` 表；旧站管理员登录新站会自动获得新站运营权限。请仅在确认接受这两点后使用共享库模式；新站运营账号不会反向获得旧站管理员权限。
