/** Alternate original interactions for fixed WarpMan NPCs already present on this server. */
const guards = [
  {floor:'100',point:'278 326',direction:'北',say:'让开',click:'232 310',destination:'11201',npc:'278,325',text:'你进入这个洞窟',prior:'对话 脚本目标打年代久远的壳，玄黄洞窟7楼54-65龟之盾'},
  {floor:'200',point:'73 697',direction:'北',say:'让开',click:'235 310',destination:'21201',npc:'73,696',text:'看来你进入这个洞窟',prior:'对话 脚本目标打有光晕的红石，碧清洞窟55-65加格'},
  {floor:'100',point:'411 339',direction:'东',say:'让开',click:'237 311',destination:'10601',npc:'412,339',text:'你是不是也想来这大捞一笔啊？',prior:'清屏'},
  {floor:'200',point:'73 697',direction:'北',say:'让我进去',dialog:'',click:'248 318',destination:'21201',npc:'73,696',text:'看来你进入这个洞窟'},
  {floor:'100',point:'278 326',direction:'北',say:'我要进去',dialog:'',click:'238 317',destination:'11201',npc:'278,325',text:'你进入这个洞窟'},
  {floor:'30502',point:'44 41',direction:'东',say:'我要进去',dialog:'',click:'235 317',destination:'30001',npc:'45,41',text:'你进入这个洞窟'},
  {floor:'704',point:'309 93',say:'这里以变成很危险的地方',click:'245 315',destination:'7402',npc:'310,93',text:'这里已变成很危险的地方，不过以你的能力，应该可以应付吧。'},
  {floor:'704',point:'309 93',say:'芝麻番茄西瓜~~开门',dialog:'这里已变',click:'238 313',destination:'7402',npc:'310,93',text:'这里已变成很危险的地方，不过以你的能力，应该可以应付吧。'},
  // SBC clerk: FREE:LV>0, WARP:10919,17,14; PartyMsg rejects parties.
  {floor:'10918',point:'9 23',direction:'东',say:'我要进去教训一下他',dialog:'',click:'237 312',destination:'10919',npc:'10,23',text:'欢迎来到萨伊那斯饲育员委员会。',preserveSay:true},
] as const;

/** Return zero-based physical source lines and their native replacements. */
export function knownWarpmanReplacements({normalized, commands, prevNonblank, previousAction, nextAction}: {
  normalized: readonly string[];
  commands: readonly (RegExpExecArray | null)[];
  prevNonblank(index: number): number;
  previousAction(index: number): number;
  nextAction(index: number): number;
}): Map<number, string> {
  const result = new Map<number, string>();
  for (const [index, command] of commands.entries()) {
    if (command?.[1] !== '对话') continue;
    for (const guard of guards) {
      if (command[2] !== guard.say) continue;
      let position = previousAction(index);
      let direction: string | undefined;
      if (commands[position]?.[1] === '人物方向') {
        direction = commands[position]?.[2];
        position = previousAction(position);
      }
      if (direction !== ('direction' in guard ? guard.direction : undefined) ||
          commands[position]?.[1] !== '坐标' || commands[position][2] !== guard.point) continue;

      let previous = prevNonblank(position);
      let foundPrior = false;
      while (previous >= 0) {
        if ('prior' in guard && normalized[previous].trim() === guard.prior) {
          if (foundPrior) break;
          foundPrior = true;
        } else if (!['坐标', '延迟', '人物方向'].includes(commands[previous]?.[1] ?? '')) {
          break;
        }
        previous = prevNonblank(previous);
      }
      if (commands[previous]?.[1] !== '地图' || commands[previous][2] !== guard.floor ||
          ('prior' in guard && !foundPrior)) continue;

      let click = nextAction(index);
      let dialog = -1;
      if ('dialog' in guard) {
        if (commands[click]?.[1] !== '对话框' || (commands[click][2] ?? '') !== guard.dialog) continue;
        dialog = click;
        click = nextAction(dialog);
      }
      if (commands[click]?.[1] !== '左按' || commands[click][2] !== guard.click) continue;
      const map = nextAction(click);
      if (commands[map]?.[1] !== '地图' || commands[map][2] !== guard.destination ||
          /^(?:正确|错误)(?:跳转|调用)$/u.test(commands[nextAction(map)]?.[1] ?? '')) continue;

      result.set(index, `waitmap(${guard.floor},5000)\n${"preserveSay" in guard ? `say ${guard.say}\n` : ""}dir(${guard.npc})`);
      if (dialog >= 0) result.set(dialog, '');
      result.set(click, `waitdlg(${JSON.stringify(guard.text)},5000)\nbutton("YES")`);
      break;
    }
  }
  return result;
}
