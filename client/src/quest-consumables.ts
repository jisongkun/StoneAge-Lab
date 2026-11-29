import { simplifyCharacters } from './localization.ts';

// Exact names and IDs from this server's itemset6.txt. Addexp consumes one;
// WaterWordStatus consumes the entire stack and rejects an active water buff.
const items: Readonly<Record<number, readonly [string, 'one' | 'stack']>> = {
  20577: ['智慧之果1', 'one'], 24144: ['智慧之果1', 'one'],
  20579: ['智慧之果2', 'one'], 24145: ['智慧之果2', 'one'],
  20580: ['聪明的豆子3', 'one'],
  1721: ['鱼鳃草', 'stack'], 1722: ['水肺草', 'stack'], 1723: ['氧气草', 'stack'],
};
export function consumableMode(id: number, name: string, literal: string): 'one' | 'stack' | undefined {
  const entry = items[id];
  return entry && entry[0] === simplifyCharacters(name) && entry[0] === simplifyCharacters(literal) ? entry[1] : undefined;
}
export function mayMatchConsumable(literal: string, mode?: 'one' | 'stack'): boolean {
  return Object.values(items).some(([name, itemMode]) => name === simplifyCharacters(literal) && (mode === undefined || mode === itemMode));
}
