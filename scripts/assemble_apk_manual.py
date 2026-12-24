#!/usr/bin/env python3
"""Manual debug APK assembly (Gradle daemon TCP is blocked in this VM).
Uses aapt2 + kotlinc + d8 + zipalign + apksigner from the Android SDK.
Inputs: ~/Android/deps.txt (resolved AAR/JAR closure), Rust .so already built,
gen/android app sources/resources. Output: debug-signed APK (stripped .so).
"""
import os
import re
import shutil
import subprocess
import zipfile
from pathlib import Path
import xml.etree.ElementTree as ET

HOME = Path.home()
REPO = HOME / 'workspace/Tu-Dien-Offline'
SDK = HOME / 'Android/Sdk'
BT = SDK / 'build-tools/37.0.0'
ANDROID_JAR = SDK / 'platforms/android-37/android.jar'
WORK = HOME / 'Android/apk-work'
LOCAL = HOME / 'Android/local-maven'
APP = REPO / 'src-tauri/gen/android/app'
PKG = 'vn.local.tu_dien_offline'
VERSION_NAME = '0.5.2'
VERSION_CODE = '5002'

env = dict(os.environ)
env['JAVA_HOME'] = str(HOME / 'Android/jdk-17')
env['PATH'] = f"{HOME}/Android/jdk-17/bin:{HOME}/Android/kotlinc/bin:" + env['PATH']
env.pop('JAVA_TOOL_OPTIONS', None)


