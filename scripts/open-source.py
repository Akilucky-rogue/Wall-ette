#!/usr/bin/env python3
"""Makes the open-source notices: assets/open-source/, and the website's copy.

  licences.json       each licence once: its name and its whole text
  packages.json       what's in the app, in the Android app, in the iPhone app
                      and on the website: name, licence, copyright, address
  google-android.txt  the notices Google packs inside its own Android libraries

Run it when scripts/check-open-source.mjs names something missing: after a new
package, or a new library in an Android or iPhone build. It reads the app's and
the website's real bundles (scripts/open-source-web.mjs), follows the Android
libraries the way Gradle does (the highest version asked for wins), and reads
the licences from the packages themselves. Never part of a build.

  npm ci && (cd site && npm ci)        it reads the installed packages
  python3 scripts/open-source.py       needs the internet, no other packages

An npm package without a row in NAMES stops it, so that each gets a plain name.
The iPhone's list is written below by hand: its packages have no index to read.
"""
import io
import json
import re
import subprocess
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets' / 'open-source'
APACHE_START, APACHE_END = 'TERMS AND CONDITIONS FOR USE', 'END OF TERMS AND CONDITIONS'


def fetch(url):
    return urllib.request.urlopen(url, timeout=60).read()


def flat(text):
    return re.sub(r'\s+', ' ', text).strip()


def unwrapped(text):
    """The same words without the line breaks of an 80-column file, which break up lines on a phone. Headings, rules and lists keep theirs."""
    out = []
    for paragraph in re.split(r'\n\s*\n', text.strip('\n')):
        lines = [line.strip() for line in paragraph.split('\n') if line.strip()]
        joined = ''
        for i, line in enumerate(lines):
            before = lines[i - 1] if i else ''
            run_on = len(before) >= 50 and not re.fullmatch(r'[-=*_ ]+', before) and not re.match(r'[-=*_]{4}|[*•-] |\(?[a-z0-9]{1,2}[.)] ', line)
            joined += (' ' if run_on else '\n' if i else '') + line
        out.append(joined)
    return '\n\n'.join(p for p in out if p) + '\n'


# ── The licences, each from a package that carries its standard text ──
def body(path, start):
    """A licence's text from its first standard words: the title and the copyright lines above it go."""
    text = (ROOT / path).read_text('utf-8')
    return re.sub(r'[ \t]+\n', '\n', text[text.index(start):]).strip() + '\n'


LICENCES = {
    'mit': ('MIT License', body('node_modules/react/LICENSE', 'Permission is hereby granted')),
    'apache-2.0': ('Apache License 2.0', body('node_modules/@capacitor-firebase/crashlytics/LICENSE', APACHE_START).split(APACHE_END)[0].rstrip() + f'\n\n{APACHE_END}\n'),
    'mpl-2.0': ('Mozilla Public License 2.0', body('node_modules/@capgo/native-purchases/LICENSE', 'Mozilla Public License Version 2.0')),
    'isc': ('ISC License', body('node_modules/idb/LICENSE', 'Permission to use, copy')),
    '0bsd': ('BSD Zero Clause License', body('node_modules/tslib/LICENSE.txt', 'Permission to use, copy')),
    'ofl-1.1': ('SIL Open Font License 1.1', body('node_modules/@fontsource-variable/inter/LICENSE', 'This Font Software is licensed')),
    'bsd-3-clause': ('BSD 3-Clause License', None),  # from Protocol Buffers, below
    'zlib': ('zlib License', None),  # from nanopb, below
}

