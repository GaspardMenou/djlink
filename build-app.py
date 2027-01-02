#!/usr/bin/env python3
"""Build a macOS app with WebKit, the network engine and its Java runtime."""
from pathlib import Path
import argparse
import hashlib
import os
import plistlib
import platform
import shutil
import subprocess
import sys
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--archive', action='store_true', help='Create and verify a portable macOS ZIP')
args = parser.parse_args()
ROOT = Path(__file__).resolve().parent
subprocess.run([sys.executable, str(ROOT / 'build.py')], check=True)
APP = ROOT / 'target/DJ Link.app/Contents'
(APP / 'MacOS').mkdir(parents=True, exist_ok=True)
resources = APP / 'Resources'
resources.mkdir(exist_ok=True)
java_home = Path(os.environ.get('JAVA_HOME') or subprocess.check_output(['/usr/libexec/java_home'], text=True).strip())
runtime = resources / 'runtime'
if runtime.exists() and 'jdk.crypto.ec' not in (runtime / 'release').read_text():
    shutil.rmtree(runtime)
if not runtime.exists():
    subprocess.run([str(java_home / 'bin/jlink'), '--add-modules',
                    'java.base,java.desktop,java.logging,java.sql,java.naming,java.net.http,jdk.httpserver,jdk.unsupported,jdk.crypto.ec',
                    '--strip-debug', '--no-header-files', '--no-man-pages', '--output', str(runtime)], check=True)
shutil.copyfile(ROOT / 'target/djlink-1.1.0.jar', resources / 'djlink.jar')
shutil.copyfile(ROOT / 'assets/DJLink.icns', resources / 'DJLink.icns')
for name in ('README.md', 'THIRD_PARTY.md'):
    shutil.copyfile(ROOT / name, resources / name)
(resources / 'docs').mkdir(exist_ok=True)
for doc in (ROOT / 'docs').glob('*.md'):
    shutil.copyfile(doc, resources / 'docs' / doc.name)
if (ROOT / 'LICENSE').exists(): shutil.copyfile(ROOT / 'LICENSE', resources / 'LICENSE')
subprocess.run(['xcrun', 'swiftc', '-swift-version', '6', '-default-isolation', 'MainActor',
                '-target', f'{platform.machine()}-apple-macosx13.0', '-module-cache-path', str(ROOT / '.tools/swift-cache'), '-O',
                str(ROOT / 'macos/DJLink.swift'), '-o', str(APP / 'MacOS/DJLink')], check=True)
with (APP / 'Info.plist').open('wb') as out:
    plistlib.dump({'CFBundleName':'DJ Link', 'CFBundleDisplayName':'DJ Link',
                  'CFBundleExecutable':'DJLink', 'CFBundleIdentifier':'local.djlink.monitor',
                  'CFBundleIconFile':'DJLink.icns',
                  'CFBundleVersion':'6', 'CFBundleShortVersionString':'1.1.0',
                  'CFBundlePackageType':'APPL', 'LSMinimumSystemVersion':'13.0', 'NSHighResolutionCapable':True,
                  'NSLocalNetworkUsageDescription':'Détecter les XDJ-AZ, CDJ-3000 et CDJ-3000X et recevoir leurs états PRO DJ LINK.',
                  'NSAppTransportSecurity':{'NSAllowsLocalNetworking':True}}, out)
print('Application prête :', APP.parent)

if args.archive:
    arch = platform.machine()
    archive = ROOT / 'target' / f'DJLink-macOS-{arch}-beta6.zip'
    # Sign a clean copy. Finder metadata on a local .app can invalidate codesign.
    with tempfile.TemporaryDirectory() as temporary:
        work = Path(temporary)
        packaged = work / archive.name
        staged = work / APP.parent.name
        subprocess.run(['ditto', '--norsrc', '--noextattr', '--noacl', str(APP.parent), str(staged)], check=True)
        subprocess.run(['codesign', '--force', '--sign', '-', str(staged)], check=True)
        subprocess.run(['ditto', '-c', '-k', '--keepParent', str(staged), str(packaged)], check=True)
        subprocess.run(['ditto', '-x', '-k', str(packaged), str(work / 'verify')], check=True)
        extracted = work / 'verify' / APP.parent.name
        subprocess.run(['codesign', '--verify', '--strict', str(extracted)], check=True)
        contents = extracted / 'Contents'
        java = contents / 'Resources/runtime/bin/java'
        for binary in (contents / 'MacOS/DJLink', java):
            subprocess.run(['lipo', str(binary), '-verify_arch', arch], check=True)
        subprocess.run([str(java), '-version'], check=True)
        if (contents / 'Resources/djlink.jar').read_bytes() != (ROOT / 'target/djlink-1.1.0.jar').read_bytes():
            raise RuntimeError('Le moteur extrait du ZIP diffère du JAR compilé.')
        shutil.move(packaged, archive)
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    archive.with_suffix('.zip.sha256').write_text(f'{digest}  {archive.name}\n', encoding='ascii')
    print('Archive vérifiée :', archive)
