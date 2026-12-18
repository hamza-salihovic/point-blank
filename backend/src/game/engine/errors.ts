/**
 * Thrown when the backend misuses the engine, for example by passing an
 * invalid config or terminating a match that has already ended.
 * Player mistakes are not errors: a rejected action returns an `ActionResult`.
 */
export class GameEngineError extends Error
{
	override name = "GameEngineError";
}