# ── npm packages: a plain name for each (the first row that fits), and what its files don't say ──
NAMES = [
    (r'react|react-dom|scheduler|use-sync-external-store', 'React'),
    (r'firebase|@firebase/.+', 'Firebase JavaScript SDK'),
    (r'@capacitor/(core|android|ios)', 'Capacitor'),
    (r'@capacitor/(app|haptics|share|local-notifications)', 'Capacitor plugins: App, Haptics, Local Notifications and Share'),
    (r'@capacitor/(filesystem|synapse)', 'Capacitor Filesystem and Synapse'),
    (r'@capacitor-firebase/crashlytics', 'Capacitor Firebase Crashlytics'),
    (r'@aparajita/capacitor-biometric-auth', 'Capacitor Biometric Auth'),
    (r'@capawesome/capacitor-app-update', 'Capacitor App Update'),
    (r'@capgo/capacitor-social-login', 'Capacitor Social Login'),
    (r'@capgo/native-purchases', 'Capacitor Native Purchases'),
    (r'pdfjs-dist', 'PDF.js'),
    (r'xlsx', 'SheetJS Community Edition'),
    (r'qrcode', 'node-qrcode'),
    (r'dijkstrajs', 'dijkstrajs'),
    (r'idb', 'IndexedDB Promised (idb)'),
    (r'tslib', 'tslib'),
    (r'tailwindcss', 'Tailwind CSS'),
    (r'tailwind-merge', 'tailwind-merge'),
    (r'tw-animate-css', 'tw-animate-css'),
    (r'@fontsource-variable/inter', 'Inter, the typeface'),
    (r'@fontsource-variable/manrope', 'Manrope, the typeface'),
    (r'@radix-ui/.+', 'Radix UI'),
    (r'@tanstack/(react-)?store', 'TanStack Store'),
    (r'@tanstack/.+', 'TanStack Router, Start and Query'),
    (r'@floating-ui/.+', 'Floating UI'),
    (r'react-remove-scroll|aria-hidden|use-sidecar|use-callback-ref|react-style-singleton', 'react-remove-scroll and its parts'),
    (r'react-remove-scroll-bar', 'react-remove-scroll-bar'),
    (r'get-nonce', 'get-nonce'),
    (r'class-variance-authority', 'class-variance-authority'),
    (r'clsx', 'clsx'),
    (r'lucide-react', 'Lucide icons'),
    (r'seroval(-plugins)?', 'seroval'),
    (r'sonner', 'Sonner'),
    (r'zod', 'Zod'),
    (r'cookie-es', 'cookie-es'),
    (r'isbot', 'isbot'),
]
COPYRIGHT = {  # not in the package's licence file: from its code or its repository
    'firebase': 'Copyright 2017-2025 Google LLC',
    'pdfjs-dist': 'Copyright 2024 Mozilla Foundation',
    '@capgo/capacitor-social-login': 'Copyright Martin Donadieu (Capgo) and contributors',
    '@capgo/native-purchases': 'Copyright Martin Donadieu (Capgo) and contributors',
    'dijkstrajs': 'Copyright (C) 2008 Wyatt Baldwin <self@wyattbaldwin.com>. All rights reserved',
    '@fontsource-variable/inter': 'Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)',
    'react-remove-scroll-bar': 'Copyright (c) 2025 Anton Korzunov <thekashey@gmail.com>',
    'lucide-react': 'Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2026 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2026.',
}
LICENCE = {'@capacitor/synapse': 'mit'}  # its licence file's, where package.json names another
ADDRESS = {'react-remove-scroll and its parts': 'https://github.com/theKashey/react-remove-scroll'}
SPDX = {'MIT': 'mit', 'Apache-2.0': 'apache-2.0', 'MPL-2.0': 'mpl-2.0', 'ISC': 'isc', '0BSD': '0bsd', 'OFL-1.1': 'ofl-1.1'}


def name_of(package):
    for pattern, name in NAMES:
        if re.fullmatch(pattern, package):
            return name
    sys.exit(f'open-source.py: give {package} a name in NAMES')


