# 光伏 Agent 安卓版

安卓端加载现有的 `https://fssolarhw.online/app/`，最低支持 Android 8.0。网页和接口随服务器更新。拍照和选文件使用系统应用。小源支持在手机上离线转写普通话，首次点击麦克风时会请求录音权限。录音在识别期间留在内存里。

## 构建签名 APK

使用 Windows PowerShell、JDK 21、Android SDK Platform 36 和 Build Tools 36.0.0。

```powershell
.\android\prepare-speech.ps1
.\android\build.ps1 -AndroidSdk 'C:\Android\Sdk' -JavaHome 'C:\Java\jdk-21'
```

安装包生成在 `android/build/solar-agent.apk`。首次构建会在已被 Git 忽略的 `android/signing/` 生成签名密钥和由当前 Windows 用户加密的密码文件。后续覆盖更新需要沿用签名密钥，并在 AndroidManifest.xml 中递增 `versionCode`。

## 安装包归档与取回

正式 APK 只存入私人 Google Drive 的 `Codex/SolarAgent/03-发布归档/Android/`，使用 `solar-agent-<versionName>.apk`，不同构建不要覆盖同名旧包。签名文件继续独立保存在 Android-Signing，禁止随安装包分发。不要把 APK、备用 ZIP 或安装页放入 Git、ECS 或网站静态目录。

构建后核对版本、签名及 SHA-256。上传后重新读取 Drive 元数据，确认目录、文件大小、私有权限和 SHA-256 均正确；缺少哈希时回下载校验。按需让 Codex 从网盘取回指定版本，提供给本人，不自动开通公开分享。云端构建与原签名操作见[交接文档](../docs/codex-cloud.md)。
