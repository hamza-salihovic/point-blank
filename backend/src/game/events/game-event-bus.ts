import { Injectable, Logger } from "@nestjs/common";
import type { GameEventListener, GameEventMap, GameEventName, GameEvents } from "./game-events";

/** One event to publish: its name and its payload. */
export type GameEventEntry = {
  readonly [K in GameEventName]: readonly [kind: K, event: GameEventMap[K]];
}[GameEventName];

// One per subscribe() call, so the same listener subscribed twice is two subscriptions,
// each with its own unsubscribe
type Subscription = { readonly listener: GameEventListener };

/**
 * The in-process bus behind {@link GameEvents}. Only `GameService` publishes; everyone else
 * injects `GAME_EVENTS` and subscribes.
 *
 * Listeners run synchronously, in subscription order. An event published from inside a listener
 * waits until every listener has seen the current one, so all listeners see every event in the
 * same order. Nothing a listener does, throwing or rejecting included, reaches the publisher.
 */
@Injectable()
export class GameEventBus implements GameEvents {
  private readonly logger = new Logger(GameEventBus.name);
  private readonly subscriptions = new Set<Subscription>();
  private readonly queue: GameEventEntry[] = [];
  private dispatching = false;

  subscribe(listener: GameEventListener): () => void {
    const subscription: Subscription = { listener };
    this.subscriptions.add(subscription);
    return () => {
      this.subscriptions.delete(subscription);
    };
  }

  publish<K extends GameEventName>(kind: K, event: GameEventMap[K]): void {
    this.publishAll([[kind, event] as GameEventEntry]);
  }

  /**
   * Publishes several events in order. Use it for events that belong together: a listener that
   * publishes from the first one can't get its own event in between.
   */
  publishAll(entries: readonly GameEventEntry[]): void {
    if (entries.length === 0) {
      return;
    }
    this.queue.push(...entries);
    if (this.dispatching) {
      this.logger.debug(
        `Queued ${entries.map(([kind]) => kind).join(", ")} until the current event is delivered`,
      );
      return;
    }
    this.dispatching = true;
    try {
      for (let entry = this.queue.shift(); entry; entry = this.queue.shift()) {
        this.dispatch(entry[0], entry[1]);
      }
    } finally {
      this.dispatching = false;
    }
  }

  // A listener subscribed during this event first hears the next one; one unsubscribed during
  // it hears nothing more, not even the rest of this one
  private dispatch<K extends GameEventName>(kind: K, event: GameEventMap[K]): void {
    for (const subscription of [...this.subscriptions]) {
      if (!this.subscriptions.has(subscription)) {
        continue;
      }
      const { listener } = subscription;
      try {
        // A method call, so a class that subscribed itself gets itself as `this`
        const result = listener[kind]?.(event);
        if (result != null && typeof (result as PromiseLike<void>).then === "function") {
          (result as PromiseLike<void>).then(undefined, (error: unknown) =>
            this.logger.error(`Match ${event.match.matchId}: a ${kind} listener failed`, error),
          );
        }
      } catch (error) {
        this.logger.error(`Match ${event.match.matchId}: a ${kind} listener failed`, error);
      }
    }
  }
}