def npm(packages, base=''):
    found = {}
    for package in packages:
        folder = ROOT / base / 'node_modules' / package
        info = json.loads((folder / 'package.json').read_text('utf-8'))
        licence = LICENCE.get(package) or SPDX.get(info.get('license')) or sys.exit(f'open-source.py: {package} is under {info.get("license")}')
        text = next((f.read_text('utf-8', 'replace') for f in sorted(folder.iterdir()) if re.match(r'licen[sc]e', f.name, re.I)), '')
        family = 'firebase' if package.startswith('@firebase/') else package
        line = re.search(r'copyright\s*(\(c\)|©|\d{4}).*', text, re.I)
        if family not in COPYRIGHT and (licence in ('apache-2.0', 'mpl-2.0') and package not in ('xlsx', '@capacitor-firebase/crashlytics', 'class-variance-authority') or not line):
            sys.exit(f'open-source.py: give {package} its notice in COPYRIGHT')
        if family not in COPYRIGHT and licence == 'apache-2.0':
            line = re.search(r'copyright\s*(\(c\)\s*)?\d{4}.*', text, re.I)
        notice = COPYRIGHT.get(family) or flat(line.group(0))
        repo = info.get('repository') or {}
        repo = repo if isinstance(repo, str) else repo.get('url', '')
        url = re.sub(r'^(git\+|git://|git@)', '', repo).replace('github.com:', 'github.com/').removesuffix('.git').rstrip('/')
        url = 'https://github.com/' + url if re.fullmatch(r'[\w.-]+/[\w.-]+', url) else 'https://' + re.sub(r'^https?://', '', url) if url else 'https://github.com/ionic-team/capacitor-filesystem'
        entry = found.setdefault((name_of(package), licence, notice), {'name': name_of(package), 'holds': [], 'licence': licence, 'copyright': notice, 'url': ADDRESS.get(name_of(package), url)})
        entry['holds'].append(package)
        if licence == 'mpl-2.0':
            entry['note'] = f'Version {info["version"]}, which we have not changed. Its source code is at the address above.'
    return list(found.values())


def entry(name, holds, licence, notice, url, **more):
    return {'name': name, 'holds': holds, 'licence': licence, 'copyright': notice, 'url': url, **more}


CORE_JS = entry('core-js, in PDF.js', ['core-js'], 'mit', 'Copyright (c) 2014-2025 Denis Pushkarev (zloirock.ru), 2025 CoreJS Company (core-js.io)', 'https://github.com/zloirock/core-js')
SYMBOLS = entry('Material Symbols', ['material-symbols'], 'apache-2.0', 'Copyright Google LLC', 'https://github.com/google/material-design-icons', note='Cut down to the icons the app draws.')
FEATHER = entry('Feather, in Lucide icons', ['feather'], 'mit', 'Copyright (c) 2013-2026 Cole Bemis', 'https://github.com/feathericons/feather')
SHADCN = entry('shadcn/ui', ['shadcn/ui'], 'mit', 'Copyright (c) 2023 shadcn', 'https://github.com/shadcn-ui/ui', note='Changed for this website.')

