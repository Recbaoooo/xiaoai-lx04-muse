# 01 · 获取 Root ADB 与无侵入精简（MT8167S / BROM）

本指南对应仓库中的 `unlock-adb/` 工具箱，完整覆盖从全新未解锁的小米小爱触屏音箱 **LX04 (`mi_lx04`)** 获取免弹窗 Root ADB、防 OTA 并释放约 85 MB 内存的全流程。

---

## 硬件与固件基线

| 项目 | 实测参数 |
| --- | --- |
| 机型 / 代号 | 小米小爱触屏音箱 `LX04`（`mi_lx04`） |
| SoC / 架构 | MediaTek `MT8167S`（`HW code: 0x8167`），`armv7l` / `armeabi-v7a`（32 位） |
| 固件版本 | Android `8.1.0`（API 27），Linux `4.4.95+` |
| 分区布局 | A/B 双槽 + Legacy System-as-Root（`boot_a/b` 各 `16 MB`，无独立 `vbmeta`） |
| 闪存 / 内存 | `4 GB` eMMC，`978 MB` RAM |
| 屏幕与 WebView | `800×480` @ `240 dpi`；原厂 WebView 为 **Chrome 61** |
| USB VID/PID | 正常 MTP：`0E8D:2008` → BROM：`0E8D:0003` → 高速 DA：`0E8D:2001` → ADB：`18D1:2D01` |

---

## 一键向导（推荐）

```bash
cd unlock-adb
python3 run_wizard.py
```

以下为每一步对应的独立脚本与原理说明。

---

## 步骤 1：准备环境

- **Linux / Ubuntu**：
  ```bash
  ./unlock-adb/01_setup_env.sh
  ```
- **Windows**：
  ```powershell
  .\unlock-adb\01_setup_env.ps1
  ```
  > Windows 端请额外安装 **UsbDk v1.0.22 x64**（遇到 WinUSB errno 13 时 `mtkclient` 会自动回退）。

请自行从官方渠道下载 `Magisk-v27.0.apk` 放入 `unlock-adb/tools/`。Windows 端还需准备 `magiskboot.exe`（如 `LeaflightStudio/magiskboot_build`）。

---

## 步骤 2：BROM 备份原厂关键分区

```bash
./unlock-adb/.venv-mtk/bin/python unlock-adb/02_backup_brom.py
```

- **进入 BROM 手法**：拔掉电源适配器，按住音箱顶部 **音量 +** 不放，插入 PC USB 数据线；开始读取进度条后松手。
- **已内置规避的两个 `mtkclient` 大坑**：
  1. Stage2 高速重连断开（`PID_2001`）：统一使用 `--noreconnect`；
  2. `argparse` 子命令覆盖 Bug：单命令（`rl`/`w`/`printgpt`）必须将 `--noreconnect` 放在子命令**后面**，复合命令（`multi`）必须放在 `multi` **前面**。
- 备份约 `225 MB`（耗时约 7 分钟），包含 `boot_a/b`、`seccfg`、`nvram`、`proinfo`、`para`、`preloader` 等。**请务必离线妥善保管 `unlock-adb/backups/stock_critical/`！**

---

## 步骤 3：离线修补 `boot` 镜像（Magisk v27.0 + v4 免弹窗 Root ADB）

```bash
python3 unlock-adb/03_patch_boot.py --slot a --magisk-apk unlock-adb/tools/Magisk-v27.0.apk
```

该脚本自动注入 `unlock-adb/overlay/init.adb.rc` 与 `unlock-adb/overlay/enable_adb.sh`，并解决 3 个原厂 ADB 关键坑点：
1. Android 8.1 不支持 USB 与 TCP `5555` 共存 → USB 初始化脚本显式删除 `service.adb.tcp.port`；
2. 原厂 `UsbDeviceManager` 开机后会把 USB 模式重置回纯 `mtp` → `sys.boot_completed=1` 后再次写入 `adb_enabled=1` 与 `persist.sys.usb.config=mtp,adb`；
3. 小米 `user` 版编译期裁掉 `ALLOW_ADBD_NO_AUTH` 且屏蔽授权弹窗 → 同时写入完整 `adbkey.pub` 与纯 Base64 公钥，修复 `/data/misc/adb` 目录 `1000:2000 0755` 权限与 SELinux 上下文并 bind mount `/adb_keys`。

生成前自动执行 **5 项强制安全校验**（任一失败即中止）：
- 镜像大小严格等于 `16,777,216` 字节；
- 内核 `want_initramfs == 1` 且 `skip_initramfs == 0`；
- `magiskboot cpio ramdisk.cpio test` 返回 `1`；
- 注入脚本严格 Unix **LF** 换行（零 `\r`）。

---

## 步骤 4：解锁 `seccfg` 并刷入

```bash
./unlock-adb/.venv-mtk/bin/python unlock-adb/04_flash_unlock.py --slot a
```

- 解锁后首次开机出现约 5 秒 `Orange State` 为正常提示；
- 若刷完黑屏未自动重启，直接拔插 USB（不按任何按键）即可正常开机；
- 随后执行 `adb shell id` 应返回 `uid=0(root)`；
- 如需恢复原厂镜像救砖，请运行：
  ```bash
  ./unlock-adb/.venv-mtk/bin/python unlock-adb/restore_stock.py --slot a
  ```

---

## 步骤 5：补齐 Magisk 环境 + 无侵入精简防 OTA

```bash
./unlock-adb/05_debloat_and_magisk.sh unlock-adb/tools/Magisk-v27.0.apk
```

- 自动补齐 `/data/adb/magisk/`（解决离线修补未运行 Magisk App 导致的环境不完整问题）；
- 安装 `lx04_debloat` `.replace` 模块屏蔽常驻的 `MicoVoip` 与 `MicoRomUpdate`（彻底防 OTA 变砖）；
- 停用 10 个冗余预装包，**严格保留**小爱语音、`micolauncher`、米家、蓝牙 Mesh 网关与 MQTT。

如需恢复精简包：
```bash
./unlock-adb/restore_debloat.sh [--remove-module]
```
