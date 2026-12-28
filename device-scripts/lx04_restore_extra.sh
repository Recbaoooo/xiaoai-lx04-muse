#!/system/bin/sh
# One-click rollback for lx04_debloat_extra.sh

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
    pm enable "$p"
done
echo "DONE_RESTORE_EXTRA"
