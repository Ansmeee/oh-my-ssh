# Oh-My-SSH

跨平台 SSH 隧道可视化管理桌面工具（仓库名 `oh-my-ssh`）。V1.0 使用系统 OpenSSH 作为隧道引擎，不重新实现 SSH 协议。

## 功能

- 管理 SSH 主机：私钥或密码认证，二选一
- Local / Remote / Dynamic（SOCKS5）转发
- 启动、停止、重启，多隧道并行
- 状态机：Stopped / Starting / Running / Stopping / Failed
- 严格 Host Key 校验与应用专用 `known_hosts`
- 私钥口令和登录密码保存在系统密钥库，SQLite 只保存 `credentialRef`
- 实时日志、端口冲突检测、退出时回收 SSH 子进程

V1.0 不包含：SFTP、远程终端、SSH Session 复用、ProxyJump、多用户同步、单隧道流量统计、云端管理。

## 环境要求

- Node.js 22+
- 系统 OpenSSH 客户端（`ssh`）
- Linux 如需保存私钥口令，需要 Secret Service（如 gnome-keyring）

## 开发

```bash
npm install
npm run dev
```

## 测试与检查

```bash
npm test
npm run typecheck
npm run lint
```

集成测试会在本机拉起临时 `sshd`（需要 `/usr/sbin/sshd`）。

## 构建

```bash
npm run build:linux   # AppImage + deb
npm run build:win     # NSIS
npm run build:mac     # DMG
```

Windows / macOS 安装包需在对应系统上构建和验证。macOS 正式发布需要签名和 Notarization。

## 安全要点

- Renderer 不能访问 Node.js、文件系统或任意 SSH 参数
- Main 使用 `spawn(executable, args, { shell: false })`
- 默认监听 `127.0.0.1`
- 禁止 `StrictHostKeyChecking=no`，不自动信任 `ssh-keyscan` 结果
- 关闭或最小化主窗口后应用留在任务栏，隧道继续运行；退出应用时停止全部隧道
