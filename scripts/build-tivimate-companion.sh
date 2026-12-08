#!/usr/bin/env bash
# Requires JDK 17 and Android SDK platform/build-tools selected below. No TV connection.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK}"
: "${TIVIMATE_SIGNING_DIR:?Set TIVIMATE_SIGNING_DIR to a private persistent directory outside the repository}"
BUILD="$(mktemp -d)"
trap 'rm -rf "$BUILD"' EXIT
OUTPUT="${TIVIMATE_APK_OUTPUT:-$ROOT/assets/launchers/shield-tivimate.apk}"
TOOLS="$ANDROID_HOME/build-tools/${ANDROID_BUILD_TOOLS:-36.0.0}"
JAR="$ANDROID_HOME/platforms/android-${ANDROID_PLATFORM:-37.0}/android.jar"
mkdir -p "$BUILD/classes" "$BUILD/gen" "$BUILD/dex" "$BUILD/test" "$TIVIMATE_SIGNING_DIR"
chmod 700 "$TIVIMATE_SIGNING_DIR"
javac -d "$BUILD/test" "$ROOT/tivimate-companion/src/org/shieldcontroller/tivimate/TextFilter.java" "$ROOT/tivimate-companion/tests/TextFilterTest.java"
java -cp "$BUILD/test" TextFilterTest
javac -d "$BUILD/test" "$ROOT/tivimate-companion/src/org/shieldcontroller/tivimate/JournalCursor.java" "$ROOT/tivimate-companion/tests/JournalCursorTest.java"
java -cp "$BUILD/test" JournalCursorTest
"$TOOLS/aapt" package -f -m -M "$ROOT/tivimate-companion/AndroidManifest.xml" -S "$ROOT/tivimate-companion/res" -I "$JAR" -J "$BUILD/gen" -F "$BUILD/unsigned.apk"
find "$ROOT/tivimate-companion/src" "$BUILD/gen" -name '*.java' > "$BUILD/sources"
javac -source 8 -target 8 -Xlint:-options -classpath "$JAR" -d "$BUILD/classes" @"$BUILD/sources"
find "$BUILD/classes" -name '*.class' > "$BUILD/classes.list"
"$TOOLS/d8" --lib "$JAR" --min-api 26 --output "$BUILD/dex" @"$BUILD/classes.list"
(cd "$BUILD/dex" && "$TOOLS/aapt" add "$BUILD/unsigned.apk" classes.dex)
"$TOOLS/zipalign" -p -f 4 "$BUILD/unsigned.apk" "$BUILD/aligned.apk"
if [[ ! -f "$TIVIMATE_SIGNING_DIR/tivimate.jks" ]]; then
    if [[ ! -f "$TIVIMATE_SIGNING_DIR/password" ]]; then
        umask 077
        head -c 48 /dev/urandom | base64 > "$TIVIMATE_SIGNING_DIR/password"
    fi
    keytool -genkeypair -keystore "$TIVIMATE_SIGNING_DIR/tivimate.jks" -storepass:file "$TIVIMATE_SIGNING_DIR/password" \
      -keypass:file "$TIVIMATE_SIGNING_DIR/password" -alias tivimate -keyalg RSA -keysize 3072 -validity 10000 \
      -dname 'CN=Shield Controller TiviMate' >/dev/null 2>&1
fi
"$TOOLS/apksigner" sign --v4-signing-enabled false --ks "$TIVIMATE_SIGNING_DIR/tivimate.jks" --ks-key-alias tivimate \
    --ks-pass "file:$TIVIMATE_SIGNING_DIR/password" \
    --out "$OUTPUT" "$BUILD/aligned.apk"
"$TOOLS/apksigner" verify --verbose "$OUTPUT"
sha256sum "$OUTPUT"
