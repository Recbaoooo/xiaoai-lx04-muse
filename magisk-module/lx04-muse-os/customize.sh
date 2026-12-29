SKIPUNZIP=0

ui_print "****************************************"
ui_print "  XiaoAI LX04 Muse OS (Systemless)"
ui_print "  Preserves XiaoAi, MiHome & MiVpmService"
ui_print "****************************************"

# Systemless .replace masks for non-essential /system and /vendor bloatware
BLOAT_DIRS="
system/app/MicoVoip
system/priv-app/MicoRomUpdate
system/app/MiGallery
system/app/MicoFeedback
system/app/mitukid
system/app/SogouIME
system/vendor/app/bilibili
system/vendor/app/gkid
system/vendor/app/iQIYISDK
system/vendor/app/xiaoxun
"

for d in $BLOAT_DIRS; do
  mkdir -p "$MODPATH/$d"
  touch "$MODPATH/$d/.replace"
done

# Disable legacy standalone debloat module so it does not overlap with lx04_muse_os
if [ -d /data/adb/modules/lx04_debloat ]; then
  touch /data/adb/modules/lx04_debloat/disable
  ui_print "- Disabled legacy lx04_debloat module"
fi

set_perm_recursive "$MODPATH" 0 0 0755 0644
set_perm "$MODPATH/service.sh" 0 0 0755
ui_print "- Masked bloatware dirs and installed LX04Panel as system app"
