#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
BUILD="$DIR/build"
ANDROID_JAR="${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}"
KEYSTORE="$DIR/debug.keystore"
DEFAULT_SERVER=""
RELEASE_MODE=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --server)
      DEFAULT_SERVER="$2"
      shift 2
      ;;
    --keystore)
      KEYSTORE="$2"
      shift 2
      ;;
    --release)
      RELEASE_MODE=1
      shift
      ;;
    --android-jar)
      ANDROID_JAR="$2"
      shift 2
      ;;
    *)
      echo "Unknown argument: $1" >&2
      echo "Usage: $0 [--server http://IP:8088] [--keystore path/to.keystore] [--release] [--android-jar path/to/android.jar]" >&2
      exit 1
      ;;
  esac
done

for tool in aapt javac dalvik-exchange zipalign apksigner keytool; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "[错误] 缺少编译工具: $tool" >&2
    echo "Ubuntu 安装命令: sudo apt-get install -y openjdk-17-jdk aapt zipalign apksigner dalvik-exchange android-sdk-platform-23" >&2
    exit 1
  fi
done
if [ ! -f "$ANDROID_JAR" ]; then
  echo "[错误] 未找到 android.jar: $ANDROID_JAR" >&2
  echo "Ubuntu 安装命令: sudo apt-get install -y android-sdk-platform-23" >&2
  exit 1
fi

ESCAPED_SERVER="${DEFAULT_SERVER//\\/\\\\}"
ESCAPED_SERVER="${ESCAPED_SERVER//\"/\\\"}"

rm -rf "$BUILD"
mkdir -p "$BUILD/gen/com/lx04/homelabpanel" "$BUILD/obj" "$BUILD/apk"

cat > "$BUILD/gen/com/lx04/homelabpanel/BuildDefaults.java" <<EOF
package com.lx04.homelabpanel;

final class BuildDefaults {
    static final String DEFAULT_SERVER_URL = "${ESCAPED_SERVER}";
    private BuildDefaults() {}
}
EOF

echo "[1/5] Generating R.java..."
aapt package -f -m \
  -J "$BUILD/gen" \
  -M "$DIR/AndroidManifest.xml" \
  -S "$DIR/res" \
  -I "$ANDROID_JAR"

echo "[2/5] Compiling Java (release 8)..."
javac --release 8 \
  -classpath "$ANDROID_JAR" \
  -d "$BUILD/obj" \
  "$BUILD/gen/com/lx04/homelabpanel/"*.java \
  "$DIR/src/com/lx04/homelabpanel/"*.java

echo "[3/5] Converting bytecode to DEX..."
dalvik-exchange --dex --output="$BUILD/apk/classes.dex" "$BUILD/obj"

echo "[4/5] Packaging APK..."
aapt package -f \
  -M "$DIR/AndroidManifest.xml" \
  -S "$DIR/res" \
  -I "$ANDROID_JAR" \
  -F "$BUILD/unsigned.apk" \
  "$BUILD/apk"

zipalign -f 4 "$BUILD/unsigned.apk" "$BUILD/aligned.apk"

KS_PASS="${KEYSTORE_PASS:-android}"
KEY_PASS_VAL="${KEY_PASS:-$KS_PASS}"
KEY_ALIAS="${KEY_ALIAS:-lx04debug}"

if [ "$RELEASE_MODE" -eq 1 ]; then
  if [ ! -f "$KEYSTORE" ] || [ -z "${KEYSTORE_PASS:-}" ]; then
    echo "[错误] --release 模式必须提供已存在的 --keystore 与 KEYSTORE_PASS 环境变量（禁止自动生成临时 debug 密钥）" >&2
    exit 1
  fi
elif [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KS_PASS" -keypass "$KEY_PASS_VAL" \
    -dname "CN=LX04 Muse Panel,O=OpenSource,C=CN"
fi

echo "[5/5] Signing APK..."
apksigner sign \
  --ks "$KEYSTORE" \
  --ks-pass "pass:$KS_PASS" \
  --key-pass "pass:$KEY_PASS_VAL" \
  --ks-key-alias "$KEY_ALIAS" \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --out "$BUILD/lx04-panel.apk" \
  "$BUILD/aligned.apk"

apksigner verify "$BUILD/lx04-panel.apk"
ls -lh "$BUILD/lx04-panel.apk"
