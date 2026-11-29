import assert from "node:assert/strict";
import test from "node:test";
import { marinusCookingRecipes, marinusCookingShops } from "../src/quest-marinus-recipes.ts";

test("the three one-counter dishes use the native stock and expected costs", () => {
  const cases = [
    ["marinus-fruit-plate", 12750, 29, [12150,12154,12158,12166,12170], [1,4,7,13,16], 25],
    ["marinus-seafood-new-year", 12913, 17, [12080,12064,12088,12076,12196], [19,3,27,15,30], 410],
    ["marinus-mirror-mochi", 12907, 37, [12145,12213,12217,12089], [7,23,30,19], 620],
  ] as const;
  for (const [key, productId, y, ids, indexes, cost] of cases) {
    const recipe = marinusCookingRecipes[key];
    assert.equal(recipe.productId, productId);
    assert.deepEqual(recipe.entrance, {floor:2009,x:25,y});
    assert.deepEqual(recipe.ingredients.map(i => i.id), ids);
    assert.deepEqual(recipe.ingredients.map(i => i.index), indexes);
    assert.equal(recipe.ingredients.reduce((sum,i) => sum+i.price,0), cost);
    for (const ingredient of recipe.ingredients) assert.equal(marinusCookingShops[ingredient.shop].y, y);
  }
});

test("every profile matches native product, shop stock, price, and material flags", async () => {
  const {readFileSync} = await import("node:fs");
  const decoder = new TextDecoder("gb18030", {fatal:true});
  const text = (path: string) => decoder.decode(readFileSync(path));
  const items = new Map<number, string[]>();
  for (const line of text("gamedata/item/itemset6.txt").split(/\r?\n/)) {
    const columns = line.split(",");
    if (columns.length > 103 && /^\d+$/.test(columns[16])) items.set(Number(columns[16]), columns);
  }
  const stocks = new Map<string, {ids:number[]; rate:number}>();
  for (const [name, shop] of Object.entries(marinusCookingShops)) {
    const config = text(`gamedata/npc/genout/ss_2009_27_${shop.y}`);
    const rate = Number(/^buy_rate:(.*)$/m.exec(config)![1]);
    const ids: number[] = [];
    for (const token of /^ItemList:(.*)$/m.exec(config)![1].trim().split(",")) {
      const [first, last] = token.split("-").map(Number);
      for (let id=first; id <= (last ?? first); id++) if (items.has(id)) ids.push(id);
    }
    stocks.set(name, {ids:ids.slice(0,32), rate});
  }
  const recipes = Object.values(marinusCookingRecipes);
  assert.equal(recipes.length, 30);
  assert.equal(new Set(recipes.map(r => r.sourceSuffix)).size, 30);
  for (const recipe of recipes) {
    const product = items.get(recipe.productId);
    assert.ok(product, recipe.title);
    assert.equal(product[0], recipe.title);
    assert.equal(product[93], "1", recipe.title);
    assert.ok(recipe.ingredients.length >= 2 && recipe.ingredients.length <= 5, recipe.title);
    assert.equal(new Set(recipe.ingredients.map(i => i.id)).size, recipe.ingredients.length, recipe.title);
    for (const ingredient of recipe.ingredients) {
      const item = items.get(ingredient.id), stock = stocks.get(ingredient.shop);
      assert.ok(item && stock, `${recipe.title}: ${ingredient.id}`);
      assert.equal(item[0], ingredient.name);
      assert.equal(item[19], "20");
      assert.equal(item[92], "1");
      assert.equal(Number(item[17]), ingredient.image);
      assert.equal(Number(item[18])*stock.rate, ingredient.price);
      assert.equal(stock.ids[ingredient.index-1], ingredient.id);
    }
  }
});

test("legacy counter mismatches route to the native shops holding those materials", () => {
  assert.deepEqual(marinusCookingRecipes["marinus-green-salad"].ingredients.slice(0,3).map(i => i.shop), ["vegetables", "vegetables", "vegetables"]);
  assert.deepEqual(marinusCookingRecipes["marinus-shellfish-rice"].ingredients.slice(0,2).map(i => i.shop), ["meat", "meat"]);
  assert.equal(marinusCookingRecipes["marinus-iron-oden"].ingredients[0].shop, "rice");
});
