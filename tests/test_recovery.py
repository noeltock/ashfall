import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from ashfall.field_store import Workspace, editor_lock


class Recovery(unittest.TestCase):
    def test_upgrade_restore_and_lock(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with editor_lock(root):
                with self.assertRaises(ValueError), editor_lock(root):
                    pass
                work = Workspace(root)
                doc = work.save(dict(kind='film', id='start', scenes=[], title='A first draft'))
                with closing(work.connect()) as db:
                    db.execute('PRAGMA user_version=0')
            with editor_lock(root):
                upgraded = Workspace(root)
                upgraded.save(dict(doc, title='A second draft'))
                self.assertEqual(len(Workspace(root).docs()), 1)
            copy = root / 'copy'
            copy.mkdir()
            backup = next((root / 'backups').glob('before-*.sqlite3'))
            (copy / 'studio.sqlite3').write_bytes(backup.read_bytes())
            self.assertEqual(Workspace(copy).docs(), [doc])
            with closing(sqlite3.connect(work.db)) as db:
                db.execute('PRAGMA user_version=99')
            with self.assertRaises(ValueError):
                Workspace(root)
            self.assertEqual(len(list((root / 'backups').glob('studio-day-*'))), 1)