# ── The iPhone app ──
IPHONE = [
    entry('Capacitor', ['ionic-team/capacitor-swift-pm'], 'mit', 'Copyright (c) 2017-present Drifty Co.', 'https://github.com/ionic-team/capacitor'),
    entry('Ionic Filesystem', ['ionic-team/ion-ios-filesystem'], 'mit', 'Copyright (c) 2025 Ionic', 'https://github.com/ionic-team/ion-ios-filesystem'),
    entry('Apache Cordova for iOS', ['apache/cordova-ios'], 'apache-2.0', 'Copyright 2012 The Apache Software Foundation', 'https://github.com/apache/cordova-ios', note='This product includes software developed at The Apache Software Foundation (https://www.apache.org/).'),
    entry('Base64 in Apache Cordova', ['cordova-ios/base64'], 'zlib', 'Copyright 2009 Matt Gallagher. All rights reserved.', 'https://github.com/apache/cordova-ios'),
    entry('Firebase Apple SDK', ['firebase/firebase-ios-sdk'], 'apache-2.0', 'Copyright Google LLC', 'https://github.com/firebase/firebase-ios-sdk'),
    entry('libunwind, in the Firebase Apple SDK', ['firebase-ios-sdk/libunwind'], 'mit', 'Copyright (c) 2003-2005 Hewlett-Packard Development Company, L.P. Contributed by David Mosberger-Tang <davidm@hpl.hp.com>', 'https://github.com/firebase/firebase-ios-sdk'),
    entry('nanopb', ['firebase/nanopb'], 'zlib', 'Copyright (c) 2011 Petteri Aimonen <jpa at nanopb.mail.kapsi.fi>', 'https://github.com/nanopb/nanopb'),
    entry('Google’s libraries for Apple devices', ['google/GoogleSignIn-iOS', 'google/GoogleDataTransport', 'google/GoogleUtilities', 'google/promises', 'google/gtm-session-fetcher', 'google/GTMAppAuth', 'google/app-check', 'google/interop-ios-for-google-sdks'], 'apache-2.0', 'Copyright Google LLC', 'https://github.com/google/GoogleSignIn-iOS',
          note='Google Sign-In, GoogleDataTransport, GoogleUtilities, Promises, GTMSessionFetcher, GTMAppAuth, App Check and Interop.'),
    entry('Part of GoogleUtilities', ['GoogleUtilities/fuller'], 'mit', 'Copyright (c) 2017 Landon J. Fuller <landon@landonf.org>. All rights reserved.', 'https://github.com/google/GoogleUtilities'),
    entry('AppAuth for iOS', ['openid/AppAuth-iOS'], 'apache-2.0', 'Copyright 2015 Google Inc. All Rights Reserved.', 'https://github.com/openid/AppAuth-iOS'),
]

# ── Android: the libraries behind the ones the builds name ──
REPOS = ['https://dl.google.com/dl/android/maven2/', 'https://repo.maven.apache.org/maven2/', 'https://maven-central.storage.googleapis.com/maven2/']
ANDROID = [  # (group, artifact), name, copyright, address
    (r'androidx\..+:datastore-preferences-external-protobuf', 'Protocol Buffers, in AndroidX DataStore', 'Copyright 2008 Google Inc. All rights reserved.', 'https://github.com/protocolbuffers/protobuf'),
    (r'androidx\..+', 'AndroidX', 'Copyright The Android Open Source Project', 'https://developer.android.com/jetpack/androidx'),
    (r'com\.google\.android\.material:.+', 'Material Components for Android', 'Copyright Google LLC', 'https://github.com/material-components/material-components-android'),
    (r'com\.google\.(firebase|android\.datatransport):.+', 'Firebase Android SDK', 'Copyright Google LLC', 'https://github.com/firebase/firebase-android-sdk'),
    (r'org\.jetbrains.*', 'Kotlin and its libraries', 'Copyright JetBrains s.r.o. and Kotlin Programming Language contributors', 'https://github.com/JetBrains/kotlin'),
    (r'com\.squareup\.okio:.+', 'Okio', 'Copyright 2013 Square, Inc.', 'https://github.com/square/okio'),
    (r'com\.google\.(guava|errorprone):.+', 'Guava and Error Prone annotations', 'Copyright Google LLC', 'https://github.com/google/guava'),
    (r'com\.google\.androidbrowserhelper:.+', 'Android Browser Helper', 'Copyright Google LLC', 'https://github.com/GoogleChrome/android-browser-helper'),
    (r'org\.jspecify:.+', 'JSpecify', 'Copyright The JSpecify Authors', 'https://github.com/jspecify/jspecify'),
    (r'javax\.inject:.+', 'JSR 330', 'Copyright (C) 2009 The JSR-330 Expert Group', 'https://github.com/javax-inject/javax-inject'),
    (r'org\.apache\.cordova:.+', 'Apache Cordova for Android', 'Copyright 2015-2020 The Apache Software Foundation', 'https://github.com/apache/cordova-android'),
    (r'io\.ionic\.libs:.+', 'Ionic Filesystem for Android', 'Copyright (c) 2025 Ionic', 'https://github.com/ionic-team/ion-android-filesystem'),
]
NOTES = {'Apache Cordova for Android': 'This product includes software developed at The Apache Software Foundation (https://www.apache.org/).'}


