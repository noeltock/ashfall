"""One editor per origin, with an optional blank project opened from a sample."""
from contextlib import ExitStack
from http.server import ThreadingHTTPServer
import re
import threading

from .field_http import StudioHandler
from .field_jobs import Studio
from .field_store import Workspace, editor_lock
from .paths import PROJECTS


class StudioServer(ThreadingHTTPServer):
    def __init__(self, studio, port=0, handler=StudioHandler):
        self.studio = studio
        self.sample = not studio.bridge and studio.work.is_sample()
        self.project = None
        self._lock = threading.Lock()
        self._resources = ExitStack()
        self._closed = False
        super().__init__(('127.0.0.1', port), handler)

    @property
    def url(self):
        return f'http://127.0.0.1:{self.server_port}/field/'

    def start_project(self, name):
        # A separate origin keeps old tabs, uploads and queued saves on the sample.
        if not self.sample:
            raise ValueError('Start a new project from a sample project.')
        if not isinstance(name, str):
            raise ValueError('Enter a project name.')
        name = name.strip()
        if (not name or name.startswith('.') or name.endswith('.') or len(name.encode()) > 120 or
                re.search(r'[<>:"/\\|?*\x00-\x1f]', name)):
            raise ValueError('Use a short project name without a path or special characters.')
        with self._lock:
            if self._closed:
                raise ValueError('The project is closing.')
            if self.project:
                if self.project.studio.work.root.name != name:
                    raise ValueError('A project is already open. Reload the sample to return to it.')
                return self.project.url
            root = PROJECTS / name
            try:
                root.mkdir(parents=True, exist_ok=False)
            except FileExistsError:
                raise ValueError('That name is already in use. Choose a different name.') from None
            with ExitStack() as resources:
                resources.enter_context(editor_lock(root))
                work = Workspace(root)
                work.save({'kind': 'settings', 'id': 'settings', 'title': name, 'ratio': '16:9'})
                child = resources.enter_context(StudioServer(Studio(work), handler=self.RequestHandlerClass))
                thread = threading.Thread(target=child.serve_forever, args=(0.2,), daemon=True)
                thread.start()
                resources.callback(thread.join)
                resources.callback(child.shutdown)
                self._resources = resources.pop_all()
                self.project = child
            return child.url

    def server_close(self):
        with self._lock:
            self._closed = True
            self._resources.close()
        super().server_close()
