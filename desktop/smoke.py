"""Exercise a frozen worker without activating the GUI or a browser."""
import json
import os
from pathlib import Path
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from urllib.request import Request, urlopen


def main():
    executable = Path(sys.argv[1]).resolve()
    root = Path(tempfile.mkdtemp(prefix='ashfall-frozen-'))
    env = {**os.environ, 'PATH': '/usr/bin:/bin', 'ASHFALL_HOME': str(root / 'home')}
    env.pop('PYTHONPATH', None)
    process = subprocess.Popen([str(executable), '--worker', str(root / 'Film тест'), '--sample'],
                               cwd=root, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                               stderr=subprocess.PIPE, text=True, start_new_session=True)
    events = queue.Queue()
    def read():
        for line in process.stdout:
            events.put(line)
    threading.Thread(target=read, daemon=True).start()
    try:
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            status = json.loads(events.get(timeout=90))
            if status.get('error'):
                raise RuntimeError(status['error'])
            if status.get('state') == 'ready':
                break
        else:
            raise RuntimeError('Worker never became ready')
        base = status['url'].replace('/field/', '')
        def get(route):
            with urlopen(base + route, timeout=5) as response:
                return json.load(response)
        with urlopen(status['url'], timeout=5) as response:
            assert response.status == 200
            assert b'<html' in response.read()
        catalog = get('/api/field/catalog')
        assert len(catalog['shots']) == 4
        docs = get('/api/field/workspace')['docs']
        film = next(doc for doc in docs if doc['kind'] == 'film')
        assert len(film['scenes']) == 3
        assert all('door' not in s['label'] for s in film['scenes'])
        request = Request(base + '/api/field/export',
                          data=json.dumps({'id': film['id'], 'rev': film['rev']}).encode(),
                          headers={'X-Studio': '1', 'Content-Type': 'application/json', 'Origin': base})
        with urlopen(request, timeout=5) as response:
            job = json.load(response)
        # Waiting must preserve the in-progress render and reject new writes.
        process.stdin.write('stop\n')
        process.stdin.flush()
        process.wait(timeout=90)
        assert process.returncode == 0, process.stderr.read()
        exports = list((root / 'Film тест' / 'exports').glob('*.mp4'))
        assert len(exports) == 1
        assert exports[0].stat().st_size > 1000
        probe = subprocess.run([shutil.which('ffprobe') or '/opt/homebrew/bin/ffprobe', '-v', 'error', '-show_entries',
                                'format=duration', '-of', 'json', str(exports[0])],
                               capture_output=True, text=True, check=True)
        assert 12 < float(json.loads(probe.stdout)['format']['duration']) < 14
        print(json.dumps({'result': 'passed', 'shots': len(film['scenes']), 'export': str(exports[0]),
                          'worker_exit': process.returncode, 'job': job['id']}))
    finally:
        if process.poll() is None:
            import signal
            os.killpg(process.pid, signal.SIGTERM)
            process.wait(timeout=10)
        for pipe in (process.stdin, process.stdout, process.stderr):
            pipe.close()


if __name__ == '__main__':
    main()
