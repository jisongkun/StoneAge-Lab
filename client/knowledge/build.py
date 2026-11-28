#!/usr/bin/env python3
"""Rebuild the offline catalog from curated TSVs and the checked-in game data.

Run from any directory: python3 client/knowledge/build.py [path-to-go]
The Go toolchain specified by server/go.mod is required; no network sources are fetched.
"""
import csv
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent


def rows(name):
    with (HERE / 'input' / name).open(encoding='utf-8', newline='') as f:
        return [{key: value or '' for key, value in row.items()}
                for row in csv.DictReader(f, delimiter='\t')]


def write(name, obj):
    (HERE / name).write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')


def main():
    go = sys.argv[1] if len(sys.argv) > 1 else 'go'
    env = {**os.environ, 'GOTOOLCHAIN': 'local', 'GOPROXY': 'off', 'GOSUMDB': 'off'}
    game = json.loads(subprocess.check_output([go, 'run', './cmd/knowledge-export', str(ROOT / 'gamedata')], cwd=ROOT / 'server', env=env))
    source_rows = rows('sources.tsv')
    sources_by_id = {}
    for row in source_rows:
        row['entryIds'] = row['entryIds'].split(',')
        if not row['reason']:
            del row['reason']
        for entry_id in row['entryIds']:
            sources_by_id.setdefault(entry_id, []).append({'label': row['title'], 'url': row['url']})
    guides = []
    for row in rows('guides.tsv'):
        sections = [{'title': name, 'text': row[key]} for name, key in [('前置与准备', 'requirement'), ('流程', 'route'), ('收益', 'reward'), ('补充与差异', 'note')] if row[key]]
        entry = {'id': row['id'], 'category': row['category'], 'era': row['era'], 'title': row['title'],
                 'aliases': row['aliases'].split('／') if row['aliases'] else [], 'summary': row['route'],
                 'sections': sections, 'sources': sources_by_id.get(row['id'], [])}
        if row['questLogId']:
            entry['local'] = {'questLogId': int(row['questLogId'])}
            if row['events']:
                entry['local']['events'] = [int(event) for event in row['events'].split(',')]
        guides.append(entry)
    entries = guides + game
    ids = {e['id'] for e in entries}
    if len(ids) != len(entries) or any(i not in ids for s in source_rows for i in s['entryIds']):
        raise ValueError('duplicate or missing entry ID')
    for entry in entries:
        if not entry['sources'] or not entry['sections']:
            raise ValueError('missing content or sources: ' + entry['id'])
    write('catalog.json', {'version': 1, 'entries': entries})
    write('coverage.json', {'version': 1, 'entries': [{'id': e['id'], 'status': 'ready'} for e in entries], 'sources': source_rows})


if __name__ == '__main__':
    main()
