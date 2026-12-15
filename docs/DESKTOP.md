# Ashfall for Apple silicon

The desktop prototype uses the same local engine and browser editor as the source edition. It includes Python, Pillow, the browser files and the included handbook when present. No account, Node installation or model is required to edit. FFmpeg and FFprobe are host dependencies and are deliberately excluded from the bundle. Install an FFmpeg build with libx264 before opening Ashfall. The launcher also searches the conventional Homebrew locations when Finder supplies a minimal PATH.

## Build a local prototype

The build target is an Apple silicon Mac with macOS 12 or newer, uv and Python 3.11 available. Run from the source checkout and choose a new output folder outside it.

```sh
./desktop/build.sh /tmp/ashfall-desktop-build
```

The definition pins the Python build dependencies in `desktop/requirements-build.txt`. Each build uses a fresh virtual environment and retains its work and output for inspection. This is a reproducible build recipe rather than a claim of byte-identical artifacts. PyInstaller creates `dist/Ashfall.app` as a folder bundle. Resources sit under `ashfall/app`, `ashfall/knowledge` and `ashfall/dist` beside the packaged `paths.py` module. Build the frontend first when a built UI is desired. Browser-native modules also work without a frontend build.

PyInstaller applies the ad hoc signatures required to execute Apple silicon binaries. This prototype has no Developer ID signature and no notarization. The script never selects a signing identity, creates an installer or publishes anything. Test from an isolated copy before distributing a creator download.

## Open and close a project

Open Ashfall from Finder. **New project** creates an empty workspace at a new folder name. Bring your own clips in through Import. **Explore sample project** opens **The purple ring** in a new practice project below the configured project directory. It never seeds an existing folder. **Open project** selects an existing folder containing `studio.sqlite3`. The editor can import source clips into that project. The launcher opens the browser after its own server becomes ready. **Open browser** returns to that session if the tab was closed.

Each server binds a free port on the loopback address. It never replaces a service already using a port. A shared `.ashfall.lock` advisory lock prevents cooperating Ashfall processes from opening the same project concurrently. Do not open it using older versions that do not honor this lock. Reopening the running application restores its launcher window. Choose **Get started → Copy prompt** and paste it into your agent on this computer. The agent can create your project, import footage and return links to the film and preview. For manual import from the sample, choose **Get started → Set up manually → Create project**. The launcher follows the new project. The sample stays open on its own port so existing tabs and pending edits stay separate. **Stop** closes both. Use **Open project…** to return to the folder you named.

**Stop** and **Quit Ashfall** offer to wait for active work, keep the project open or explicitly cancel the owned worker and its child processes. Closing a browser tab leaves exports running. Waiting rejects new write requests while completing accepted work. Explicit cancellation can leave a partial generated file, which is retained. Project edits and media remain in their folder. If the launcher exits unexpectedly, its worker finishes active jobs after the control pipe closes, then stops.

## Verify without showing a window

Run the desktop tests from the checkout with the desktop environment.

```sh
PYTHONPATH=src python -m unittest discover -s desktop -p 'test_*.py' -q
```

The bundle executable also accepts `--worker PROJECT` and `--sample` for an isolated headless smoke check. Read its JSON status lines for the selected URL. Send `stop` followed by a newline on standard input to wait and shut down. Keep standard input open while using the session. This mode neither opens a browser nor activates a GUI window.

The tests retain their generated temporary fixtures for inspection. A complete frozen sample and export check is also available. It never opens a native window or browser.

```sh
python desktop/smoke.py /tmp/ashfall-desktop-build/dist/Ashfall.app/Contents/MacOS/Ashfall
```

The supported target is currently an Apple silicon prototype. Finder interaction, Gatekeeper behavior, signing, notarization, second-machine trials and long-running projects remain separate release checks. Optional speech and picture models retain their own runtime requirements and are not included in this bundle.
