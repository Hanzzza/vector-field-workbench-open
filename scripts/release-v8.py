# SPDX-FileCopyrightText: 2026 Hanzzza
# SPDX-License-Identifier: GPL-3.0-only
"""Reproducible Web release and verification. Run from the application root."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
from urllib.request import urlopen
from xml.etree import ElementTree
import zipfile
from windows_package import launchers

VERSION = '0.8.1'
OUT = Path('artifacts')
PROOF = OUT / 'verification'
DIST = Path('dist')
ARCHIVE = OUT / f'vector-field-workbench-web-{VERSION}.zip'
SOURCE = f'vector-field-workbench-source-{VERSION}.zip'
SITE = OUT / f'vector-field-workbench-site-{VERSION}.zip'
INTRO = f"""Vector Field Workbench / 向量场工作台 {VERSION}

Windows 10/11: Extract All, then double-click start-windows.bat. Keep the window open.
The browser opens on this computer only. If blocked, see README.md or use the online app.
macOS / Linux: In the folder containing dist, run the python3 command below, then open
http://127.0.0.1:8080/#workbench . Wait for Offline ready before stopping the server.
For instant access on a connected PC, install the app in Edge or Chrome from
https://hanzzza.github.io/vector-field-workbench-open/#workbench .

1. 选择「全部解压」。Windows 10/11 用户双击 start-windows.bat 即可进入工作台。
   保持窗口开启。启动器会选择空闲端口。若被系统拦截，请参阅 README.zh-CN.md。
2. macOS / Linux 用户可在包含 dist 的目录用 Python 3 启动
   python3 -m http.server 8080 --bind 127.0.0.1 --directory dist

   Windows 已装 Python 时，也可以手动运行
   py -m http.server 8080 --bind 127.0.0.1 --directory dist

3. 手动启动时，在浏览器中访问 http://127.0.0.1:8080/ 。首次访问为英文，点右上角「中文」可切换并记住语言。
   若浏览器拦截声音，点 Play with sound（有声重播）即可。点 Skip intro（跳过片头）或按 Esc 留在首页，向下滚动试用旋转场。
   点 Open workbench（进入工作台），或直接访问 http://127.0.0.1:8080/#workbench 。
   请将这个端口留给工作台。若 8080 已占用，把命令和网址里的 8080 一起换成其他空闲端口。
   等到工作台顶栏显示 Offline ready（离线就绪），即可在终端按 Ctrl+C 停服。窄窗口可将鼠标移到站名旁的状态圆点查看。
   首次打开只需本地服务。缓存完成后，即使关闭本地服务、断开网络，也可从同一浏览器配置文件和地址重新打开。
   如果浏览器清除了站点数据，请重新执行第 2 步。直接双击 HTML 无法初始化离线缓存。

