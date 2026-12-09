#!/usr/bin/env python3
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import tempfile
import time
from urllib.parse import quote
from urllib.request import urlopen


ORIGIN = 'https://raw.githubusercontent.com/dabuniu1234-create/dnf70/'
REF_URL = 'https://api.github.com/repos/dabuniu1234-create/dnf70/git/ref/heads/deploy/dnf70'
SITE = Path('/var/www/dnf70')
HEALTH_URL = 'http://127.0.0.1/dnf70/'


def download(url):
    for attempt in range(3):
        try:
            with urlopen(url, timeout=20) as response:
                return response.read()
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2)


def publish():
    query = f'?minute={int(time.time()) // 60}'
    current = SITE / 'current'
    previous = current.readlink() if current.is_symlink() else None
    latest = download(ORIGIN + 'deploy/dnf70/manifest.sha256' + query)
    if previous == Path('releases') / sha256(latest).hexdigest():
        return

    commit = json.loads(download(REF_URL + query))['object']['sha']
    if not re.fullmatch(r'[0-9a-f]{40}', commit):
        raise ValueError('Invalid artifact commit')
    snapshot = ORIGIN + commit + '/'
    manifest = download(snapshot + 'manifest.sha256')
    target = Path('releases') / sha256(manifest).hexdigest()
    if target == previous:
        return

    files = {}
    for line in manifest.decode().splitlines():
        digest, name = line.split('  ', 1)
        name = name.removeprefix('./')
        path = PurePosixPath(name)
        if (not re.fullmatch(r'[0-9a-f]{64}', digest) or path.is_absolute()
                or '..' in path.parts or path.as_posix() != name
                or name in files or name == 'manifest.sha256'):
            raise ValueError(f'Invalid manifest entry: {line!r}')
        files[name] = digest
    if not {'index.html', 'tuning.json', 'version.txt'} <= files.keys():
        raise ValueError('Manifest is missing required site files')

    with tempfile.TemporaryDirectory(prefix='.incoming-', dir=SITE / 'releases') as temporary:
        work = Path(temporary)
        if not (SITE / target).exists():
            staging = work / 'files'
            staging.mkdir(mode=0o755)

            def fetch_file(entry):
                name, digest = entry
                source = current / name
                destination = staging / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                if source.is_file() and sha256(source.read_bytes()).hexdigest() == digest:
                    shutil.copyfile(source, destination)
                else:
                    content = download(snapshot + quote(name))
                    if sha256(content).hexdigest() != digest:
                        raise ValueError(f'Checksum mismatch: {name}')
                    destination.write_bytes(content)

            with ThreadPoolExecutor(max_workers=6) as workers:
                list(workers.map(fetch_file, files.items()))
            staging.rename(SITE / target)

        version = (SITE / target / 'version.txt').read_text().strip()
        if not re.fullmatch(r'[0-9a-f]{40}', version):
            raise ValueError('Invalid source commit')
        link = work / 'next'
        link.symlink_to(target)
        link.replace(current)
        try:
            download(HEALTH_URL)
            if download(HEALTH_URL + 'version.txt').decode().strip() != version:
                raise ValueError('Unexpected live source commit')
        except Exception:
            if previous is None:
                current.unlink()
            else:
                link.symlink_to(previous)
                link.replace(current)
            raise
    print(f'Deployed {version}')


if __name__ == '__main__':
    publish()
