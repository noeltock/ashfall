"""Native launcher and an owned, loopback-only studio worker."""
import argparse
import json
import os
from pathlib import Path
import queue
import shutil
import signal
import subprocess
import sys
import threading
import time


def media_path():
    """Finder has a small PATH. Only add conventional host tool locations."""
    paths = os.environ.get('PATH', '').split(os.pathsep)
    paths += ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']
    os.environ['PATH'] = os.pathsep.join(dict.fromkeys(p for p in paths if p))
    missing = [name for name in ('ffmpeg', 'ffprobe') if not shutil.which(name)]
    if missing:
        raise RuntimeError('Install host FFmpeg and FFprobe first. Missing ' + ', '.join(missing))


def emit(**value):
    print(json.dumps(value), flush=True)


def worker(folder, sample=False, new=False):
    from ashfall.field_server import StudioServer
    from ashfall.field_http import StudioHandler
    from ashfall.field_jobs import Studio
    from ashfall.field_store import Workspace, editor_lock

    media_path()
    root = Path(folder).expanduser().resolve()
    if sample or new:
        # Never seed an existing project, even one with no imported shots.
        root.mkdir(parents=True, exist_ok=False)
    elif not (root / 'studio.sqlite3').is_file():
        raise RuntimeError('Choose a project containing studio.sqlite3.')
    with editor_lock(root):
        work = Workspace(root)
        if sample:
            emit(state='preparing', project=str(root))
            from ashfall.field_sample import sample as create_sample
            create_sample(work)
        stopping = threading.Event()
        studio = Studio(work)
        gate = threading.Lock()
        active_requests = 0

        class Handler(StudioHandler):
            def do_POST(self):
                nonlocal active_requests
                with gate:
                    if stopping.is_set():
                        return self.reply({'error': 'The project is closing. Reopen it to continue.'}, 503)
                    active_requests += 1
                try:
                    return super().do_POST()
                finally:
                    with gate:
                        active_requests -= 1

        # Binding port zero chooses a free port atomically, without probing others.
        with StudioServer(studio, handler=Handler) as server:
            done = threading.Event()

            def control():
                # EOF means the launcher exited. Finish jobs before stopping.
                for line in sys.stdin:
                    if line.strip() == 'stop':
                        break
                with gate:
                    stopping.set()

            def status():
                while not done.is_set():
                    with gate:
                        requests_busy = active_requests > 0
                    current = server.project or server
                    busy = requests_busy or any(
                        item.job.get('state') == 'rendering' or item.picture_job.get('running') or
                        item.import_lock.locked() for item in (studio, current.studio))
                    emit(state='waiting' if stopping.is_set() else 'ready', url=current.url,
                         project=str(current.studio.work.root), busy=busy, job=current.studio.job)
                    if stopping.is_set() and not busy:
                        server.shutdown()
                        return
                    done.wait(0.5)

            threading.Thread(target=control, daemon=True).start()
            threading.Thread(target=status, daemon=True).start()
            try:
                server.serve_forever(poll_interval=0.2)
            finally:
                done.set()
    return 0


class Session:
    def __init__(self):
        self.process = None
        self.events = queue.Queue()
        self.latest = {}

    def start(self, folder, sample=False, new=False):
        if self.process and self.process.poll() is None:
            raise RuntimeError('Stop the current project before opening another.')
        media_path()
        command = [sys.executable]
        if not getattr(sys, 'frozen', False):
            command.append(str(Path(__file__).resolve()))
        command += ['--worker', str(folder)]
        if sample:
            command.append('--sample')
        elif new:
            command.append('--new')
        self.events = queue.Queue()
        events = self.events
        self.latest = {'state': 'starting', 'busy': True}
        self.process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                        stderr=subprocess.PIPE, text=True, start_new_session=True)
        process = self.process

        def read(pipe, structured):
            for line in pipe:
                try:
                    value = json.loads(line) if structured else {'log': line.strip()}
                except ValueError:
                    value = {'log': line.strip()}
                events.put(value)
        for pipe, structured in ((process.stdout, True), (process.stderr, False)):
            threading.Thread(target=read, args=(pipe, structured), daemon=True).start()

    def poll(self):
        while True:
            try:
                self.latest.update(self.events.get_nowait())
            except queue.Empty:
                return self.latest

    def stop(self, cancel=False):
        if not self.process or self.process.poll() is not None:
            return
        if cancel:
            # Only this launcher's session and its media subprocesses.
            os.killpg(self.process.pid, signal.SIGTERM)
        else:
            try:
                self.process.stdin.write('stop\n')
                self.process.stdin.flush()
            except (BrokenPipeError, OSError):
                pass


