import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseQuestProgram } from '../src/quest-script.ts';

test('ASSA archive mode admits full programs through 512 steps without changing ordinary limits', () => {
  const script = 'delay 1\n'.repeat(127) + 'ifitem 1,=,空位,-1\nend';
  assert.throws(() => parseQuestProgram(script), /128/);
  const program = parseQuestProgram(script, {archiveAssa:true});
  assert.equal(program.steps.length, 129);
  assert.equal(program.lines[127], 128);
  assert.equal(parseQuestProgram('delay 1\n'.repeat(512), {archiveAssa:true}).steps.length, 512);
  assert.throws(() => parseQuestProgram('delay 1\n'.repeat(513), {archiveAssa:true}), /第 513 行.*512/);
  assert.throws(() => parseQuestProgram('delay 1\n'.repeat(512)+'goto missing', {archiveAssa:true}), /512/);
});

test('ASSA batch scanner uses its archive limit but still rejects oversized programs', () => {
  const root=mkdtempSync(join(tmpdir(),'assa-archive-next-wave-'));
  try {
    const input=join(root,'input'),out=join(root,'out'); mkdirSync(input);
    writeFileSync(join(input,'a.txt'),'delay 1\n'.repeat(127)+'ifitem 1,=,空位,-1\nend');
    writeFileSync(join(input,'b.txt'),'delay 1\n'.repeat(513));
    execFileSync(process.execPath,[resolve('client/tools/quest-batch.ts'),'--assa',input,'--out',out]);
    const [normal,oversized]=JSON.parse(readFileSync(join(out,'report.json'),'utf8')).files;
    assert.equal(normal.status,'candidate'); assert.equal(normal.candidate.steps.length,129);
    assert.equal(oversized.status,'blocked'); assert.match(oversized.reason,/第 513 行.*512/);
  } finally {rmSync(root,{recursive:true,force:true});}
});
