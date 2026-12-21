"""Build the installable XPI without fetching dependencies."""
import argparse
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
ADDON = ROOT / 'addon'

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    output = parser.parse_args().output
    manifest = json.loads((ADDON / 'manifest.json').read_text(encoding='utf8'))
    assert manifest['browser_specific_settings']['gecko']['id'] == 'erechnungsmanager-lokal@local.invalid'
    assert manifest['version'] == '1.1.2'
    assert 'experiment_apis' not in manifest
    assert all('://' not in p and p != '<all_urls>' for p in manifest['permissions'])
    assert not (ADDON / 'api').exists()
    assert output.suffix.lower() == '.xpi'
    with ZipFile(output, 'x') as package:
        for source in sorted(ADDON.rglob('*')):
            if not source.is_file() or any(part.startswith('.') for part in source.relative_to(ADDON).parts):
                continue
            name = source.relative_to(ADDON).as_posix()
            member = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            member.external_attr = 0o644 << 16
            package.writestr(member, source.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)

if __name__ == '__main__':
    main()
