#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
output=${1:?Choose a new output folder outside the checkout}
if [ "$(uname -s)" != Darwin ] || [ "$(uname -m)" != arm64 ]
then
  echo 'Build this target on an Apple silicon Mac.' >&2
  exit 1
fi
output=$(/usr/bin/python3 -c 'import pathlib,sys; print(pathlib.Path(sys.argv[1]).resolve())' "$output")
case "$output/" in
  "$root/"*)
    echo 'Choose an output folder outside the checkout.' >&2
    exit 1
    esac
if [ -e "$output" ]
then
  echo 'Choose an output folder that does not exist. Existing builds are preserved.' >&2
  exit 1
fi
mkdir -p "$output"
output=$(CDPATH= cd -- "$output" && pwd)
export UV_CACHE_DIR="$output/cache"
export PYINSTALLER_CONFIG_DIR="$output/pyinstaller-cache"
uv venv --python 3.11 "$output/venv"
uv pip install --python "$output/venv/bin/python" -r "$root/desktop/requirements-build.txt"
"$output/venv/bin/python" -m PyInstaller --distpath "$output/dist" --workpath "$output/work" "$root/desktop/Ashfall.spec"
echo "Built $output/dist/Ashfall.app"