def named(node, tag):
    child = node.find(tag) if node is not None else None
    return (child.text or '').strip() if child is not None else ''


@lru_cache(None)
def pom(group, artifact, version):
    for repo in REPOS:
        try:
            raw = fetch(f'{repo}{group.replace(".", "/")}/{artifact}/{version}/{artifact}-{version}.pom')
            return ET.fromstring(re.sub(r'xmlns="[^"]+"', '', raw.decode('utf-8', 'replace'), count=1))
        except OSError:
            continue
    sys.exit(f'open-source.py: no POM for {group}:{artifact}:{version}')


def parent(p):
    up = p.find('parent')
    return pom(named(up, 'groupId'), named(up, 'artifactId'), named(up, 'version')) if up is not None else None


def properties(p):
    up = parent(p)
    out = properties(up) if up is not None else {}
    out['project.version'] = named(p, 'version') or named(p.find('parent'), 'version')
    out['project.groupId'] = named(p, 'groupId') or named(p.find('parent'), 'groupId')
    for child in p.find('properties') if p.find('properties') is not None else []:
        out[child.tag] = (child.text or '').strip()
    return out


def fill(value, given):
    for _ in range(5):
        value = re.sub(r'\$\{([^}]+)\}', lambda m: given.get(m.group(1), m.group(0)), value)
    return value


def managed(p):
    up, given = parent(p), properties(p)
    out = managed(up) if up is not None else {}
    for d in p.findall('dependencyManagement/dependencies/dependency'):
        group, artifact, version = (fill(named(d, t), given) for t in ('groupId', 'artifactId', 'version'))
        if named(d, 'scope') == 'import':
            out = {**managed(pom(group, artifact, version)), **out}
        else:
            out[(group, artifact)] = version
    return out


def needs(p):
    given = properties(p)
    for d in p.findall('dependencies/dependency'):
        if (named(d, 'scope') or 'compile') in ('compile', 'runtime') and named(d, 'optional') != 'true':
            group, artifact, version = (fill(named(d, t), given) for t in ('groupId', 'artifactId', 'version'))
            yield (group, artifact), (version or managed(p).get((group, artifact), '')).strip('[]()').split(',')[0]


def licence_names(p):
    names = [named(x, 'name') for x in p.findall('licenses/license')]
    return names or (licence_names(parent(p)) if parent(p) is not None else [])


def newer(a, b):
    def key(v):
        return [(1, int(x), '') if x.isdigit() else (0, 0, x) for x in re.split(r'[.\-]', v)]
    return key(a) > key(b)


def asked_by_the_builds():
    """What each build.gradle asks for, with the project's versions put in."""
    variables = dict(re.findall(r"^\s*(\w+)\s*=\s*'([^']+)'", (ROOT / 'android/variables.gradle').read_text('utf-8'), re.M))
    folders = re.findall(r"projectDir = new File\('\.\./(.+?)'\)", (ROOT / 'android/capacitor.settings.gradle').read_text('utf-8'))
    files = [ROOT / 'android/app/build.gradle', *(ROOT / f / 'build.gradle' for f in folders)]
    out = {}
    for file in files:
        text = file.read_text('utf-8')
        given = {**dict(re.findall(r'''(?:ext\.)?(\w+)\s*=.*?:\s*['"]([\d.]+)['"]''', text)), **dict(re.findall(r'''def (\w+)\s*=\s*['"]([\d.]+)['"]''', text)), **variables}
        for group, artifact, version in re.findall(r'''^\s*(?:implementation|api)\s*\(?\s*["']([\w.-]+):([\w.-]+):([^"']+)["']''', text, re.M):
            version = re.sub(r'\$\{?(\w+)\}?', lambda m: given.get(m.group(1), m.group(0)), version)
            if group.startswith('com.facebook.') or (group, artifact) == ('com.capacitorjs', 'core'):
                continue  # Facebook's sign-in is off (capacitor.config.ts); Capacitor's core is a project here
            if '$' in version:
                sys.exit(f'open-source.py: no version for {group}:{artifact} in {file}')
            if (group, artifact) not in out or newer(version, out[(group, artifact)]):
                out[(group, artifact)] = version
    return out


