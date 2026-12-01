# 光储电站微信小程序（web-view 整合版）

本目录是小程序的**唯一正式代码目录**，纯前端壳，通过 `web-view` 加载线上 H5，与 web 版共用同一套前端页面和后端接口，小程序侧不包含任何业务逻辑。

- 加载地址：`https://fssolarhw.online/wechat/index.html`（web 版的手机布局，强制 phone 视图，UI 与 web 版一致）
- AppID：`wx743de528d623cde0`（个人主体，测试阶段使用）

## 目录结构

```
wechat-webview/
├── project.config.json          微信开发者工具项目配置
├── project.private.config.json  本地开发设置（不校验域名，仅模拟器生效）
├── miniprogram/                 小程序包内容（上传的只有这部分）
│   ├── app.js / app.json / sitemap.json
│   └── pages/monitor/           唯一页面：纯静态 web-view 壳（与 1.0.3 一致）
└── tools/                       发布工具（不会打进小程序包）
    ├── preview.ps1              生成预览二维码（约25分钟有效）
    ├── upload.ps1               上传开发版
    └── mp-set-experience.js     设体验版并导出二维码（需 mp 登录态）
```

## 关键约束（勿回退）

1. **web-view 的 src 必须在 wxml 中静态直写**。iOS 上动态 setData 绑定 src 会触发 `e.webviewId` 黑屏（1.0.2 踩坑，1.0.3 修复）。换地址时直接改 `index.wxml`。
2. **web-view 节点不可包 wx:if、不可动态增删、不加 bindload/binderror 等任何绑定**。iOS 上条件渲染 web-view 会触发 `routeDone with a webviewId xxx is not found` 黑屏（1.1.0 踩坑，1.1.1 回退为纯静态）。页面保持 `Page({})` + 单行静态 web-view，勿加"加载失败引导"之类的动态 UI。
3. **基础库锁定 2.33.0，且必须写在公共 `project.config.json` 的 libVersion**（上传读公共配置，private 里的只影响模拟器）。iOS 微信基础库 3.15.0 起有框架 bug（`routeDone with a webviewId xxx is not found`，微信开放社区已确认）。勿升回 3.x。
4. **页面必须保留 `components/blank` 锚点组件并在 wxml 引用**。开发者工具编译会自动开启 `lazyCodeLoading=requiredComponents`（按需注入），纯 web-view 页面无自定义组件时 iOS 不注入代码 → `Can't find variable: __wxAppCode__` 黑屏（1.1.1/1.1.2 踩坑）。锚点组件让按需注入有代码可注入。勿删。
5. **个人主体小程序无法配置业务域名**，体验版/开发版真机访问 web-view 会被域名校验拦截（黑屏或 not in domain list）。测试阶段解法：扫码进入后点右上角「···」→「打开调试」→ 重启小程序。正式发布需企业/个体工商户主体 + 备案 + 业务域名校验文件（校验文件放 web 侧 `public/`，属于 web 侧改动，需另行批准）。
6. 本目录只改小程序侧代码。`public/wechat/`（线上 H5）、`server/` 等一律不动。

## 常用命令

```powershell
# 预览（即时扫码，码约25分钟过期）
powershell -File tools/preview.ps1

# 上传开发版
powershell -File tools/upload.ps1 -Version 1.1.0 -Desc "备注"

# 设为体验版并导出二维码（先 npm install，复用已登录的 mp 会话）
cd tools; npm install; node mp-set-experience.js 1.1.0
```

## 与旧目录的关系

- `../wechat/`：旧 web-view 壳（1.0.x），已被本目录取代，保留未动。
- 原生版尝试（2.0.x）的应用源码已移除。本目录的体验版脚本仍复用 `../wechat-native/tools/mp-profile` 中的微信登录会话。
- `../public/wechat/`：线上 H5 手机版，由 web 服务部署，**不属于小程序代码，勿在本目录任务中修改**。
