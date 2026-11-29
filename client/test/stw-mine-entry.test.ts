import test from 'node:test';
import assert from 'node:assert/strict';
import { scanStwScript } from '../tools/stw-script.ts';

const route = ['地图 300', '坐标 444 495', '坐标 444 494', '地图 31201', '坐标 23 42', '结束'];

test('the Ford mine route keeps the blocked transfer on its physical source line', () => {
  const result = scanStwScript(route.join('\n'));
  assert.equal(result.candidate, undefined);
  const [transfer] = result.lines.filter(line => line.status === 'blocked');
  assert.equal(transfer?.line, 4);
  assert.equal(transfer.command, '地图');
  assert.match(transfer.reason ?? '', /31205.*走失的格鲁西斯/);
});

test('the Ford mine transfer restriction leaves other map and coordinate sequences alone', () => {
  const edits = [
    [0, '地图 301'], [1, '坐标 444 496'], [2, '坐标 445 494'], [3, '地图 31202'], [4, '坐标 23 43'],
  ] as const;
  for (const [index, text] of edits) {
    const changed = [...route];
    changed[index] = text;
    assert.ok(scanStwScript(changed.join('\n')).candidate, text);
  }
});
