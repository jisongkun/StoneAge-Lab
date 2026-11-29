import assert from "node:assert/strict";
import test from "node:test";
import { Shop } from "../src/shop.ts";
import type { S2CShopWindow } from "../src/proto.gen.ts";

const buyList = (): S2CShopWindow => ({
  t: "ShopWindow", id: 7, seq: 200, mode: "buy", title: "巫女", items: [{ name: "精灵的羽毛", price: 2000, fame: -1, level: 1 }],
} as S2CShopWindow);

test("script buy uses the native reply for the exact visible list once", () => {
  const old = buyList(), current = buyList();
  const replies: [S2CShopWindow, string][] = [];
  const shop = new Shop({ gold: () => 3000, level: () => 1, freeSlots: () => 2, reply: (win, data) => replies.push([win, data]) });
  shop.show(old);
  shop.show(current);
  assert.equal(shop.buyFromScript(old, 1, 1), false);
  assert.equal(shop.buyFromScript(current, 1, 1), true);
  assert.equal(shop.open, false);
  assert.equal(shop.buyFromScript(current, 1, 1), false);
  assert.equal(replies.length, 1);
  assert.equal(replies[0][0], current);
  assert.equal(replies[0][1], "1|1");
});

test("script buy rejects a non-buy window, unavailable rows or a short purchase", () => {
  const buy = buyList();
  const shop = new Shop({ gold: () => 3000, level: () => 1, freeSlots: () => 1, reply: () => assert.fail("purchase sent") });
  shop.show({ ...buy, mode: "sell" });
  assert.equal(shop.buyFromScript(shop.win!, 1, 1), false);
  shop.show(buy);
  assert.equal(shop.buyFromScript(buy, 2, 1), false);
  assert.equal(shop.buyFromScript(buy, 1, 2), false);
  assert.equal(shop.buyFromScript(buy, 1, 1.5), false);
  assert.equal(shop.win, buy);
});

test("a script leaves a manual quantity selection open on the same shop window", () => {
  const buy = buyList();
  const replies: [S2CShopWindow, string, number | undefined][] = [];
  const shop = new Shop({ gold: () => 3000, level: () => 1, freeSlots: () => 1,
    reply: (win, data, button) => replies.push([win, data, button]) });
  shop.show(buy);
  shop["pick"](0, buy.items[0]);
  assert.equal(shop.closeFromScript(buy), false);
  assert.equal(shop.win, buy);
  assert.deepEqual(replies, []);
  shop.show(buy);
  assert.equal(shop.closeFromScript(buy), true);
  assert.equal(shop.open, false);
  assert.deepEqual(replies, [[buy, "", 2]]);
});
