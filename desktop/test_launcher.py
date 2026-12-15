"""Lifecycle checks use fictional workspaces and never start the native GUI."""
from contextlib import contextmanager
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from urllib.request import urlopen

MODULE = Path(__file__).with_name('launcher.py')


@contextmanager
def retained_workspace():
    # Preserve generated fixtures for inspection after a test run.
    yield tempfile.mkdtemp(prefix='ashfall-launcher-test-')


class LauncherTests(unittest.TestCase):
    def launch(self, root, *extra):
        process = subprocess.Popen([sys.executable, str(MODULE), '--worker', str(root), *extra],
                                   stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                   stderr=subprocess.PIPE, text=True)
        self.addCleanup(self.finish, process)
        return process

    @staticmethod
    def finish(process):
        if process.poll() is None:
            process.communicate('stop\n', timeout=15)
        for pipe in (process.stdin, process.stdout, process.stderr):
            pipe.close()

    def test_existing_workspace_serves_and_stops_without_changing_edits(self):
        from ashfall.field_store import Workspace
        with retained_workspace() as directory:
            root = Path(directory) / 'Project тест'
            work = Workspace(root)
            before = work.docs()
            process = self.launch(root)
            status = json.loads(process.stdout.readline())
            self.assertEqual(status['state'], 'ready')
            with urlopen(status['url'], timeout=3) as response:
                self.assertEqual(response.status, 200)
                self.assertIn(b'<html', response.read())
            with urlopen(status['url'].replace('/field/', '/api/field/workspace'), timeout=3) as response:
                self.assertEqual(json.load(response)['docs'], before)
            # A second launcher must not touch this live project.
            duplicate = self.launch(root)
            output, _ = duplicate.communicate(timeout=10)
            self.assertEqual(duplicate.returncode, 1)
            self.assertIn('already open', output)
            process.communicate('stop\n', timeout=10)
            self.assertEqual(process.returncode, 0)
            self.assertEqual(Workspace(root).docs(), before)
            with (root / '.ashfall.lock').open('a+') as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)

    def test_blank_project_creates_a_new_directory_only(self):
        from ashfall.field_store import Workspace
        with retained_workspace() as directory:
            root = Path(directory) / 'New project'
            process = self.launch(root, '--new')
            try:
                self.assertEqual(json.loads(process.stdout.readline())['state'], 'ready')
            finally:
                process.communicate('stop\n', timeout=10)
            self.assertEqual(Workspace(root).docs(), [])
            again = self.launch(root, '--new')
            again.communicate(timeout=10)
            self.assertEqual(again.returncode, 1)

    def test_sample_refuses_existing_directory(self):
        with retained_workspace() as directory:
            root = Path(directory)
            sentinel = root / 'keep.txt'
            sentinel.write_text('keep')
            process = self.launch(root, '--sample')
            process.communicate(timeout=10)
            self.assertEqual(process.returncode, 1)
            self.assertEqual(sentinel.read_text(), 'keep')
            self.assertFalse((root / 'studio.sqlite3').exists())

    def test_non_project_folder_is_not_initialized(self):
        with retained_workspace() as directory:
            root = Path(directory)
            process = self.launch(root)
            output, _ = process.communicate(timeout=10)
            self.assertEqual(process.returncode, 1)
            self.assertIn('studio.sqlite3', output)
            self.assertEqual(list(root.iterdir()), [])

    def test_host_tools_found_with_finder_path(self):
        spec = importlib.util.spec_from_file_location('launcher', MODULE)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        old = os.environ.get('PATH', '')
        try:
            os.environ['PATH'] = '/usr/bin:/bin'
            module.media_path()
            self.assertIn('/opt/homebrew/bin', os.environ['PATH'])
        finally:
            os.environ['PATH'] = old


if __name__ == '__main__':
    unittest.main()
