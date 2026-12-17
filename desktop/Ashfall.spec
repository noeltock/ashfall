# Build on an Apple silicon Mac. Output remains a one-folder app bundle.
from pathlib import Path
from PyInstaller.utils.hooks import collect_submodules

root = Path(SPECPATH).parent
package = root / 'src' / 'ashfall'
datas = []
for name in ('app', 'knowledge', 'dist'):
    folder = package / name if (package / name).is_dir() else root / name
    if folder.is_dir():
        datas.append((str(folder), 'ashfall/' + name))
for name in ('LICENSE', 'THIRD_PARTY_NOTICES.md', 'licenses/Geist.txt'):
    if (root / name).is_file():
        datas.append((str(root / name), 'notices'))
for name in ('checksums.json', 'courtyard.mp4', 'grass.mp4', 'ring.mp4', 'shelter.mp4'):
    datas.append((str(root / 'practice' / name), 'ashfall/practice'))
a = Analysis([str(root / 'desktop' / 'launcher.py')], pathex=[str(root / 'src')],
             binaries=[], datas=datas, hiddenimports=collect_submodules('ashfall'),
             excludes=['tkinter', 'torch', 'mlx', 'transformers'], noarchive=False)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name='Ashfall',
          console=False, target_arch='arm64', codesign_identity=None)
collection = COLLECT(exe, a.binaries, a.datas, name='Ashfall')
app = BUNDLE(collection, name='Ashfall.app', icon=str(root / 'desktop' / 'Ashfall.icns'),
             bundle_identifier='studio.ashfall.desktop',
             info_plist={'CFBundleShortVersionString': '0.1.0',
                         'NSHighResolutionCapable': True,
                         'LSMinimumSystemVersion': '12.0'})
