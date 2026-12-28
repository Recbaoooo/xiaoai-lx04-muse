#!/system/bin/sh
# Extra reversible debloat for XiaoAI LX04 (mi_lx04)
# Keeps Android core, XiaoAi, MiHome, Mesh gateway, MQTT, Bluetooth, Settings, WebView, Magisk, LX04 panel.

PKGS="
com.mediatek.duraspeed
com.mediatek.dataprotection
com.mediatek.engineermode
com.android.location.fused
com.android.backupconfirm
com.android.sharedstoragebackup
com.android.wallpaperbackup
com.android.wallpapercropper
com.android.managedprovisioning
com.android.provision
com.xiaomi.mico.provision
com.android.companiondevicemanager
com.android.htmlviewer
com.android.vpndialogs
com.android.statementservice
com.android.storagemanager
com.android.documentsui
com.android.providers.downloads.ui
"

for p in $PKGS; do
    pm disable-user --user 0 "$p"
done

setprop persist.duraspeed.app.on 0
appops set com.lx04.homelabpanel SYSTEM_ALERT_WINDOW allow
dumpsys deviceidle whitelist +com.lx04.homelabpanel
echo "DONE_DEBLOAT_EXTRA"
