import type { Shell } from "@pointblank/shared";
import type { Dealer } from "../src/game/engine";

// Deals the given loadouts in order, then keeps repeating the last one, whatever the bounds;
// roll always returns `starter`
export function scriptedDealer(loadouts: Shell[][], starter: 0 | 1 = 0): Dealer {
  let next = 0;
  return {
    dealLoadout: () => [...loadouts[Math.min(next++, loadouts.length - 1)]],
    roll: () => starter,
  };
}
