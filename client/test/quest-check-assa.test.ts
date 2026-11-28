import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import type { PetInfo, PetSkill, S2CPets } from '../src/proto.gen.ts';

const skill = (slot: number, id: number): PetSkill => ({slot, id, name: '', memo: '', field: 0, target: 0, func: '', option: ''});
const pet = (slot: number, skills: PetSkill[] = []): PetInfo => ({slot, name: 'pet', freeName: '', sprite: 1, level: 1, exp: 0, nextExp: 0, hp: 1, maxHp: 1, atk: 1, def: 1, agi: 1, loyalty: 1, attrs: [], trans: 0, maxSkill: 7, skills, state: 'rest', canRename: false, rideable: false, items: [], guard: false, ext: {} as PetInfo['ext'], rideInfo: ''});
const pets = (entries: PetInfo[]): S2CPets => ({t: 'Pets', pets: entries, battle: -1, ride: -1});
function fixture(snapshot: S2CPets | null) {
 let current: QuestView = {floor: 1, x: 1, y: 1, moving: false, fighting: false, corrected: 0, dialog: null, pets: snapshot};
 const port: QuestPort = {view: () => current, walk: () => 'blocked', interact: () => null, reply: () => false, stop: () => {}};
 return {port, set: (next: S2CPets) => {current = {...current, pets: next};}};
}
async function run(source: string, port: QuestPort, onProgress?: (i: number) => void) {
 const program = parseQuestProgram(source), visited: number[] = [];
 await runQuestSteps(program.steps, port, new AbortController().signal, i => {visited.push(i); onProgress?.(i);}, program.lines);
 return visited;
}

test('pet skill checks compile verified slot ranges, exact skill IDs, and both branch forms', () => {
 const p = parseQuestProgram('check 宠物1,技能2,=,料理,+2\nend\ncheck 宠物5,技能7,=,加工,完成\nlabel 完成\nend');
 assert.deepEqual(p.steps[0], {kind: 'assaCheckPetSkill', petSlot: 0, skillSlot: 1, skillId: 201, target: 2, relative: true});
 assert.deepEqual(p.steps[2], {kind: 'assaCheckPetSkill', petSlot: 4, skillSlot: 6, skillId: 200, target: 3});
});

test('check branches only for the exact pet and skill slot and ID', async () => {
 const snapshot = pets([pet(0, [skill(1, 201), skill(3, 200)]), pet(1, [skill(2, 200)])]);
 for (const [condition, expected] of [
  ['宠物1,技能2,=,料理', [0,2]], ['宠物2,技能3,=,加工', [0,2]],
  ['宠物1,技能2,=,加工', [0,1]], ['宠物2,技能2,=,料理', [0,1]],
  ['宠物3,技能2,=,料理', [0,1]], ['宠物1,技能7,=,料理', [0,1]],
 ] as const) assert.deepEqual(await run(`check ${condition},+2\nend\nend`, fixture(snapshot).port), expected, condition);
 assert.deepEqual(await run('check 宠物1,技能2,=,料理,完成\nend\nlabel 完成\nend', fixture(snapshot).port), [0,2,3]);
});

test('check uses latest snapshot and Go omitted zero slots and empty arrays', async () => {
 const f = fixture(pets([]));
 const zeroPet = {...pet(0, [skill(0, 201)])} as Partial<PetInfo>;
 delete zeroPet.slot;
 const zeroSkill = {...zeroPet.skills![0]} as Partial<PetSkill>; delete zeroSkill.slot;
 zeroPet.skills = [zeroSkill as PetSkill];
 assert.deepEqual(await run('label start\ncheck 宠物1,技能1,=,料理,+2\nend\nend', f.port, i => {if (i === 0) f.set(pets([zeroPet as PetInfo]));}), [0,1,3]);
 assert.deepEqual(await run('check 宠物1,技能1,=,料理,+2\nend\nend', fixture({t:'Pets'} as S2CPets).port), [0,1]);
 const emptySkills = {...pet(0)} as Partial<PetInfo>; delete emptySkills.skills;
 assert.deepEqual(await run('check 宠物1,技能1,=,料理,+2\nend\nend', fixture(pets([emptySkills as PetInfo])).port), [0,1]);
});

test('check reports missing or corrupt snapshots instead of assuming false', async () => {
 const good = pet(0, [skill(1, 201)]);
 const invalid: unknown[] = [null, {t:'Pets', pets:null}, {t:'Pets', pets:{}}, {t:'Pets', pets:[null]}, pets([good, good]), pets([{...good, slot: 5}]), pets([{...good, skills:null} as unknown as PetInfo]), pets([{...good, skills:{} as PetSkill[]}]), pets([{...good, skills:[null] as unknown as PetSkill[]}]), pets([{...good, skills:[skill(1, 201), skill(1, 200)]}]), pets([{...good, skills:[skill(7, 201)]}]), pets([{...good, skills:[skill(1, -1)]}])];
 for (const value of invalid) await assert.rejects(run('check 宠物1,技能2,=,料理,+2\nend\nend', fixture(value as S2CPets | null).port), /宠物|技能/);
});

test('check rejects unsupported operands and preserves strict branch resolution', () => {
 for (const line of ['check 人物,LV,>=,20,+2', 'check 宠物1,LV,>=,20,+2', 'check 宠物0,技能1,=,料理,+2', 'check 宠物6,技能1,=,料理,+2', 'check 宠物1,技能0,=,料理,+2', 'check 宠物1,技能8,=,料理,+2', 'check 宠物1,技能1,!=,料理,+2', 'check 宠物1,技能1,=,合成,+2', 'check 宠物1,技能1,=,料理,+0', 'check 宠物1,技能1,=,料理,+2,extra', 'check 宠物1,技能1,=,料理,missing']) assert.throws(() => parseQuestProgram(`${line}\nend\nend`), /第 1 行/, line);
 assert.throws(() => parseQuestProgram('check 宠物1,技能1,=,料理,+2\n\' comment\nend'), /第 1 行/);
});