def android_libraries():
    direct = asked_by_the_builds()
    kotlin = re.search(r"kotlin_version.*?'([\d.]+)'", (ROOT / 'node_modules/@capacitor/filesystem/android/build.gradle').read_text('utf-8')).group(1)
    direct[('org.jetbrains.kotlin', 'kotlin-stdlib')] = kotlin  # Kotlin's own plugin adds it
    versions, todo = {}, list(direct.items())
    while todo:
        key, version = todo.pop()
        if not version or key in versions and not newer(version, versions[key]):
            continue
        versions[key] = version
        todo += needs(pom(*key, version))
    # Only what the versions that won still ask for.
    live, todo = set(), list(direct)
    while todo:
        key = todo.pop()
        if key not in live:
            live.add(key)
            todo += [k for k, _ in needs(pom(*key, versions[key])) if k in versions]
    return {key: versions[key] for key in sorted(live)}


def android():
    found, googles = {}, []
    for (group, artifact), version in android_libraries().items():
        library = f'{group}:{artifact}'
        licences = ' '.join(licence_names(pom(group, artifact, version)))
        if re.search(r'Software Development Kit', licences):
            googles.append((library, version))
            continue
        licence = 'apache-2.0' if re.search(r'apache', licences, re.I) else 'bsd-3-clause' if 'BSD-3' in licences else 'mit' if group == 'io.ionic.libs' else sys.exit(f'open-source.py: {library} is under {licences}')
        row = next((r for r in ANDROID if re.fullmatch(r[0], library)), None) or sys.exit(f'open-source.py: give {library} a row in ANDROID')
        one = found.setdefault(row[1], entry(row[1], [], licence, row[2], row[3], **({'note': NOTES[row[1]]} if row[1] in NOTES else {})))
        if one['licence'] != licence:
            sys.exit(f'open-source.py: {library} differs from the rest of {row[1]}: {licences}')
        one['holds'].append(library)
    return list(found.values()), googles


def googles_notices(libraries):
    """third_party_licenses.* in each library, each notice once. Those under the Apache License alone are named; the rest are whole."""
    whole, apache = {}, set()
    standard = flat(LICENCES['apache-2.0'][1]).lower().split(APACHE_END.lower())[0]
    for library, version in libraries:
        group, artifact = library.split(':')
        aar = zipfile.ZipFile(io.BytesIO(fetch(f'{REPOS[0]}{group.replace(".", "/")}/{artifact}/{version}/{artifact}-{version}.aar')))
        if 'third_party_licenses.json' not in aar.namelist():
            sys.exit(f'open-source.py: {library} has no list of its own')
        text = aar.read('third_party_licenses.txt')
        for name, at in json.loads(aar.read('third_party_licenses.json')).items():
            notice = text[at['start']:at['start'] + at['length']].decode('utf-8', 'replace').strip()
            if re.search(r'Software Development Kit', notice[:120], re.I):
                continue  # Google's terms with us, not a notice to pass on
            rest = flat(notice).lower()
            if standard in rest and len(rest.replace(standard, '')) < 1300:
                apache.add(name)
            else:
                whole.setdefault(name, {})[flat(notice)] = notice
    names = sorted(apache - set(whole), key=str.lower)
    rule = '=' * 78
    out = ['Open-source software inside Google\'s own Android libraries', '',
           'The Android app uses Google Play services, Google Play\'s billing, Google Play\'s',
           'update library and Sign in with Google. They come from Google, under Google\'s',
           'own terms. Google lists these open-source parts in them.', '',
           'Under the Apache License 2.0 (its text is with the app\'s own notices):', '']
    out += [f'  {n}' for n in names]
    for name in sorted(whole, key=str.lower):
        # Two libraries can hold an older and a newer copy of a notice: the
        # longest, and any other that names someone it doesn't.
        said = ''
        for notice in sorted(whole[name].values(), key=len, reverse=True):
            if any(flat(line) not in said for line in notice.split('\n') if re.search(r'copyright|\(c\)|©', line, re.I)) or not said:
                out += ['', rule, name, rule, '', re.sub(r'[ \t]+\n', '\n', notice)]  # as Google has it, line by line
                said += ' ' + flat(notice)
    return '\n'.join(out) + '\n'


