#!/usr/bin/env python3
"""
Sets manual App Store signing on the iOS app target's Release build, for the
cloud build (.github/workflows/ios-build.yml, docs/IOS.md).

Only the app target gets the team, the "Apple Distribution" identity and the
provisioning profile: Swift package targets take no profile, and giving them
one on the xcodebuild command line fails the build. The change is made on the
runner's copy only; the project in git keeps automatic signing for anyone
building in Xcode.

Usage: python3 scripts/ios-signing.py <project.pbxproj> <team id> <profile name>
"""
import re
import sys


def block(text: str, object_id: str) -> tuple[int, int]:
    """Start and end of the `<id> /* … */ = { … };` object in a pbxproj."""
    m = re.search(r'^\s*' + re.escape(object_id) + r'\b[^=]*= \{', text, re.M)
    if not m:
        sys.exit(f'{object_id} not found')
    depth, i = 0, m.end() - 1
    while i < len(text):
        if text[i] == '{':
            depth += 1
        elif text[i] == '}':
            depth -= 1
            if depth == 0:
                return m.start(), i + 1
        i += 1
    sys.exit(f'{object_id} not closed')


def main() -> None:
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    path, team, profile = sys.argv[1:]
    if not re.fullmatch(r'[A-Z0-9]{10}', team):
        sys.exit('The team ID is 10 capital letters and digits (Apple Developer → Membership).')
    if not profile or '"' in profile or '\n' in profile:
        sys.exit('A profile name without quotes is needed.')
    text = open(path, encoding='utf-8').read()

    # The app target, its configuration list, and that list's Release entry.
    target = re.search(r'^\s*(\w{24}) /\* App \*/ = \{\s*isa = PBXNativeTarget;', text, re.M)
    if not target:
        sys.exit('The App target was not found')
    t0, t1 = block(text, target.group(1))
    config_list = re.search(r'buildConfigurationList = (\w{24})', text[t0:t1])
    l0, l1 = block(text, config_list.group(1))
    release = re.search(r'(\w{24}) /\* Release \*/', text[l0:l1])
    if not release:
        sys.exit('The App target has no Release configuration')
    c0, c1 = block(text, release.group(1))
    config = text[c0:c1]

    settings = {
        'CODE_SIGN_STYLE': 'Manual',
        'DEVELOPMENT_TEAM': team,
        '"CODE_SIGN_IDENTITY[sdk=iphoneos*]"': '"Apple Distribution"',
        'PROVISIONING_PROFILE_SPECIFIER': f'"{profile}"',
    }
    for key, value in settings.items():
        line = re.compile(r'^(\s*)' + re.escape(key) + r' = [^;]*;', re.M)
        if line.search(config):
            config = line.sub(lambda m: f'{m.group(1)}{key} = {value};', config, count=1)
        else:
            config = re.sub(r'(buildSettings = \{\n)', lambda m: f'{m.group(1)}\t\t\t\t{key} = {value};\n', config, count=1)
    open(path, 'w', encoding='utf-8').write(text[:c0] + config + text[c1:])
    print(f'App target, Release: manual signing with team {team} and profile "{profile}".')


if __name__ == '__main__':
    main()