def gui():
    import Cocoa as C
    import objc
    from Foundation import NSTimer
    from ashfall.paths import PROJECTS

    class Delegate(C.NSObject):
        def applicationDidFinishLaunching_(self, notification):
            self.session = Session()
            self.quit_after = False
            self.opened = False
            self.window = C.NSWindow.alloc().initWithContentRect_styleMask_backing_defer_(
                ((0, 0), (600, 285)), 1 | 2 | 4, 2, False)
            self.window.setTitle_('Ashfall')
            self.window.setDelegate_(self)
            self.window.setReleasedWhenClosed_(False)
            title = C.NSTextField.labelWithString_('Ashfall')
            title.setFont_(C.NSFont.boldSystemFontOfSize_(24))
            title.setFrame_(((24, 222), (552, 34)))
            self.window.contentView().addSubview_(title)
            self.label = C.NSTextField.wrappingLabelWithString_(
                'Start a project with your agent or explore a sample film about Nari.')
            self.label.setFont_(C.NSFont.systemFontOfSize_(14))
            self.label.setFrame_(((24, 125), (552, 82)))
            self.window.contentView().addSubview_(self.label)
            self.buttons = {}
            for title, action, x, y, width in [('New project', 'create:', 18, 78, 160),
                    ('Open project…', 'project:', 186, 78, 160), ('Explore sample project', 'demo:', 354, 78, 224),
                    ('Open browser', 'browser:', 18, 24, 160), ('Stop', 'stop:', 186, 24, 160)]:
                button = C.NSButton.buttonWithTitle_target_action_(title, self, action)
                button.setFrame_(((x, y), (width, 36)))
                button.setEnabled_(y == 78)
                self.buttons[action] = button
                self.window.contentView().addSubview_(button)
            self.timer = NSTimer.scheduledTimerWithTimeInterval_target_selector_userInfo_repeats_(
                0.5, self, 'tick:', None, True)
            self.window.center()
            self.window.makeKeyAndOrderFront_(None)

        @objc.python_method
        def alert(self, text, choices=('OK',)):
            box = C.NSAlert.alloc().init()
            box.setMessageText_(text)
            for title in choices:
                box.addButtonWithTitle_(title)
            return box.runModal() - 1000

        @objc.python_method
        def launch(self, folder, sample=False, new=False):
            try:
                if str(Path(folder).resolve()).startswith('/Volumes/'):
                    if self.alert('Keep this drive attached while editing and back up the project separately.',
                                  ('Continue', 'Cancel')):
                        return
                self.session.start(folder, sample, new)
                self.opened = False
            except (OSError, RuntimeError) as exc:
                self.alert(str(exc))

        def demo_(self, sender):
            import uuid
            self.launch(PROJECTS / ('Practice film ' + uuid.uuid4().hex[:8]), True)

        def create_(self, sender):
            panel = C.NSSavePanel.savePanel()
            panel.setTitle_('New Ashfall project')
            panel.setPrompt_('Create')
            panel.setNameFieldStringValue_('My film')
            panel.setCanCreateDirectories_(True)
            if PROJECTS.is_dir():
                panel.setDirectoryURL_(C.NSURL.fileURLWithPath_(str(PROJECTS)))
            if panel.runModal() == C.NSModalResponseOK:
                folder = Path(panel.URL().path())
                if folder.exists():
                    self.alert('Choose a new folder name. Existing projects stay untouched.')
                    return
                self.launch(folder, new=True)

        def project_(self, sender):
            panel = C.NSOpenPanel.openPanel()
            panel.setCanChooseDirectories_(True)
            panel.setCanChooseFiles_(False)
            panel.setCanCreateDirectories_(False)
            panel.setAllowsMultipleSelection_(False)
            if panel.runModal() == C.NSModalResponseOK:
                self.launch(panel.URL().path())

        def browser_(self, sender):
            if self.session.latest.get('url'):
                C.NSWorkspace.sharedWorkspace().openURL_(C.NSURL.URLWithString_(self.session.latest['url']))

        def tick_(self, sender):
            data = self.session.poll()
            process = self.session.process
            running = bool(process and process.poll() is None)
            for action in ('create:', 'project:', 'demo:'):
                self.buttons[action].setEnabled_(not running)
            self.buttons['browser:'].setEnabled_(running and data.get('state') == 'ready')
            self.buttons['stop:'].setEnabled_(running and data.get('state') != 'waiting')
            if process and not running:
                self.label.setStringValue_('Project stopped. ' + (data.get('error') or
                    (data.get('log', '') if process.returncode else 'Your edits remain in the project folder.')))
                if self.quit_after:
                    C.NSApplication.sharedApplication().terminate_(None)
                return
            if data:
                state = data.get('state', 'starting')
                text = {'preparing': 'Preparing the practice film', 'starting': 'Starting the project',
                        'waiting': 'Waiting for active work to finish', 'ready': 'Project open'}.get(state, state)
                if data.get('busy') and state == 'ready':
                    text += ' · Working'
                self.label.setStringValue_(text + '\n' + data.get('project', '') + '\n' + data.get('url', ''))
                if state == 'ready' and not self.opened:
                    self.browser_(None)
                    self.opened = True

        @objc.python_method
        def request_stop(self):
            process = self.session.process
            if not process or process.poll() is not None:
                return True
            choice = self.alert('Close this project? Active work can finish before it stops.',
                                ('Wait and stop', 'Keep open', 'Cancel work and stop'))
            if choice == 1:
                return False
            self.session.stop(cancel=choice == 2)
            return True

        def stop_(self, sender):
            self.request_stop()

        def windowShouldClose_(self, sender):
            C.NSApplication.sharedApplication().terminate_(None)
            return False

        def applicationShouldTerminate_(self, sender):
            process = self.session.process
            if process and process.poll() is None:
                if self.request_stop():
                    self.quit_after = True
                return C.NSTerminateCancel
            return C.NSTerminateNow

        def applicationShouldHandleReopen_hasVisibleWindows_(self, app, visible):
            self.window.makeKeyAndOrderFront_(None)
            return True

    app = C.NSApplication.sharedApplication()
    app.setActivationPolicy_(C.NSApplicationActivationPolicyRegular)
    delegate = Delegate.alloc().init()
    app.setDelegate_(delegate)
    menu = C.NSMenu.alloc().init()
    item = C.NSMenuItem.alloc().init()
    menu.addItem_(item)
    submenu = C.NSMenu.alloc().init()
    submenu.addItemWithTitle_action_keyEquivalent_('Quit Ashfall', 'terminate:', 'q')
    item.setSubmenu_(submenu)
    app.setMainMenu_(menu)
    app.run()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--worker', type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--sample', action='store_true')
    mode.add_argument('--new', action='store_true')
    args = parser.parse_args()
    if args.worker:
        try:
            raise SystemExit(worker(args.worker, args.sample, args.new))
        except Exception as exc:
            emit(error=str(exc), state='failed')
            raise SystemExit(1)
    gui()