从「经典场预设」开始。方向键移动预览，Enter 载入，Esc 返回。
点「表达式」输入公式，点「显示」选择箭头、变密度、流线、流动粒子或光迹。
选择「光迹」观察场线方向，选择「流动粒子」观察粒子怎样随场移动。顶栏「导出」可保存 PNG、SVG、GIF 或 APNG。
把指针移到二维画布可查看局部方向，单击可锁定。按 R 复位，按 ? 查看操作说明。
在「分析」里导出图像或场景。可在「分析 → 场景文件与 LaTeX」导入 docs/examples 下的三个示例。中文介绍见 README.zh-CN.md，操作与计算约定见 docs/guide.zh-CN.md，源码下载见首页底部「源码与许可」，也可直接解压 dist/{SOURCE}。
GPL-3.0-only · See LICENSE, NOTICE and THIRD_PARTY_LICENSES.md. Source included in dist/{SOURCE}.
"""


def digest(data):
    return sha256(data).hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def merge(original, patch):
    if not isinstance(patch, dict):
        return patch
    obj = dict(original) if isinstance(original, dict) else {}
    for key, value in patch.items():
        if value is None:
            obj.pop(key, None)
        else:
            obj[key] = merge(obj.get(key), value)
    return obj


def schema():
    from jsonschema import Draft7Validator
    path = PROOF / 'tauri-2.schema.json'
    config = read('src-tauri/tauri.conf.json')
    definitions = read(path)
    Draft7Validator.check_schema(definitions)
    validator = Draft7Validator(definitions)
    print('Tauri schema', definitions['$id'], digest(path.read_bytes()))
    mac = merge(config, read('src-tauri/tauri.macos.conf.json'))
    win = merge(config, read('src-tauri/tauri.windows.conf.json'))
    air = merge(win, read('src-tauri/windows-offline.conf.json'))
    for key, cfg in [('base', config), ('macOS', mac), ('Windows', win), ('Windows offline', air)]:
        validator.validate(cfg)
        assert cfg['version'] == VERSION
        assert cfg['build']['frontendDist'] == '../dist'
        assert all((Path('src-tauri') / x).is_file() for x in cfg['bundle']['icon'])
        assert all((Path('src-tauri') / x).is_file() for x in cfg['bundle']['resources'])
        assert cfg['app']['security']['capabilities'] == ['default']
        assert cfg['app']['windows'][0]['label'] == 'main'
        print(key, VERSION, cfg['bundle'].get('targets'), 'validated')
    assert air['bundle']['windows']['webviewInstallMode'] == {'type': 'offlineInstaller'}
    assert set(read('src-tauri/capabilities/default.json')['permissions']) == {'dialog:allow-save', 'dialog:allow-open'}
    print('Paths, capabilities and platform overrides validated. No native build.')


def static_checks():
    assert len(launchers()) == 2
    print('Windows launchers: ASCII batch, UTF-8 BOM PowerShell, loopback, MIME and CRLF verified.')
    assert not [p for p in Path('.').rglob('.git') if p != Path('.git')]
    assert read('package.json')['version'] == VERSION
    lock = read('package-lock.json')
    assert lock['packages']['']['version'] == lock['version'] == VERSION
    assert f'version = "{VERSION}"' in Path('src-tauri/Cargo.toml').read_text(encoding='utf-8')
    assert read('src-tauri/tauri.conf.json')['version'] == VERSION
    for path, title, switch in [
        ('README.md', 'Vector Field Workbench', '[简体中文](README.zh-CN.md)'),
        ('README.zh-CN.md', '向量场工作台', '[English](README.md)'),
    ]:
        intro = Path(path).read_text(encoding='utf-8').splitlines()
        assert intro[0] == f'# {title} {VERSION}' and switch in intro[2], path
        anchor = title.lower().replace(' ', '-') + '-' + VERSION.replace('.', '')
        assert f'](#{anchor})' in intro[-1], path
        assert 'https://hanzzza.github.io/vector-field-workbench-open/#workbench' in intro[4], path
        assert f'/releases/download/v{VERSION}/{ARCHIVE.name}' in '\n'.join(intro), path
    assert Path('docs/guide.zh-CN.md').is_file()
    assert read('package.json')['license'] == lock['packages']['']['license'] == 'GPL-3.0-only'
    assert 'license = "GPL-3.0-only"' in Path('src-tauri/Cargo.toml').read_text(encoding='utf-8')
    assert digest(Path('LICENSE').read_bytes()) == '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986'
    app = Path('src/app/App.tsx').read_text(encoding='utf-8')
    assert f'v{VERSION}<' in app
    print('Versions aligned, no nested repository.')
    roots = ['src', 'public', 'scripts', 'dist']
    files = [p for root in roots for p in Path(root).rglob('*') if p.suffix in ('.ts', '.js', '.tsx', '.mjs', '.html')]
    files.append(Path('index.html'))
    sites = 0
    for p in files:
        text = p.read_text(encoding='utf-8')
        assert not re.search(r'\beval\b|\bnew\s+Function\b', text), p
        if p.parts[0] == 'src' or p.name == 'index.html':
            assert not re.search(r'<select\b', text, re.I), p
            sites += len(re.findall(r'<TacticalSelect[\s>]', text))
    assert sites >= 25
    assets = sorted((DIST / 'assets').glob('*.js'))
    workers = [p.name for p in assets if '.worker-' in p.name]
    assert {w.split('-')[0] for w in workers} == {'sample.worker', 'sequence.worker', 'motion.worker', 'film.worker'}
    print('No dynamic code in', len(files), 'files including', len(assets), 'production chunks and', workers)
    print('Custom controls', sites, 'native controls 0')
    for target in ['src/render/svg.ts', 'src/render/light.ts', 'src/render/volume-export.ts']:
        assert not re.search(r'<image\b|data:image|foreignObject', Path(target).read_text(encoding='utf-8'), re.I)
    assert set(re.findall(r"'(default|dark|paper)'", Path('src/contracts/index.ts').read_text(encoding='utf-8'))) == {'default', 'dark', 'paper'}
    facets = [('53.9,10.1 5.9,27.6 27.4,36.6', '#F6C800'), ('53.9,10.1 27.4,36.6 36.4,58.1', '#22A7F0')]
    icon = ElementTree.parse('public/favicon.svg').getroot()
    assert icon.get('viewBox') == '0 0 64 64'
    assert all(x.tag.endswith('}polygon') for x in icon)
    assert [(x.get('points'), x.get('fill')) for x in icon] == facets
    assert re.findall(r'<polygon points="([^"]+)"', app) == [p for p, _ in facets]
    # SHA-256 from the 0.6.0 reference archive. A fresh clone needs no private fixtures.
    baselines = {
        'public/favicon.svg': '41c59c3ec17e5e6e87fa59c063b3ee790cd7c12fb77762aff426e2af82222d31',
        'public/icon-192.png': '5f7385c13afcffe5039242b6220aab3c6f6563b96630b33b26a251b69ab1b768',
        'public/icon-512.png': '6164c709ee667c092c43f015a918f2124d75881aace90164632f4a7379af4edc',
        'src-tauri/icons/icon.png': '6164c709ee667c092c43f015a918f2124d75881aace90164632f4a7379af4edc',
        'src-tauri/icons/icon.icns': 'ee833abf0ce59643d46f25c0105ab0111eebfd5690f5416b3dcb5b3ca2b02268',
        'src-tauri/icons/icon.ico': '23405d0948062d5f42f35b392f4c7cde7e5e9b45cad65e1bdd3be03d2cada057',
        'tests/unit/boundaries.test.ts': '83c355927233560cc8efd49caaa0ad96c55e359ebd03e903a94a42f2288b4b6e',
    }
    for path, expected in baselines.items():
        assert digest(Path(path).read_bytes()) == expected, path
        print('Unchanged', expected, path)
    print('Exact F facets, theme keys and boundary tests preserved.')


def verify_source(path):
    from subprocess import check_output
    assert not check_output(['git', 'status', '--porcelain']).strip(), 'Commit changes before packaging'
    expected = check_output(['git', 'ls-files', '-z']).decode().rstrip('\0').split('\0')
    prefix = f'vector-field-workbench-{VERSION}/'
    with zipfile.ZipFile(path) as source:
        assert source.testzip() is None
        assert source.comment.decode() == check_output(['git', 'rev-parse', 'HEAD']).decode().strip()
        assert sorted(i.filename for i in source.infolist() if not i.is_dir()) == sorted(prefix + k for k in expected)
        for k in expected:
            assert source.read(prefix + k) == Path(k).read_bytes(), k
    print('Verified source ZIP against', len(expected), 'tracked files.')


def checksum(target):
    Path(str(target) + '.sha256').write_text(digest(target.read_bytes()) + '  ' + target.name + '\n')


def check_zip(target, contents, pack):
    if pack:
        with zipfile.ZipFile(target, 'w') as z:
            for path, data in sorted(contents.items()):
                entry = zipfile.ZipInfo(path, (2026, 12, 13, 0, 0, 0))
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                z.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        checksum(target)
    with zipfile.ZipFile(target) as z:
        assert z.testzip() is None
        assert sorted(z.namelist()) == sorted(contents)
        for k, data in contents.items():
            assert z.read(k) == data, k
    sha = digest(target.read_bytes())
    assert Path(str(target) + '.sha256').read_text(encoding='utf-8').split() == [sha, target.name]
    print(target.name, sha, target.stat().st_size, 'bytes', len(contents), 'entries')
    return sha


def release(origin, pack):
    PROOF.mkdir(parents=True, exist_ok=True)
    assets = {p.relative_to(DIST).as_posix(): p.read_bytes() for p in sorted(DIST.rglob('*')) if p.is_file()}
    registered = json.loads(re.search(r'const entries = (\{[^\n]+\})', assets['sw.js'].decode())[1])
    assert registered == {k: digest(v) for k, v in assets.items() if k not in ('sw.js', SOURCE)}
    assert SOURCE in assets and SOURCE in assets['legal.html'].decode(), 'Run npm run build:release first'
    verify_source(DIST / SOURCE)
    print('Precache SHA-256 verified for', len(registered), 'assets.')
    contents = {**{'dist/' + k: v for k, v in assets.items()}, '使用说明.txt': INTRO.encode()}
    contents.update(launchers())
    for k in ['README.md', 'README.zh-CN.md', 'docs/guide.zh-CN.md', 'CONTRIBUTING.md', 'SECURITY.md', 'LICENSE', 'NOTICE', 'THIRD_PARTY_LICENSES.md']:
        contents[k] = Path(k).read_bytes()
    for scene in sorted(Path('docs/examples').glob('*.json')):
        contents[scene.as_posix()] = scene.read_bytes()
    for image in sorted(Path('docs/images').glob('*')):
        if image.suffix in ('.svg', '.png', '.webp'):
            contents[image.as_posix()] = image.read_bytes()
    sha = check_zip(ARCHIVE, contents, pack)
    check_zip(SITE, assets, pack)
    src = OUT / SOURCE
    if pack:
        src.write_bytes(assets[SOURCE])
        checksum(src)
    assert src.read_bytes() == assets[SOURCE]
    assert Path(str(src) + '.sha256').read_text(encoding='utf-8').split() == [digest(assets[SOURCE]), SOURCE]
    index = {}
    with urlopen(origin, timeout=10) as res:
        assert res.read() == assets['index.html']
    for k, data in assets.items():
        with urlopen(origin + k, timeout=10) as res:
            assert data == res.read(), k
        index[k] = {'bytes': len(data), 'sha256': digest(data)}
    result = {'version': VERSION, 'zip': sha, 'origin': origin, 'rootMatchesIndex': True, 'files': index}
    (PROOF / 'release-files.json').write_text(json.dumps(result, indent=2) + '\n')
    print('Byte-identical dist, ZIP and', origin, len(assets), 'files plus /.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['static', 'schema', 'package', 'verify'])
    parser.add_argument('--origin', default='http://127.0.0.1:4383/')
    args = parser.parse_args()
    if args.action == 'schema':
        schema()
    else:
        static_checks()
        if args.action != 'static':
            release(args.origin.rstrip('/') + '/', args.action == 'package')
