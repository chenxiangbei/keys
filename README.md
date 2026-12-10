# Keys · 本地密码库

> 双击即用、完全离线的 Windows 密码管理小工具。所有数据只保存在你自己的电脑上。

**[下载最新版](https://github.com/chenxiangbei/keys/releases/latest)** · 支持 Windows 10 / 11

![界面预览](docs/screenshots/main.png)

## 它能做什么

- **打开就查**：竖屏小窗，搜索 + 分组，几秒内找到账号和密码
- **一键复制**：复制账号或密码，30 秒后自动清空剪贴板
- **两种安全模式**：便捷模式打开即用；加密模式用 6 位密码解锁，数据 AES-256-GCM 加密
- **防截屏**：默认禁止截屏 / 录屏，需要分享时可在设置中临时允许
- **完全离线**：无网络请求、无账号、无云同步
- **便携**：解压即用，数据随程序走；每次保存自动保留 3 份备份

## 快速开始

1. 到 [Releases](https://github.com/chenxiangbei/keys/releases/latest) 下载 **Keys-win64.zip**（推荐）
2. 解压到任意文件夹（例如 `D:\Tools\Keys`），双击 `Keys.exe`
3. 首次启动选择启动方式，然后点「＋ 新增」开始记录

> 程序未做代码签名，首次运行出现 SmartScreen 提示时，点「更多信息 → 仍要运行」即可。
>
> 也可以下载单文件 `Keys.exe`，但每次启动需解压运行库（10–20 秒）；文件夹版启动更快。

## 数据在哪里

- `keys-data.json`（数据）和 `keys-config.json`（设置）就在 exe 旁边，移动程序时请一起移动
- 每次保存前自动轮换 3 份备份（`.bak1` ~ `.bak3`），设置里也可以导出 / 导入备份
- **加密模式忘记密码无法找回**，请定期导出备份

## 安全说明

- 加密模式：PBKDF2-SHA256（31 万次迭代）派生密钥 + AES-256-GCM 加密，密钥只在解锁后存在于内存
- 6 位数字密码适合防日常窥探，无法抵御拿到文件后的离线暴力破解；极高价值凭据请谨慎使用
- 截屏保护基于系统级窗口捕获排除，无法防御手机拍屏
- 这是一个个人自用工具，未经过专业安全审计，请自行评估风险

## 从源码运行

需要 Node.js 18+：

```bash
npm install
npm start            # 开发运行
npm run build        # 单文件 exe（输出 dist/）
npm run build:zip    # 文件夹版 zip（输出 dist/）
```

macOS / Linux 构建脚本见 `package.json` 中的 `build:mac`、`build:linux`。

## 目录结构

```text
keys/
├─ main.js           主进程：窗口、数据读写、加密、设置
├─ preload.js        安全桥接（contextBridge）
├─ vault-crypto.js   PBKDF2 + AES-256-GCM 加解密
├─ ui/               界面（HTML / CSS / JS）
├─ build/icon.png    应用图标
└─ package.json
```
