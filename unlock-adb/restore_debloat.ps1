param(
    [switch]$RemoveModule,
    [string]$Adb = 'adb',
    [string]$Serial = ''
)

$ErrorActionPreference = 'Stop'
$AdbArgs = @()
if ($Serial) { $AdbArgs += @('-s', $Serial) }
function Invoke-Adb { & $Adb @AdbArgs @args }

$Pkgs = @(
    'com.xiaomi.mico.romupdate', 'com.xiaomi.micovoip', 'com.sohu.inputmethod.sogou.tv',
    'tv.danmaku.bili', 'com.qiyi.video.speaker', 'com.gkid.gkidshow',
    'com.xiaomi.mitukid', 'com.xiaoxun.xun', 'com.xiaomi.mico.feedback', 'com.xiaomi.mico.gallery'
)
foreach ($p in $Pkgs) {
    Invoke-Adb shell "pm enable $p" | Out-Null
}
if ($RemoveModule) {
    Invoke-Adb shell 'rm -rf /data/adb/modules/lx04_debloat'
    Write-Output '已移除 lx04_debloat 模块，请重启音箱生效。'
} else {
    Write-Output '已重新启用 10 个系统包。如需移除 Magisk 屏蔽模块，请加 -RemoveModule。'
}
