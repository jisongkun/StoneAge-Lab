import assert from "node:assert/strict";
import test from "node:test";
import { parseQuestProgram } from "../src/quest-script.ts";
import { runQuestSteps, type QuestPort, type QuestView } from "../src/quest-runner.ts";
import type { InvItem, S2CInventory } from "../src/proto.gen.ts";

const fruit = "useitem ?智慧之果2";

function item(id = 20579, name = "智慧之果2", pile = 2, slot = 9): InvItem {
  return {
    slot, id, name, pile, image: 24236, memo: "", level: 0, type: 20,
    field: 0, target: 0, usable: true, equip: -1, params: "", damage: "",
    magic: "", magicMemo: "", magicMp: 0, magicField: 0, magicTarget: 0,
    magicDead: false, magicFunc: "", magicOption: "", flags: 0, alch: "", merged: false, jigsaw: "",
  };
}

const bag = (items: InvItem[]): S2CInventory => ({ t: "Inventory", gold: 0, items });

function setup(items: InvItem[]) {
  let state: QuestView = {
    floor: 1000, x: 1, y: 2, floorRevision: 1, corrected: 0,
    moving: false, fighting: false, dialog: null, inventory: bag(items),
  };
  let sends = 0;
  const port: QuestPort = {
    view: () => state,
    walk: () => "blocked",
    interact: () => null,
    reply: () => false,
    stop() {},
    useConsumableItem(inventory, chosen) {
      assert.equal(inventory, state.inventory);
      assert.ok(inventory.items.includes(chosen));
      sends++;
      return true;
    },
  };
  return {
    port,
    update(patch: Partial<QuestView>) { state = { ...state, ...patch }; },
    sends: () => sends,
  };
}

async function run(source: string, port: QuestPort, signal = new AbortController().signal) {
  const { steps, lines } = parseQuestProgram(source);
  await runQuestSteps(steps, port, signal, undefined, lines);
}

test("consumes one of the specifically allowed experience items and waits for confirmation", async () => {
  const fixture = setup([item()]);
  fixture.port.useConsumableItem = (_inventory, chosen) => {
    assert.equal(chosen.id, 20579);
    setTimeout(() => fixture.update({ inventory: bag([{ ...chosen, pile: 1 }]) }), 10);
    return true;
  };
  await run(`${fruit}\nend`, fixture.port);
});

test("water herbs consume the complete stack and reject an unrelated change", async () => {
  const herb = { ...item(1723, "氧气草", 3), type: 16 };
  const fixture = setup([herb]);
  fixture.port.useConsumableItem = () => {
    fixture.update({ inventory: bag([]) });
    return true;
  };
  await run("useitem ?氧气草", fixture.port);

  const altered = setup([herb, item(20579, "智慧之果2", 1, 10)]);
  altered.port.useConsumableItem = () => {
    altered.update({ inventory: bag([]) });
    return true;
  };
  await assert.rejects(run("useitem ?氧气草", altered.port), /消耗结果不符/);
});

test("rejects unsupported IDs, wrong names, ambiguity and missing items before sending", async () => {
  const invalidBags = [[], [item(123)], [item(24144)], [item(20579, "不同名字")],
    [item(), item(24145, "智慧之果2", 1, 10)], [item(20579, "智慧之果2", 2, 24)]];
  for (const entries of invalidBags) {
    const fixture = setup(entries);
    await assert.rejects(run(fruit, fixture.port));
    assert.equal(fixture.sends(), 0);
  }
  const fighting = setup([item()]);
  fighting.update({ fighting: true });
  await assert.rejects(run(fruit, fighting.port));
  assert.equal(fighting.sends(), 0);
});

test("stops when position changes or the server returns a different decrement", async () => {
  for (const patch of [{ x: 2, inventory: bag([item(20579, "智慧之果2", 1)]) }, { inventory: bag([]) }]) {
    const fixture = setup([item()]);
    fixture.port.useConsumableItem = () => {
      fixture.update(patch);
      return true;
    };
    await assert.rejects(run(fruit, fixture.port));
  }
});

test("accepts omitted empty inventory after consuming the last item", async () => {
  const herb = { ...item(1721, "鱼鳃草", 1), type: 16 };
  delete (herb as Partial<InvItem>).field;
  delete (herb as Partial<InvItem>).target;
  const fixture = setup([herb]);
  fixture.port.useConsumableItem = () => {
    fixture.update({ inventory: { t: "Inventory" } as S2CInventory });
    return true;
  };
  await run("useitem ?鱼鳃草", fixture.port);
});

test("rejects the separately numbered starred bean", async () => {
  const fixture = setup([item(28065, "*聪明的豆子3")]);
  await assert.rejects(run("useitem ?聪明的豆子3", fixture.port));
  assert.equal(fixture.sends(), 0);
});

test("does not accept an unrelated message as confirmation or resend after cancellation", async () => {
  const fixture = setup([item(20579, "智慧之果2", 1)]);
  fixture.port.useConsumableItem = () => {
    fixture.update({ inventory: { t: "Other", items: [] } as unknown as S2CInventory });
    return true;
  };
  await assert.rejects(run(fruit, fixture.port), /消耗结果不符/);

  const cancelled = setup([item()]);
  const controller = new AbortController();
  let sends = 0;
  cancelled.port.useConsumableItem = () => {
    sends++;
    controller.abort(new Error("cancelled"));
    return true;
  };
  await assert.rejects(run(fruit, cancelled.port, controller.signal), /cancelled/);
  assert.equal(sends, 1);
});

test('bare names consume only the exact known consumable and verify the actual decrement', async () => {
  const fixture=setup([item()]);
  fixture.port.useConsumableItem=(_bag,chosen)=>{fixture.update({inventory:bag([{...chosen,pile:1}])});return true;};
  await run('useitem 智慧之果2',fixture.port);
  const ambiguous=setup([item(),item(24145,'智慧之果2',1,10)]);
  await assert.rejects(run('useitem 智慧之果2',ambiguous.port),/唯一/);assert.equal(ambiguous.sends(),0);
});
