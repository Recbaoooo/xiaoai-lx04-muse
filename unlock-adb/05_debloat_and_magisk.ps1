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

$TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("lx04_magisk_" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $TempDir | Out-Null

try {
    Write-Output '=== [1/5] 解压 Magisk APK ==='
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($MagiskApk, $TempDir)

    Write-Output '=== [2/5] 初始化 /data/adb/magisk 环境 ==='
    $RemoteBin = '/data/adb/magisk'
    Invoke-Adb shell "mkdir -p $RemoteBin"
    $BinMap = @(
        @{ Src = "$TempDir\lib\armeabi-v7a\libbusybox.so";      Dst = "$RemoteBin/busybox";             Mode = '0755' }
        @{ Src = "$TempDir\lib\armeabi-v7a\libmagisk32.so";     Dst = "$RemoteBin/magisk32";            Mode = '0755' }
        @{ Src = "$TempDir\lib\armeabi-v7a\libmagiskboot.so";   Dst = "$RemoteBin/magiskboot";          Mode = '0755' }
        @{ Src = "$TempDir\lib\armeabi-v7a\libmagiskinit.so";   Dst = "$RemoteBin/magiskinit";          Mode = '0755' }
        @{ Src = "$TempDir\lib\armeabi-v7a\libmagiskpolicy.so"; Dst = "$RemoteBin/magiskpolicy";        Mode = '0755' }
        @{ Src = "$TempDir\assets\util_functions.sh";           Dst = "$RemoteBin/util_functions.sh";   Mode = '0755' }
        @{ Src = "$TempDir\assets\boot_patch.sh";               Dst = "$RemoteBin/boot_patch.sh";       Mode = '0755' }
        @{ Src = "$TempDir\assets\addon.d.sh";                  Dst = "$RemoteBin/addon.d.sh";          Mode = '0755' }
        @{ Src = "$TempDir\assets\uninstaller.sh";              Dst = "$RemoteBin/uninstaller.sh";      Mode = '0755' }
        @{ Src = "$TempDir\assets\module_installer.sh";         Dst = "$RemoteBin/module_installer.sh"; Mode = '0755' }
        @{ Src = "$TempDir\assets\bootctl";                     Dst = "$RemoteBin/bootctl";             Mode = '0755' }
        @{ Src = "$TempDir\assets\stub.apk";                    Dst = "$RemoteBin/stub.apk";            Mode = '0644' }
        @{ Src = "$TempDir\assets\main.jar";                    Dst = "$RemoteBin/main.jar";            Mode = '0644' }
    )
    foreach ($item in $BinMap) {
        Invoke-Adb push $item.Src $item.Dst | Out-Null
        Invoke-Adb shell "chmod $($item.Mode) $($item.Dst)"
    }
    Invoke-Adb shell "chown -R 0:0 $RemoteBin; chmod 0755 $RemoteBin; chcon -R u:object_r:system_file:s0 $RemoteBin"

    Write-Output '=== [3/5] 安装 lx04_debloat 无侵入模块 ==='
    $ModProp = Join-Path $RootDir 'magisk-module\lx04_debloat\module.prop'
    $RemoteMod = '/data/adb/modules/lx04_debloat'
    Invoke-Adb shell "mkdir -p $RemoteMod/system/app/MicoVoip $RemoteMod/system/priv-app/MicoRomUpdate"
    Invoke-Adb push $ModProp "$RemoteMod/module.prop" | Out-Null
    Invoke-Adb shell "touch $RemoteMod/system/app/MicoVoip/.replace $RemoteMod/system/priv-app/MicoRomUpdate/.replace; chown -R 0:0 $RemoteMod; find $RemoteMod -type d -exec chmod 0755 {} +; find $RemoteMod -type f -exec chmod 0644 {} +"

    Write-Output '=== [4/5] 停用 10 个冗余系统包 ==='
    $Pkgs = @(
        'com.xiaomi.mico.romupdate', 'com.xiaomi.micovoip', 'com.sohu.inputmethod.sogou.tv',
        'tv.danmaku.bili', 'com.qiyi.video.speaker', 'com.gkid.gkidshow',
        'com.xiaomi.mitukid', 'com.xiaoxun.xun', 'com.xiaomi.mico.feedback', 'com.xiaomi.mico.gallery'
    )
    foreach ($p in $Pkgs) {
        Invoke-Adb shell "pm disable-user --user 0 $p" | Out-Null
    }

    Write-Output '=== [5/5] 重启并等待重连 ==='
    Invoke-Adb reboot
    Start-Sleep -Seconds 15
    for ($i = 0; $i -lt 40; $i++) {
        $out = Invoke-Adb devices 2>$null
        if ($out | Select-String -Pattern '\sdevice$') { break }
        Start-Sleep -Seconds 3
    }
    Start-Sleep -Seconds 10
    Invoke-Adb shell 'free -h'
}
finally {
    if (Test-Path $TempDir) { Remove-Item -Recurse -Force $TempDir }
}
