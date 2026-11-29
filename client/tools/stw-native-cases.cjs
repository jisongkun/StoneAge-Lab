const {maxArchiveTravelSteps} = require('../src/quest-script.ts');

const routeKinds = new Set(['waitmap','walk','delay','say','assaTurn','assaQuickBattle','stwAutoEscape','goto','label','pause','end']);
const boundedInt = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

function planRoute(program) {
  const {steps,lines} = program ?? {};
  if (!Array.isArray(steps) || !Array.isArray(lines) || steps.length !== lines.length ||
      !steps.length || steps.length > maxArchiveTravelSteps || lines.some((line,i) => !boundedInt(line, lines[i-1] ?? 1, 1000000) ||
        (i > 0 && line === lines[i-1] && (i > 1 && lines[i-2] === line ||
          !['assaQuickBattle','stwAutoEscape'].includes(steps[i-1]?.kind) ||
          !['assaQuickBattle','stwAutoEscape'].includes(steps[i]?.kind) || steps[i-1].kind === steps[i].kind ||
          steps[i-1].enabled !== steps[i].enabled)))) {
    throw Error('Invalid compiled archive program.');
  }
  const unsupported = steps.findIndex(step => !routeKinds.has(step?.kind));
  if (unsupported >= 0) throw Error(`Archive route probe does not run ${steps[unsupported]?.kind ?? 'invalid steps'}.`);
  if (steps.find(step => step.kind !== 'stwAutoEscape' && step.kind !== 'assaQuickBattle')?.kind !== 'waitmap') throw Error('Archive route must begin with an explicit map.');

  const seen = new Set(), visitedLines = [], floorSequence = [];
  let index = 0, start, end, pauses = 0, waitingForManualAction = false;
  while (index < steps.length) {
    if (seen.has(index)) throw Error(`Archive route contains a loop at source line ${lines[index]}.`);
    seen.add(index);
    visitedLines.push(lines[index]);
    const step = steps[index];
    if (step.kind === 'waitmap') {
      if (!boundedInt(step.floor, 1, 65535) || !boundedInt(step.timeout, 1, 180000) || step.onTimeout !== undefined) {
        throw Error(`Unsupported map wait on source line ${lines[index]}.`);
      }
      if (floorSequence.at(-1) !== step.floor) {
        if (waitingForManualAction) throw Error(`Archive requires a manual map change after a pause at source line ${lines[index]}.`);
        floorSequence.push(step.floor);
        end = undefined;
      }
    } else if (step.kind === 'walk') {
      if (!boundedInt(step.x, 0, 1499) || !boundedInt(step.y, 0, 1499) || !boundedInt(step.timeout, 1, 180000)) {
        throw Error(`Invalid walk on source line ${lines[index]}.`);
      }
      waitingForManualAction = false;
      end = {floor:floorSequence.at(-1),x:step.x,y:step.y};
      start ??= end;
    } else if (step.kind === 'stwAutoEscape' || step.kind === 'assaQuickBattle') {
      if (typeof step.enabled !== 'boolean') throw Error(`Invalid setting on source line ${lines[index]}.`);
    } else if (step.kind === 'goto') {
      if (!boundedInt(step.target, 0, steps.length - 1)) throw Error(`Invalid jump on source line ${lines[index]}.`);
      index = step.target;
      continue;
    } else if (step.kind === 'pause') {
      pauses++;
      waitingForManualAction = true;
    } else if (step.kind === 'end') {
      break;
    }
    index++;
  }
  if (!start || start.floor !== floorSequence[0]) throw Error('Archive route needs a verifiable initial walking point.');
  // A script may end immediately after changing maps. In that case the
  // destination coordinates come from the server's actual EnterFloor frame.
  end ??= {floor:floorSequence.at(-1)};
  return {start,end,floorSequence,visitedLines,pauses,program};
}

function planStwProbes(report) {
  if (!Array.isArray(report?.files)) throw Error('Expected an offline STW scan report.');
  const files = report.files.filter(file => file?.group === 'stw' && file.status === 'candidate');
  if (!files.length) throw Error('The report has no compiled STW candidates.');
  return files.map((file,i) => {
    const probe = {id:`stw-${String(i+1).padStart(3,'0')}`,path:file.path,sha256:file.sha256};
    try {
      if (typeof file.path !== 'string' || !file.path || !/^[0-9a-f]{64}$/.test(file.sha256)) throw Error('Missing archive identity.');
      return {...probe,...planRoute(file.candidate)};
    } catch (error) {
      return {...probe,reason:error.message};
    }
  });
}

module.exports = {planStwProbes};
