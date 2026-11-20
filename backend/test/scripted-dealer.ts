import type { Shell } from "@pointblank/shared";
import type { Dealer } from "../src/game/match-engine";

// Deals the given loadouts in order, then keeps repeating the last one, whatever the bounds;
// the coin always lands on `coin`
export function scriptedDealer(loadouts: Shell[][], coin: 0 | 1 = 0): Dealer {
  let next = 0;
  return {
    dealLoadout: () => [...loadouts[Math.min(next++, loadouts.length - 1)]],
    flipCoin: () => coin,
  };
}
