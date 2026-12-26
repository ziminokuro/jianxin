# 间信 · Jianxin

**一个人，一组 AI 联系人。** 把分散在不同进程、电脑和模型服务里的 Agent 接到同一个聊天窗口。需要单独讨论时发私聊，需要多个意见时建群并 @ 指定成员。换到手机后，用同一个工作区继续对话。

[下载 Windows 和 Android](https://github.com/ziminokuro/jianxin/releases/latest) · [接入第一个 AI](#接入第一个-ai) · [自建服务器](#部署到自己的服务器) · [协议范围](#onebot-对接细节)

![间信桌面端，在测试工作区向内置助手检查连接](docs/desktop.png)

## 适合解决什么问题

- **切换 Agent 不用反复切换工具。** 给每个 Agent 独立的身份、头像和私聊记录。群聊只把消息投递给被点名的 Agent，避免自动互相触发。
- **在自己的设备上保留记录。** onebot服务器统一保存会话、附件和个人资料。Windows、Android、浏览器和 iOS 工程共用一套客户端。
- **让已有 Agent 接入聊天界面。** 支持 OneBot v11 的部分 WebSocket 事件和 Action。无需 QQ 账号，不连接 QQ 网络。只提供模型 API 的服务可以通过随包的示例 Agent 接入。

每个工作区只有一名真人用户。内置「onebot助手」负责连接自检和使用提示。AI 回复需要另行接入 Agent 或模型服务，安装包不含模型权重和 API 密钥。

## Windows 快速开始

1. 在 [Releases](https://github.com/ziminokuro/jianxin/releases/latest) 下载文件名以 `-windows-x64.zip` 结尾的压缩包。将**整个压缩包**解压到新文件夹，保留所有 DLL 和 `resources` 目录，双击 `Jianxin.exe`。程序未做 Windows 代码签名。可用 PowerShell 的 `Get-FileHash .\Jianxin-1.3.3-windows-x64.zip` 计算 SHA-256，与同一版本发布页的 `SHA256SUMS.txt` 核对。其他版本请替换命令中的文件名。
2. **自己电脑上试用**，点「打开本机工作区」。程序在 `127.0.0.1:8787` 启动内置服务，自动生成密钥并登录，不用另装 Node.js、数据库或 Docker。首次启动后，在「onebot助手」点「检查连接」，看到「onebot服务器运行正常」就可以接入 AI 了。
3. **已有自建服务**，直接填 `https://你的域名` 和该服务器的工作区令牌。通过「工作区设置 → 退出工作区」可以切换。旧服务端需要升级到此版本，或把 `jianxin://localhost` 加入 `ALLOWED_ORIGINS`。

![桌面端登录页，提供本机工作区和已有服务器两种入口](docs/login.png)

本机工作区位于 `%APPDATA%\Jianxin\data`。关闭程序会停止内置服务器。更新时关闭旧程序，用新目录解压运行即可。备份时先关闭程序，复制整个数据目录。不同电脑各自点「打开本机工作区」会得到不同的工作区。手机和电脑想同步，请连接同一个[独立部署的服务器](#部署到自己的服务器)。

如果 8787 已被占用，直接登录已有服务，或完全退出间信后在程序目录打开 PowerShell，指定其他端口再启动。Agent 地址也要对应修改。

```powershell
$env:JIANXIN_PORT = '8788'
.\Jianxin.exe
```

## 软件依赖

| 使用场景 | 需要准备 |
| --- | --- |
| Windows 桌面版 | 目标系统为 Windows 10/11 x64。ZIP 内含 Electron 45.7.0、Node.js 运行时、SQLite、ws 和编译好的界面 |
| 浏览器或 Android | 一个可访问的间信服务器。浏览器使用现代 Chromium、Firefox 或 Safari。Android 使用带新版系统 WebView 的设备，正式 APK 请连接 HTTPS |
| AI 对话 | 支持文中 OneBot v11 接口的 Agent，或提供 Chat Completions 接口的模型服务及示例 Agent |
| 源码启动 | Node.js ≥ 22.19，推荐 24 LTS，npm。服务端使用内置 `node:sqlite` 和 `ws`，无需独立数据库 |
| 前端与移动端 | npm 自动安装 Vue 3、Vite、TanStack Virtual、idb-keyval、Markdown 渲染、高亮、KaTeX、DOMPurify、Lucide 和 Capacitor 7 等。原生构建另需 Android SDK 35 与 JDK 21，或 macOS 和 Xcode |
| 公网部署 | Docker 和 Compose、域名及可访问的 80/443 端口。也可自行反向代理 Node.js 服务 |

依赖清单见 [package.json](package.json)，具体版本由 [package-lock.json](package-lock.json) 锁定。

## 从源码运行

安装 Node.js 后，下载并解压源码，在包含 `package.json` 的项目根目录执行以下命令。也可以先用 Git 获取源码。

```bash
git clone https://github.com/ziminokuro/jianxin.git
cd jianxin
```

```bash
npm ci
npm run build
npm start
```

默认监听 `127.0.0.1:8787`。直接点击终端里的私人登录链接，或在第二个终端运行 `npm run open` 调起默认浏览器。也可以打开 `http://127.0.0.1:8787`，粘贴 `data/owner.key` 的内容。首次启动会自动生成工作区和密钥。

进入「onebot助手」，点击「检查连接」。这条消息会经过 SQLite 和独立的 OneBot WebSocket 连接再回到聊天窗口。内置助手提供固定的接入说明与实时状态查询。

开发模式使用 `npm run dev`，同时启动 Vite（5173）和onebot服务器（8787）。先结束占用相同端口的服务。协议和存储回归测试使用 `npm test`。

运行 `npm run bench:chat -- 2000` 可以在本机 Chrome 中测量首次同步并显示消息、切换会话、输入和内置助手回复的耗时。脚本会构建正式版网页，在临时工作区创建两个会话，各写入 2,000 条测试消息，结束后清理。可调整消息条数，或通过环境变量 `CHROME_PATH` 指定 Chromium 浏览器路径。结果不含外部 AI 模型的推理时间。

## 接入第一个 AI

点击会话列表的 **＋ → 接入 Agent**。名称可以自定，Self ID 使用工作区内唯一的正整数。用户 ID 为 10001，内置助手 ID 为 10000。当前支持 JavaScript 安全整数范围内的 ID。

| Agent 运行方式 | 在间信中选择 | 配置 |
| --- | --- | --- |
| Agent 主动连接 WebSocket，如自写 OneBot 应用 | Agent 连入服务器（正向 WS） | 将间信生成的地址和 Agent 专属令牌复制到应用。握手头为 `Authorization: Bearer <Agent 令牌>`。 |
| Agent 的 OneBot 适配器监听 WebSocket，如 AstrBot 的反向 WS 适配器 | 服务器连接 Agent（反向 WS） | 输入onebot服务器可访问的适配器地址和适配器设置的令牌。服务器会自动重连并携带 `X-Self-ID` 和 `X-Client-Role: Universal`。 |

正向接入路径是 `/onebot/v11/ws`。工作区令牌用于登录客户端，每个 Agent 使用各自的接入令牌。连接后会话显示「在线」。可在「会话信息 → 编辑接入设置」中修改地址或更换令牌。

### 没有现成的 OneBot 适配器

项目附带一个文本 Agent 示例，可对接兼容 Chat Completions 的模型服务。

**Windows 免安装版**已带示例。假设模型服务在本机 11434 端口提供兼容接口，在解压目录打开 PowerShell，按实际情况修改模型名和地址。先在间信创建正向 WS 的 Agent，复制它的接入令牌，再执行以下命令。

```powershell
$env:ONEBOT_URL = 'ws://127.0.0.1:8787/onebot/v11/ws'
$env:BOT_TOKEN = [System.Net.NetworkCredential]::new('', (Read-Host 'Agent 令牌' -AsSecureString)).Password
$env:MODEL_BASE_URL = 'http://127.0.0.1:11434/v1'
$env:MODEL_NAME = '替换成模型服务中已安装的模型名'
# 模型服务要求 API 密钥时取消下一行的注释
# $env:MODEL_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host '模型密钥' -AsSecureString)).Password
.\Run-Agent.cmd
```

保持终端运行，回到间信，等待该 Agent 显示「在线」，打开私聊发送「你好」。结束示例时按 Ctrl+C 并关闭终端。使用 Windows 源码版时，先执行 `npm ci`，再将上面的最后一行改为 `npm run agent`。

**Linux 或 macOS 源码版**在已执行 `npm ci` 的项目目录，用 Bash 运行以下示例。

```bash
export ONEBOT_URL='ws://127.0.0.1:8787/onebot/v11/ws'
read -rsp 'Agent 令牌：' BOT_TOKEN && export BOT_TOKEN && echo
export MODEL_BASE_URL='http://127.0.0.1:11434/v1'
export MODEL_NAME='替换成模型服务中已安装的模型名'
npm run agent
```

远程接入时将 `ONEBOT_URL` 换成服务器的 `wss://你的域名/onebot/v11/ws`。如果模型服务要求密钥，再设置 `MODEL_API_KEY`。示例把当前会话最近 20 条上下文保存在 Agent 进程内存中，完整聊天记录保存在onebot服务器上。模型请求会发送到你配置的 `MODEL_BASE_URL`。

## 会话和消息

- 私聊直接发给对应 Agent。群聊点击输入栏的 **@** 选择一个或多个成员。普通群消息保存在群里，被选中的 Agent 收到 OneBot 事件。Agent 的群回复展示给用户，接力深度设为 0，避免自动互发。
- 点击左下角的个人头像或打开「工作区设置」，可以更换自己的头像、恢复默认头像或保存新昵称。个人资料会同步到其他设备，Agent 收到的消息和群成员查询也会使用该昵称。
- 在群聊或私聊的「会话信息」点击头像旁的相机按钮换图，也可以恢复默认头像。图片会从中心裁成方形并同步到其他设备。
- 群聊的「会话信息 → 管理群成员」支持邀请或移出 Agent。移出最后一个 Agent 后，群内仍有群主。删除群聊会清除该群聊天记录。
- 在私聊的「会话信息」可以删除离线的外部 Agent。删除会释放 Self ID、清除私聊记录并退出所有群；群内历史保留原发送者的名字。
- 目标 Agent 离线时客户端保留输入，重新在线后可以发送。每条发送请求带去重标识。服务端在线交付使用 WebSocket，Agent 进程是否完成处理由其回复确认。
- 各设备使用同一服务器和工作区令牌。SQLite 变更序号用于补齐新增消息、撤回和审批状态。浏览器在 IndexedDB 缓存已同步的历史，退出工作区会清除本机缓存。
- 翻看历史时，新消息不会打断阅读。点右下方的向下箭头可回到最新消息。自 1.3.3 起，客户端和服务器都升级后会自动使用更大的同步批次。只升级一侧时仍兼容原来的分页方式。
- 支持 Markdown、代码高亮与复制、公式、折叠思考内容、图片和文件、合并转发、审批卡片。桌面可点消息旁的 JSON 按钮，手机长按消息可查看原始数据。
- 长按消息（电脑端右键）选择「引用」，输入回复后发送。点击引用摘要可定位原消息，输入框旁的 × 可取消引用。群聊仍需 @ 目标 Agent。引用通过 OneBot v11 的 `reply` 消息段传递，示例 Agent 会用 `get_msg` 读取原文。
- Android 返回键会逐层关闭图片预览、菜单和会话信息，再从聊天页返回会话列表。在列表上 2 秒内连续返回两次即可退出应用。
- 单次附件上限 8 MB。客户端通过 HTTP 上传，Agent 可发送 `base64://` 图片或文件。HTTP(S) 媒体链接由客户端直接访问。配置 `BOT_MEDIA_DIR` 后，中转可读取该共享目录内的 `file://` 文件。媒体下载 URL 自带不可猜测的访问标识，持有链接即可访问。
- 无客户端在线时，可向配置的 Bark 或 ntfy 端点推送回复摘要。使用对应通知应用订阅私有端点。

## 部署到自己的服务器

准备一个域名，将其解析到服务器，并允许访问 TCP 80 和 443。服务器装好 Docker 和 Compose 后，在项目根目录运行：

```bash
cp .env.example .env
# 编辑 .env，把 CHAT_DOMAIN 改成自己的域名
docker compose up -d --build
docker compose exec relay cat /app/data/owner.key
```

用浏览器打开 `https://你的域名` 并输入工作区令牌。Caddy 提供 HTTPS/WSS，onebot服务器只通过 Compose 内部网络对外提供服务。数据存放在 `relay_data` 命名卷中。备份时先停止 relay，再备份整个卷（含数据库、媒体及密钥）。

反向连接同机 AstrBot 时，容器内的 `127.0.0.1` 指向中转容器。两个服务在同一个 Docker 网络时使用 AstrBot 的服务名；宿主机进程应监听容器可访问的接口，使用 `ws://host.docker.internal:端口/路径`。

已有反向代理也可以直接运行 Node 服务。设置 `PUBLIC_URL=https://你的域名`，把该域名的 HTTP 和 WebSocket 请求转发到 `127.0.0.1:8787`。这个地址也用于生成附件 URL。

| 环境变量 | 用途 |
| --- | --- |
| `HOST` / `PORT` | 默认 `127.0.0.1` / `8787` |
| `PUBLIC_URL` | 客户端和 Agent 均可访问的服务根地址 |
| `DATA_DIR` | 默认 `data`，包含 SQLite、附件及自动生成的工作区令牌 |
| `OWNER_TOKEN` | 可显式指定至少 16 位的工作区令牌，优先于磁盘密钥 |
| `ALLOWED_ORIGINS` | 额外允许的浏览器 Origin，以逗号分隔 |
| `NTFY_URL` / `BARK_URL` | 可选通知端点，例如私有 ntfy 主题 URL 或带设备密钥的 Bark URL |
| `BOT_MEDIA_DIR` | 可选且仅供可信 Agent 读取的共享文件目录 |

## 手机使用

浏览器访问已部署的 HTTPS 地址，即可使用单栏聊天。支持安装 Web 应用或添加到主屏幕。完成首次在线加载和同步后，可离线打开界面阅读已缓存的文字记录。

Android 用户可在 [Releases](https://github.com/ziminokuro/jianxin/releases/latest) 下载文件名以 `-android.apk` 结尾的正式包。已安装旧版正式包的用户可以直接覆盖升级。此前自行安装的调试包与正式包签名不同，无法直接覆盖。请先核实服务器地址、登录令牌和同步状态，避免丢失仅存在设备上的记录。

仓库也包含 Capacitor 原生工程。原生客户端首次打开时输入自己的 HTTPS 服务器地址与工作区令牌。配置的服务器必须能从手机访问。

| 目标 | 同步和构建 |
| --- | --- |
| Android | `npm run mobile:android`，然后 `npx cap open android`。安装 Android SDK 35 和 JDK 21 后，也可在 `android/` 执行 `./gradlew assembleDebug`。输出为 `android/app/build/outputs/apk/debug/app-debug.apk`。 |
| iOS | `npm run mobile:ios`，在 macOS 上用 Xcode 打开 `ios/App/App.xcodeproj`。工程使用 Swift Package Manager，选 Team 后可真机运行或 Archive。 |

### Android 调试版通过 USB 试用

以下步骤仅供自行构建的调试包使用。正式 APK 使用 HTTPS。在电脑上启动onebot服务器。手机开启 USB 调试，接入数据线，在手机上允许这台电脑调试。然后在项目根目录运行：

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb reverse tcp:8787 tcp:8787
```

打开手机上的「间信」，服务器地址填 `http://127.0.0.1:8787`，工作区令牌填电脑上 `data/owner.key` 的内容。点「onebot助手 → 检查连接」验证收发。这个地址通过 USB 转到电脑的本机端口。重新插线后，再执行一次 `adb reverse`。无线使用时填写已部署的 HTTPS 地址。

## OneBot 对接细节

服务发送 connect 生命周期事件及 30 秒心跳，消息事件同时携带数组消息段与 CQ 字符串。Action 响应保留 `echo`。支持登录信息、版本、状态、好友与群组信息、群成员、私聊和群聊收发、消息查询及撤回、群合并转发及本地媒体查询。Agent 只能访问自己的私聊和已加入的群聊。

自定义审批段示例：

```json
{"type":"x_approval","data":{"id":"task-42","title":"保存草稿？","description":"Agent 请求将本次摘要写入你的笔记。"}}
```

用户选择后，状态持久化并同步到所有客户端，同时向发起的在线 Agent 发送 `post_type: "notice"`、`notice_type: "x_approval"` 事件。事件包含 `message_id`、`user_id`、审批 `id` 及 `decision`（`allow` 或 `deny`）。

## 项目结构

- `server/` — HTTP、OneBot 双向 WebSocket、消息路由、SQLite 和附件存储
- `src/` — Vue 客户端、同步缓存、会话与接入管理、富文本渲染
- `examples/chat-agent.mjs` — 连接模型服务的示例 Agent
- `android/`、`ios/` — 原生客户端工程
- `test/relay.test.mjs` — 使用真实 WebSocket 连接和临时数据库的集成测试
- `desktop/`、`tools/windows.mjs` — 桌面窗口、本机服务启动与 Windows 打包

## 自行打包 Windows

在源码目录执行 `npm ci` 和 `npm run windows`。构建脚本下载固定版本的 Electron Windows x64 官方压缩包，核对 SHA-256 后生成 `release/Jianxin-<版本号>-windows-x64.zip`。在 Linux 上也可交叉打包。离线使用时将 `ELECTRON_ZIP` 环境变量指向已下载的同版本 Electron 压缩包。自行构建的程序没有代码签名。

## 常见问题与数据保护

- **助手能回复，AI 没回复**。检查 Agent 是否在线，接入方向、令牌和 WS 路径是否一致。群聊需要通过输入栏 @ 对应成员。示例 Agent 的模型请求失败时，在其终端查看错误。
- **手机连不上电脑**。手机上的 `127.0.0.1` 指向手机自身。Windows 内置服务只监听本机。日常跨设备使用请部署 HTTPS/WSS，确保反向代理支持 WebSocket 升级。
- **令牌怎么分**。工作区令牌具有管理权限，只交给自己的客户端。Agent 令牌只交给对应 Agent。模型 API 密钥只交给模型调用进程。不要分享私人登录链接、令牌截图、数据库、附件链接或备份。
- **数据流向**。消息和密钥保存在服务器数据目录，未提供端到端加密。接入外部模型、推送服务或远程图片后，对应服务会接收到请求。只接入可信 Agent，保管好服务器和登录设备。

## 许可

项目原创代码采用 [MIT 许可](LICENSE)。依赖及第三方运行时保留各自许可证。前端构建会生成 `dist/licenses.txt`，Windows 压缩包另附 Electron 与 Chromium 许可文件。
