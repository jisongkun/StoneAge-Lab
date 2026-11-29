export function stwShopPurchase(floor: number, x: number, y: number, index: number, quantity: number) {
  if (floor !== 5001 || x !== 25 || y !== 13 || index !== 1 || quantity !== 1) return undefined;
  return {
    npc: {x:25,y:12,title:"巫女"},
    item: {id:13065,name:"精灵的羽毛",image:24076,price:2000,info:"可单人瞬间飞行至福尔德村"},
  };
}