def ordered(rows):
    return sorted(({**r, 'holds': sorted(r['holds'])} for r in rows), key=lambda r: r['name'].lower())


def main():
    web = json.loads(subprocess.run(['node', str(ROOT / 'scripts/open-source-web.mjs')], check=True, capture_output=True, text=True, cwd=ROOT).stdout.strip().splitlines()[-1])
    fonts = ['@fontsource-variable/inter', '@fontsource-variable/manrope']
    libraries, googles = android()
    packages = {
        'app': ordered(npm({*web['app'], *fonts, 'tailwindcss'}) + [CORE_JS, SYMBOLS]),
        'android': ordered(npm(['@capacitor/android']) + libraries + [entry('Google Play services, billing and updates, and Sign in with Google', [g for g, _ in googles], 'google', 'Copyright Google LLC', 'https://developers.google.com/android/guides/setup')]),
        'iphone': ordered(IPHONE),
        'site': ordered(npm({*web['site'], *fonts, 'tailwindcss', 'tw-animate-css'}, 'site') + [FEATHER, SHADCN]),
    }
    protobuf = fetch('https://raw.githubusercontent.com/protocolbuffers/protobuf/main/LICENSE').decode()
    nanopb = fetch('https://raw.githubusercontent.com/nanopb/nanopb/master/LICENSE.txt').decode()
    texts = {k: v for k, (_, v) in LICENCES.items()}
    texts['bsd-3-clause'] = protobuf[protobuf.index('Redistribution and use'):protobuf.index('Code generated by')].strip() + '\n'
    texts['zlib'] = nanopb[nanopb.index('This software is provided'):].strip() + '\n'
    licences = {k: {'name': LICENCES[k][0], 'text': unwrapped(texts[k])} for k in LICENCES}
    licences['google'] = {'name': 'Google’s own terms', 'text': 'These libraries come from Google, under the Android Software Development Kit License (https://developer.android.com/studio/terms) and the Play Core Software Development Kit Terms of Service (https://developer.android.com/guide/playcore/license). They aren’t open source themselves. The open-source software Google lists inside them is below.\n'}
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / 'licences.json').write_text(json.dumps(licences, ensure_ascii=False, indent=1) + '\n', 'utf-8')
    (OUT / 'packages.json').write_text(json.dumps(packages, ensure_ascii=False, indent=1) + '\n', 'utf-8')
    (OUT / 'google-android.txt').write_text(googles_notices(googles), 'utf-8')
    copy = ROOT / 'site/src/data/open-source.json'
    copy.parent.mkdir(parents=True, exist_ok=True)
    copy.write_text(json.dumps({'licences': licences, 'packages': packages}, ensure_ascii=False) + '\n', 'utf-8')
    print({k: len(v) for k, v in packages.items()}, {f.name: f.stat().st_size for f in OUT.iterdir()}, 'copy', copy.stat().st_size)


if __name__ == '__main__':
    main()
