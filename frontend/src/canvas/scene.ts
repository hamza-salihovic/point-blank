import type { Shell, ShellCounts } from "@pointblank/shared";
import { seatPlayer } from "./world/seat";
import { createDealer } from "./world/dealer";
import { initFunction } from "./engine/init";
import { createRoom } from "./world/room";
import { createShotgun, type Side } from "./world/shotgun";
import { createShots } from "./world/shots";
import { createLoadout } from "./world/loadout";
import { POSITIONS } from "./world/positions";
import { createOverlay } from "./ui/overlay";
import { stateInit } from "./engine/stateInit";
import { psxSettings } from "./engine/psx";
import { createTimeline } from "./engine/timeline";
import { createGui } from "./ui/gui";
import { whenLoaded } from "./engine/3dSpawn";

/** Who a shot belongs to. React maps player ids to a side; the scene never sees ids. */
export type { Side } from "./world/shotgun";

type SceneOptions = { onFps: (fps: number) => void; onShotFired?: (shell: Shell) => void; maxFps?: number; renderScale?: number; gui?: boolean };

/** Durations, in seconds, that the lil-gui exposes so the animations can be tuned. */
export type SceneTimings = {
	fade: number;
	handoff: number;
	loadout: number;
	aim: number;
	settle: number;
	hit: number;
	roundEnd: number;
};

export type SceneState = { holder: Side; opponentAway: boolean };

/**
 * The scene side of a match. Every animation returns a promise so the game layer can await it and
 * update the HUD afterwards; calls are queued and play one after another.
 */
export type GameScene = {
	params: SceneTimings;
	dispose(): void;
	intro(): Promise<void>;
	showLoadout(counts: ShellCounts): Promise<void>;
	passGun(to: Side): Promise<void>;
	aim(shooter: Side, target: Side): Promise<void>;
	/** Snaps to the aimed pose immediately, cancelling anything queued. For tuning. */
	aimNow(shooter: Side, target: Side): void;
	fire(shell: Shell): Promise<void>;
	hit(target: Side): Promise<void>;
	shot(shooter: Side, target: Side, shell: Shell): Promise<void>;
	roundEnd(winner: Side, matchOver: boolean): Promise<void>;
	setOpponentAway(away: boolean): void;
	setOpponentName(name: string): void;
	/** 0..1 health; adds vertex jitter as health drops. */
	setHealth(health: number): void;
	/** Visual turn urgency, 0..1. */
	setUrgency(value: number): void;
	/** Jumps to a state with no animation and resolves anything still queued. */
	sync(state: SceneState): void;
};

/**
 * Composition root. Build order: engine -> player seat -> room -> shotgun -> dealer -> screen layer.
 * Each animation lives in the module that owns what it moves; this file only wires match events to
 * them and advances the clock.
 */
export function createScene(canvas: HTMLCanvasElement, { onFps, onShotFired, maxFps, renderScale, gui: showGui = true }: SceneOptions): GameScene {
	const previousRenderScale = psxSettings.renderScale;
	const baseJitter = psxSettings.jitter;
	if (renderScale !== undefined) psxSettings.renderScale = renderScale;
	const ctx = stateInit(canvas);

	const params: SceneTimings = {
		fade: 0.25,
		handoff: 0.5,
		loadout: 6,
		aim: 0.45,
		settle: 0.18,
		hit: 0.3,
		roundEnd: 1.1,
	};

	seatPlayer(ctx, POSITIONS.seat, POSITIONS);
	const room = createRoom(ctx);
	const shotgun = createShotgun(ctx, POSITIONS);
	const dealer = createDealer(ctx, POSITIONS);
	const timeline = createTimeline();
	const overlay = createOverlay(ctx, timeline);
	const loadout = createLoadout(ctx, POSITIONS);
	const shots = createShots(ctx, shotgun, dealer, overlay, params, onShotFired ?? (() => {}));

	// Cancels queued work and puts the screen back to a neutral state, so a snap cannot land under a
	// half-finished animation or a hidden gun.
	const resetVisuals = (): void => {
		timeline.clear();
		loadout.clear();
		overlay.reset();
		shots.reset();
		// A cancelled intro may have left these part-way through a fade.
		for (const object of [dealer.group, room.table, shotgun.group]) {
			timeline.opacity(object, 1);
		}
	};

	const scene: GameScene = {
		params,
		dispose(): void {
			timeline.dispose();
			loadout.clear();
			ctx.renderer.setAnimationLoop(null);
			gui?.destroy();
			// LIFO: materials, geometries, listeners and the resize observer.
			for (let i = ctx.dispose.length - 1; i >= 0; i--) {
				try {
					ctx.dispose[i].dispose();
				} catch (error) {
					// eslint-disable-next-line no-console -- scene cleanup failures need a visible diagnostic
					console.warn("3D scene dispose step failed", error);
				}
			}
			psxSettings.renderScale = previousRenderScale;
			psxSettings.jitter = baseJitter;
		},
		intro: () => timeline.run(async (animation) => {
			overlay.reset();
			loadout.clear();
			shots.reset();
			shots.place("table");
			const objects = [dealer.group, room.table, shotgun.group];
			await Promise.all(objects.map(async (object) => {
				await whenLoaded(object);
				animation.opacity(object, 0);
			}));
			if (!animation.active()) return;
			ctx.invalidate();
			for (const object of [dealer.group, room.table, shotgun.group]) {
				await animation.fade(object, "in", params.fade);
				if (!animation.active()) return;
			}
		}),
		showLoadout: (counts) => timeline.run((animation) => loadout.show(counts, params.loadout, animation)),
		passGun: (to) => timeline.run((animation) => shots.passGun(to, animation)),
		aim: (shooter, target) => timeline.run((animation) => shots.aim(shooter, target, animation)),
		aimNow: (shooter, target) => {
			resetVisuals();
			shots.aimNow(shooter, target);
			ctx.invalidate();
		},
		fire: (shell) => timeline.run((animation) => shots.fire(shell, animation)),
		hit: (target) => timeline.run((animation) => shots.hit(target, animation)),
		shot: (shooter, target, shell) => timeline.run((animation) => shots.shot(shooter, target, shell, animation)),
		roundEnd: (winner, matchOver) => timeline.run((animation) =>
			overlay.result(winner === "self", matchOver, params.roundEnd, params.fade, animation)),
		setOpponentAway: (away) => {
			dealer.setAway(away);
			ctx.invalidate();
		},
		setOpponentName: (name) => {
			dealer.setName(name);
			ctx.invalidate();
		},
		setHealth(health: number): void {
			const missing = 1 - Math.min(1, Math.max(0, health));
			psxSettings.jitter = baseJitter + missing * 0.035;
			ctx.invalidate();
		},
		setUrgency(value: number): void {
			room.setUrgency(value);
			ctx.invalidate();
		},
		sync(state: SceneState): void {
			resetVisuals();
			shots.place(state.holder);
			dealer.setAway(state.opponentAway, true);
			ctx.invalidate();
		},
	};

	const gui = showGui ? createGui(ctx, room, dealer, shotgun, scene) : null;

	const updateScene = (dt: number): boolean => {
		const animated = timeline.update(dt);
		const dealerChanged = dealer.update(dt);
		const shotgunChanged = shotgun.update(dt);
		const roomChanged = room.update(dt);
		return animated || dealerChanged || shotgunChanged || roomChanged;
	};

	initFunction(ctx, onFps, updateScene, maxFps);

	return scene;
}
