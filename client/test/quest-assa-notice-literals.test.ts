import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { parseAssaNoticeLine, scanAssaScript } from '../src/quest-assa.ts';

test('print keeps word apostrophes and literal parenthesized coordinates', () => {
  for (const text of ["偶伍轉了，Let'go！", '脚本起点在【加加村】之坐标(94,97)', '从(1,2)到(3,4)']) {
    assert.deepEqual(parseAssaNoticeLine(`print ${text}`), {kind: 'print', text});
    const scan = scanAssaScript(`print ${text}`);
    assert.deepEqual(scan.instructions[0].args, [text]);
  }
});

test('print still rejects ambiguous punctuation and msg remains unchanged', () => {
  for (const line of ["print 'hello'", "print a'3", "print 1'a", "print a'中", "print a' b",
    'print (1,2),11', 'print (1,2,3)', 'print (1,)', 'print (x,2)', 'print 1,2', 'print 1,2,3',
    'print (1,2)|note', 'print (1,2);end', 'print (1,2)$x', 'msg Let\'go', 'msg (1,2)$x']) {
    assert.equal(parseAssaNoticeLine(line), null, line);
  }
  assert.deepEqual(parseAssaNoticeLine('msg 先确认|继续'), {kind: 'msg', text: '先确认\n继续'});
});

test('batch compiles the full print literal and still blocks options', () => {
  const root = mkdtempSync(join(tmpdir(), 'assa-notice-literals-'));
  try {
    const input = join(root, 'input'), output = join(root, 'output');
    mkdirSync(input);
    writeFileSync(join(input, 'a.txt'), "print 偶伍轉了，Let'go！\nend\n");
    writeFileSync(join(input, 'b.txt'), 'print 脚本起点在【加加村】之坐标(94,97)\nend\n');
    writeFileSync(join(input, 'c.txt'), 'print 坐标(94,97),11\nend\n');
    writeFileSync(join(input, 'd.txt'), 'print 请带上不可思议的贝壳,4\nend\n');
    execFileSync(process.execPath, [resolve('client/tools/quest-batch.ts'), '--assa', input, '--out', output]);
    const [a, b, c, d] = JSON.parse(readFileSync(join(output, 'report.json'), 'utf8')).files;
    assert.equal(a.status, 'candidate');
    assert.deepEqual(a.candidate.steps[0], {kind: 'assaPrint', text: "偶伍轉了，Let'go！"});
    assert.equal(b.status, 'candidate');
    assert.deepEqual(b.candidate.steps[0], {kind: 'assaPrint', text: '脚本起点在【加加村】之坐标(94,97)'});
    assert.equal(c.status, 'blocked');
    assert.equal(d.status, 'candidate');
    assert.deepEqual(d.candidate.steps[0], {kind: 'assaPrint', text: '请带上不可思议的贝壳', color: 4});
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