def run(cmd, **kw):
    print('+', ' '.join(str(c) for c in cmd)[:300], flush=True)
    r = subprocess.run([str(c) for c in cmd], env=env, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        print(r.stdout[-4000:])
        print(r.stderr[-4000:])
        raise SystemExit(f'FAILED: {cmd[0]} exit {r.returncode}')
    return r


tp = APP / 'tauri.properties'
if tp.exists():
    for line in tp.read_text().splitlines():
        if line.startswith('tauri.android.versionCode='):
            VERSION_CODE = line.split('=', 1)[1].strip()
        if line.startswith('tauri.android.versionName='):
            VERSION_NAME = line.split('=', 1)[1].strip()
print('version', VERSION_NAME, VERSION_CODE)

shutil.rmtree(WORK, ignore_errors=True)
(WORK / 'aar').mkdir(parents=True)
(WORK / 'res-compiled').mkdir()
(WORK / 'gen').mkdir()
(WORK / 'classes').mkdir()
(WORK / 'dex').mkdir()

deps = []
for line in (HOME / 'Android/deps.txt').read_text().splitlines():
    g, a, v, kind = line.split(':')
    if kind == 'MISSING':
        continue
    deps.append((g, a, v, kind))

aar_dirs = []
jar_files = []
lib_packages = []
for g, a, v, kind in deps:
    f = LOCAL / g.replace('.', '/') / a / v / f'{a}-{v}.{kind}'
    if kind == 'jar':
        jar_files.append(f)
    else:
        d = WORK / 'aar' / f'{a}-{v}'
        d.mkdir(parents=True)
        with zipfile.ZipFile(f) as z:
            z.extractall(d)
        aar_dirs.append((g, a, v, d))
        man = d / 'AndroidManifest.xml'
        if man.exists():
            m = re.search(r'package="([^"]+)"', man.read_text(errors='ignore'))
            if m:
                lib_packages.append(m.group(1))
        if (d / 'classes.jar').exists():
            jar_files.append(d / 'classes.jar')
        for extra in sorted(d.glob('libs/*.jar')):
            jar_files.append(extra)

reg = next((HOME / '.cargo/registry/src').glob('*/tauri-2.13.1'))
dialog = next((HOME / '.cargo/registry/src').glob('*/tauri-plugin-dialog-2.9.0'))
lib_packages += ['app.tauri', 'app.tauri.dialog']

flats = []
res_dirs = [(APP / 'src/main/res', 'app')]
for g, a, v, d in aar_dirs:
    if (d / 'res').exists() and any((d / 'res').iterdir()):
        res_dirs.append((d / 'res', f'{a}-{v}'))
for res, name in res_dirs:
    out = WORK / 'res-compiled' / f'{name}.zip'
    run([BT / 'aapt2', 'compile', '--dir', res, '-o', out])
    flats.append(out)

manifest = (APP / 'src/main/AndroidManifest.xml').read_text()
manifest = manifest.replace('${usesCleartextTraffic}', 'true')
manifest = manifest.replace('${applicationId}', PKG)
manifest = manifest.replace('<manifest ', f'<manifest package="{PKG}" xmlns:tools="http://schemas.android.com/tools" ')

ET.register_namespace('android', 'http://schemas.android.com/apk/res/android')
ET.register_namespace('tools', 'http://schemas.android.com/tools')
ANDROID_NS = '{http://schemas.android.com/apk/res/android}'
extra_components = []
initializers = []
for g, a, v, d in aar_dirs:
    man = d / 'AndroidManifest.xml'
    if not man.exists():
        continue
    try:
        root = ET.parse(man).getroot()
    except Exception:
        continue
    app_el = root.find('application')
    if app_el is None:
        continue
    for child in app_el:
        if child.tag == 'provider' and child.get(f'{ANDROID_NS}name') == 'androidx.startup.InitializationProvider':
            for md in child.findall('meta-data'):
                initializers.append(md.get(f'{ANDROID_NS}name'))
            continue
        if child.tag in ('activity', 'provider', 'service', 'receiver'):
            extra_components.append(ET.tostring(child, encoding='unicode'))
init_meta = ''.join(
    f'<meta-data android:name="{n}" android:value="androidx.startup" />'
    for n in sorted(set(initializers)) if n)
extra_components.append(
    f'<provider android:name="androidx.startup.InitializationProvider" '
    f'android:authorities="{PKG}.androidx-startup" android:exported="false">{init_meta}</provider>')
seen_names = set(re.findall(r'android:name="([^"]+)"', manifest))
uniq = []
for comp in extra_components:
    m = re.search(r'android:name="([^"]+)"', comp)
    name = m.group(1) if m else comp[:50]
    if name in seen_names:
        continue
    seen_names.add(name)
    uniq.append(comp.replace('${applicationId}', PKG))
print('library manifest components:', len(uniq), 'initializers:', sorted(set(initializers)))
manifest = manifest.replace('</application>', '\n'.join(uniq) + '\n</application>')
(WORK / 'AndroidManifest.xml').write_text(manifest)

extra_pkgs = ':'.join(sorted(set(lib_packages)))
link_cmd = [BT / 'aapt2', 'link', '-o', WORK / 'base.apk',
            '-I', ANDROID_JAR,
            '--manifest', WORK / 'AndroidManifest.xml',
            '--java', WORK / 'gen',
            '--extra-packages', extra_pkgs,
            '--min-sdk-version', '24',
            '--target-sdk-version', '37',
            '--version-code', VERSION_CODE,
            '--version-name', VERSION_NAME,
            '--auto-add-overlay',
            '-A', APP / 'src/main/assets',
            ]
for flat in reversed(flats):  # libs first, app last (overlay: last wins)
    link_cmd += ['-R', flat]
run(link_cmd)

r_sources = [str(p) for p in (WORK / 'gen').rglob('R.java')]
print('R.java files:', len(r_sources))
buildconfig = WORK / 'gen' / 'vn/local/tu_dien_offline/BuildConfig.java'
buildconfig.parent.mkdir(parents=True, exist_ok=True)
buildconfig.write_text(f'''package {PKG};
public final class BuildConfig {{
  public static final boolean DEBUG = true;
  public static final String APPLICATION_ID = "{PKG}";
  public static final String BUILD_TYPE = "debug";
  public static final int VERSION_CODE = {VERSION_CODE};
  public static final String VERSION_NAME = "{VERSION_NAME}";
}}
''')
for pkg, ns in [('app.tauri', 'app/tauri'), ('app.tauri.dialog', 'app/tauri/dialog')]:
    bc = WORK / 'gen' / ns / 'BuildConfig.java'
    bc.parent.mkdir(parents=True, exist_ok=True)
    bc.write_text(f'''package {pkg};
public final class BuildConfig {{
  public static final boolean DEBUG = true;
  public static final String LIBRARY_PACKAGE_NAME = "{pkg}";
  public static final String BUILD_TYPE = "debug";
}}
''')
    r_sources.append(str(bc))
r_sources.append(str(buildconfig))

cp = ':'.join(str(j) for j in jar_files)
run([HOME / 'Android/jdk-17/bin/javac', '-source', '8', '-target', '8',
     '-cp', f'{ANDROID_JAR}:{cp}', '-d', WORK / 'classes'] + r_sources)

kt_sources = []
kt_sources += [str(p) for p in (APP / 'src/main/java').rglob('*.kt')]
kt_sources += [str(p) for p in (reg / 'mobile/android/src/main/java').rglob('*.kt')]
kt_sources += [str(p) for p in (dialog / 'android/src/main/java').rglob('*.kt')]
print('kotlin sources:', len(kt_sources))
run([HOME / 'Android/kotlinc/bin/kotlinc', '-jvm-target', '1.8',
     '-cp', f'{ANDROID_JAR}:{cp}:{WORK}/classes',
     '-d', WORK / 'classes'] + kt_sources)

run([HOME / 'Android/jdk-17/bin/jar', 'cf', WORK / 'app-classes.jar', '-C', WORK / 'classes', '.'])
dex_inputs = [str(WORK / 'app-classes.jar')] + [str(j) for j in jar_files]
run([BT / 'd8', '--min-api', '24', '--lib', ANDROID_JAR,
     '--output', WORK / 'dex'] + dex_inputs)
dex_files = sorted((WORK / 'dex').glob('classes*.dex'))
print('dex files:', [d.name for d in dex_files])

so_src = REPO / 'src-tauri/target/aarch64-linux-android/debug/libtu_dien_offline_lib.so'
assert so_src.exists(), so_src
so = WORK / 'libtu_dien_offline_lib.so'
shutil.copy(so_src, so)
run([HOME / 'Android/Sdk/ndk/27.3.13750724/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-strip',
     '--strip-all', so])
print('stripped .so bytes:', so.stat().st_size)
# Máy Android mới dùng page-size 16K: segment LOAD phải align >= 16384,
# nếu không System.loadLibrary sẽ UnsatisfiedLinkError và app văng khi mở.
# Build .so với: RUSTFLAGS='-C link-arg=-Wl,-z,max-page-size=16384 -C link-arg=-Wl,-z,common-page-size=16384'
readelf = HOME / 'Android/Sdk/ndk/27.3.13750724/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-readelf'
out = run([readelf, '-lW', so]).stdout
aligns = [int(m, 16) for m in re.findall(r'LOAD .* (0x[0-9a-f]+)\s*$', out, re.M)]
print('LOAD aligns:', [hex(a) for a in aligns])
assert aligns and min(aligns) >= 16384, f'.so chua align 16K: {aligns}'

unsigned = WORK / 'unsigned.apk'
shutil.copy(WORK / 'base.apk', unsigned)
with zipfile.ZipFile(unsigned, 'a', zipfile.ZIP_DEFLATED) as z:
    for d in dex_files:
        z.write(d, d.name)
    z.write(so, 'lib/arm64-v8a/libtu_dien_offline_lib.so', compress_type=zipfile.ZIP_STORED)
    for g, a, v, d in aar_dirs:
        assets = d / 'assets'
        if assets.exists():
            for f in assets.rglob('*'):
                if f.is_file():
                    z.write(f, 'assets/' + str(f.relative_to(assets)))
        jni = d / 'jni'
        if jni.exists():
            for f in jni.rglob('*.so'):
                rel = f.relative_to(jni)
                if str(rel).startswith('arm64-v8a'):
                    z.write(f, 'lib/' + str(rel), compress_type=zipfile.ZIP_STORED)

aligned = WORK / 'aligned.apk'
run([BT / 'zipalign', '-f', '-p', '4', unsigned, aligned])

keystore = HOME / '.android/debug.keystore'
if not keystore.exists():
    keystore.parent.mkdir(parents=True, exist_ok=True)
    run([HOME / 'Android/jdk-17/bin/keytool', '-genkeypair', '-v',
         '-keystore', keystore, '-storepass', 'android', '-keypass', 'android',
         '-alias', 'androiddebugkey', '-keyalg', 'RSA', '-keysize', '2048',
         '-validity', '10000', '-dname', 'CN=Android Debug,O=Android,C=US'])
signed = WORK / 'app-debug.apk'
run([BT / 'apksigner', 'sign', '--ks', keystore, '--ks-pass', 'pass:android',
     '--key-pass', 'pass:android', '--ks-key-alias', 'androiddebugkey',
     '--out', signed, aligned])
run([BT / 'apksigner', 'verify', '--verbose', signed])
print('APK:', signed, signed.stat().st_size)
