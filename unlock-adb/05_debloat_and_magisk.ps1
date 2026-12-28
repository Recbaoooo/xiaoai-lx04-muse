param(
    [string]$MagiskApk = '',
    [string]$Adb = 'adb',
    [string]$Serial = ''
)

$ErrorActionPreference = 'Stop'
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $MagiskApk) {
    $MagiskApk = Join-Path $RootDir 'tools\Magisk-v27.0.apk'
}
if (-not (Test-Path $MagiskApk)) {
    throw "Magisk APK not found: $MagiskApk"
}

$AdbArgs = @()
if ($Serial) { $AdbArgs += @('-s', $Serial) }
function Invoke-Adb {
    & $Adb @AdbArgs @args
}

Write-Output '=== [1/6] 检查已授权 Root ADB 设备 ==='
$IdOut = (Invoke-Adb shell 'id') -join "`n"
if ($IdOut -notmatch 'uid=0\(root\)') {
    throw "当前 ADB 不是 root 权限（$IdOut），请确认已刷入 v4 boot 镜像。"
}

$TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("lx04_magisk_" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $TempDir | Out-Null

try {
    Write-Output '=== [2/6] 解压并校验 Magisk APK 全部 13 个组件 ==='
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($MagiskApk, $TempDir)

    $BinMap = @(
        @{ Src = "$TempDir\lib\armeabi-v7a\libbusybox.so";      Dst = '/data/adb/magisk/busybox';             Mode = '0755' }
        @{ Src = "$TempDir\lib\armeabi-v7a\libmagisk32.so";     Dst = '/data/adb/magisk/magisk32';            Mode = '0755' }
        @{ Src = "$TempDir\lib\armeabi-v7a\libmagiskboot.so";   Dst = '/data/adb/magisk/magiskboot';          Mode = '0755' }
        @{ Src = "$TempDir\lib\armeabi-v7a\libmagiskinit.so";   Dst = '/data/adb/magisk/magiskinit';          Mode = '0755' }
        @{ Src = "$TempDir\lib\armeabi-v7a\libmagiskpolicy.so"; Dst = '/data/adb/magisk/magiskpolicy';        Mode = '0755' }
        @{ Src = "$TempDir\assets\util_functions.sh";           Dst = '/data/adb/magisk/util_functions.sh';   Mode = '0755' }
        @{ Src = "$TempDir\assets\boot_patch.sh";               Dst = '/data/adb/magisk/boot_patch.sh';       Mode = '0755' }
        @{ Src = "$TempDir\assets\addon.d.sh";                  Dst = '/data/adb/magisk/addon.d.sh';          Mode = '0755' }
        @{ Src = "$TempDir\assets\uninstaller.sh";              Dst = '/data/adb/magisk/uninstaller.sh';      Mode = '0755' }
        @{ Src = "$TempDir\assets\module_installer.sh";         Dst = '/data/adb/magisk/module_installer.sh'; Mode = '0755' }
        @{ Src = "$TempDir\assets\bootctl";                     Dst = '/data/adb/magisk/bootctl';             Mode = '0755' }
        @{ Src = "$TempDir\assets\stub.apk";                    Dst = '/data/adb/magisk/stub.apk';            Mode = '0644' }
        @{ Src = "$TempDir\assets\main.jar";                    Dst = '/data/adb/magisk/main.jar';            Mode = '0644' }
    )
    foreach ($item in $BinMap) {
        if (-not (Test-Path $item.Src)) {
            throw "Magisk APK 缺少必要组件: $($item.Src)"
        }
    }

    Write-Output '=== [3/6] 初始化 /data/adb/magisk 环境 ==='
    $RemoteBin = '/data/adb/magisk'
    Invoke-Adb shell "mkdir -p $RemoteBin"
    foreach ($item in $BinMap) {
        Invoke-Adb push $item.Src $item.Dst | Out-Null
        Invoke-Adb shell "chmod $($item.Mode) $($item.Dst)"
    }
    Invoke-Adb shell "chown -R 0:0 $RemoteBin; chmod 0755 $RemoteBin; chcon -R u:object_r:system_file:s0 $RemoteBin"

    Write-Output '=== [4/6] 安装 lx04_debloat 无侵入模块 ==='
    $ModProp = Join-Path $RootDir 'magisk-module\lx04_debloat\module.prop'
    $RemoteMod = '/data/adb/modules/lx04_debloat'
    Invoke-Adb shell "mkdir -p $RemoteMod/system/app/MicoVoip $RemoteMod/system/priv-app/MicoRomUpdate"
    Invoke-Adb push $ModProp "$RemoteMod/module.prop" | Out-Null
    Invoke-Adb shell "touch $RemoteMod/system/app/MicoVoip/.replace $RemoteMod/system/priv-app/MicoRomUpdate/.replace; chown -R 0:0 $RemoteMod; find $RemoteMod -type d -exec chmod 0755 {} +; find $RemoteMod -type f -exec chmod 0644 {} +"

    Write-Output '=== [5/6] 停用 10 个冗余系统包 ==='
    $Pkgs = @(
        'com.xiaomi.mico.romupdate', 'com.xiaomi.micovoip', 'com.sohu.inputmethod.sogou.tv',
        'tv.danmaku.bili', 'com.qiyi.video.speaker', 'com.gkid.gkidshow',
        'com.xiaomi.mitukid', 'com.xiaoxun.xun', 'com.xiaomi.mico.feedback', 'com.xiaomi.mico.gallery'
    )
    foreach ($p in $Pkgs) {
        Invoke-Adb shell "pm disable-user --user 0 $p" | Out-Null
    }

    Write-Output '=== [6/6] 重启并核对核心服务 ==='
    Invoke-Adb reboot
    Start-Sleep -Seconds 15
    for ($i = 0; $i -lt 40; $i++) {
        $out = Invoke-Adb devices 2>$null
        if ($out | Select-String -Pattern '\sdevice$') { break }
        Start-Sleep -Seconds 3
    }
    for ($i = 0; $i -lt 30; $i++) {
        $bc = (Invoke-Adb shell 'getprop sys.boot_completed' 2>$null) -join ''
        if ($bc.Trim() -eq '1') { break }
        Start-Sleep -Seconds 2
    }
    Start-Sleep -Seconds 8
    Write-Output '--- 内存占用 ---'
    Invoke-Adb shell 'free -h'
    Write-Output '--- 常驻冗余进程检查（应为空）---'
    Invoke-Adb shell 'echo "pids=[$(pidof com.xiaomi.micovoip com.xiaomi.mico.romupdate 2>/dev/null)]"'
    Write-Output '--- 核心服务保留检查 ---'
    Invoke-Adb shell 'for s in com.xiaomi.micolauncher com.xiaomi.smarthome com.xiaomi.mico.mqtt.service.application com.android.bluetooth MiVpmService; do echo "$s => pid=$(pidof $s 2>/dev/null)"; done'
}
finally {
    if (Test-Path $TempDir) { Remove-Item -Recurse -Force $TempDir }
}
