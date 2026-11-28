#!/usr/bin/env python3
"""Rebuild the offline catalog from curated TSVs and the checked-in game data.

Run from any directory: python3 client/knowledge/build.py [path-to-go]
The Go toolchain specified by server/go.mod is required; no network sources are fetched.
"""
import csv
import json
import os
import re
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
    # Historical STW positions describe old client navigation, not teleport actions.
    # Keep a floor only when its current exported map agrees and each point is in bounds.
    map_sections = {int(m.group(1)): section
                    for entry in game if entry['category'] == '地图'
                    for section in entry['sections']
                    if (m := re.search(r'（(\d+)）$', section['title']))}
    landmark_groups = {}
    for row in rows('stw-landmarks.tsv'):
        floor, x, y, wx, wy = (int(row[k]) for k in ('floor', 'x', 'y', 'warp_x', 'warp_y'))
        current = map_sections.get(floor)
        size = re.search(r'地图宽 (\d+) 格、高 (\d+) 格', current['text']) if current else None
        if not size or current['title'] != f"{row['map']}（{floor}）" or not (0 <= x < int(size[1]) and 0 <= y < int(size[2])) or abs(x-wx) + abs(y-wy) > 1:
            raise ValueError('historical landmark no longer matches current map: ' + row['row'])
        landmark_groups.setdefault(floor, []).append(row)
    historical_source = {'label': '8.0 客户端 · STW1.13/SACH.txt 顺移坐标（摘录）', 'url': 'repo:/client/knowledge/input/stw-landmarks.tsv'}
    native_source = {'label': '本服原生换图点配置', 'url': 'repo:/gamedata/npc'}
    landmarks = []
    for floor, locations in sorted(landmark_groups.items()):
        map_name = locations[0]['map']
        landmarks.append({'id': f'stw-landmarks-{floor}', 'category': '地图', 'era': '历史 8.0',
                          'title': f'历史地点目录 · 编号 {floor} · {map_name}', 'aliases': [],
                          'summary': '旧客户端地点索引；仅列本服地图中与换图格重合或相邻的记录。不提供瞬移，历史名称及路线条件未逐一核实。',
                          'sections': [{'title': f"{r['name']}（{r['row']}）",
                                        'text': f"{r['map']}（{floor}）：历史坐标 ({r['x']},{r['y']})；本服换图格 ({r['warp_x']},{r['warp_y']})。历史名称仅供参考；换图可能有条件。配置：gamedata/npc/{r['warp_source']}。"}
                                       for r in locations],
                          'sources': [historical_source, native_source]})
    if landmarks:
        source_rows.append({'collection': '8.0 客户端地点索引', 'url': historical_source['url'], 'title': historical_source['label'],
                            'entryIds': [e['id'] for e in landmarks], 'status': 'needs-check',
                            'reason': '仅核对地图、范围和换图格邻近关系；历史名称、路线条件未逐一核实。'})
    entries = guides + game + landmarks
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
