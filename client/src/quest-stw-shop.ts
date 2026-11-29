const featherShops = [
  {floor:5001, x:25, y:13, id:13065, destination:"福尔德村"},
  {floor:5106, x:16, y:13, id:13067, destination:"达那村"},
];

export function stwShopPurchase(floor: number, x: number, y: number, index: number, quantity: number) {
  if (index !== 1 || quantity !== 1) return undefined;
  const shop = featherShops.find(shop => shop.floor === floor && shop.x === x && shop.y === y);
  if (!shop) return undefined;
  return {
    npc: {x, y:y-1, title:"巫女"},
    item: {id:shop.id, name:"精灵的羽毛", image:24076, price:2000, info:`可单人瞬间飞行至${shop.destination}`},
  };
}
