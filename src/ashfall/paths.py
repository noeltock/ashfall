"""Application resources are read-only. Workspaces and model environments live elsewhere."""
import os
import shutil
import sys
from pathlib import Path

PACKAGE = Path(__file__).resolve().parent
ROOT = PACKAGE if (PACKAGE / 'app').is_dir() else PACKAGE.parents[1]
HOME = Path(os.environ.get('ASHFALL_HOME', Path.home() / '.ashfall')).expanduser()
TOOLS = HOME / 'tools'
PROJECTS = Path(os.environ.get('ASHFALL_PROJECTS', Path.home() / 'Ashfall')).expanduser()


def interpreter(folder):
    return folder / ('Scripts/python.exe' if sys.platform == 'win32' else 'bin/python')


def background():
    return ['nice', '-n', '19'] if shutil.which('nice') else []
