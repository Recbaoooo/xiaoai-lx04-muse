$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ToolsDir = Join-Path $RootDir 'tools'
$VenvDir = Join-Path $RootDir '.venv-mtk'
New-Item -ItemType Directory -Force -Path $ToolsDir | Out-Null

Write-Output '=== [1/4] 克隆 mtkclient ==='
$MtkDir = Join-Path $ToolsDir 'mtkclient'
if (-not (Test-Path $MtkDir)) {
    git clone --depth 1 https://github.com/bkerler/mtkclient.git $MtkDir
}

Write-Output '=== [2/4] 创建 mtkclient 独立 Python 虚拟环境 ==='
if (-not (Test-Path $VenvDir)) {
    python -m venv $VenvDir
}
$Pip = Join-Path $VenvDir 'Scripts\pip.exe'
& $Pip install --upgrade pip
& $Pip install pyusb pycryptodome pycryptodomex colorama pyserial libusb-package

Write-Output '=== [3/4] 检查 ADB 密钥 ==='
$AdbDir = Join-Path $HOME '.android'
$AdbKey = Join-Path $AdbDir 'adbkey'
if (-not (Test-Path $AdbKey)) {
    New-Item -ItemType Directory -Force -Path $AdbDir | Out-Null
    Write-Output '请先下载 Android Platform-Tools 并运行 adb keygen "$env:USERPROFILE\.android\adbkey"'
} else {
    Write-Output "已存在 ADB 密钥: $AdbKey"
}

Write-Output @'

=== [4/4] Windows 端必做检查 ===
1. 安装 UsbDk (v1.0.22 x64): https://github.com/daynix/UsbDk/releases
   (mtkclient 在 Win11 上遇到 WinUSB errno 13 时会自动回退到 UsbDk)
2. 下载官方 Android Platform-Tools 并加入 PATH (adb.exe)
3. 下载 Magisk-v27.0.apk 放入 unlock-adb\tools\Magisk-v27.0.apk
4. 下载 Windows 版 magiskboot.exe (如 LeaflightStudio/magiskboot_build) 放入 unlock-adb\tools\magiskboot.exe

完成后依次运行：
  .\.venv-mtk\Scripts\python.exe .\02_backup_brom.py
  python .\03_patch_boot.py --magisk-apk .\tools\Magisk-v27.0.apk --magiskboot .\tools\magiskboot.exe
  .\.venv-mtk\Scripts\python.exe .\04_flash_unlock.py
'@
