import * as THREE from "three";
import { spawnLabel, updateLabel } from "../engine/3dSpawn";
import type { SceneContext } from "../engine/stateInit";
import type { Timeline, TimelineAnimation } from "../engine/timeline";

/**
 * The screen-space layer: the hit flash and the round card. Both are drawn over everything in
 * the scene, so the shotgun can never cut into a label.
 */
export type Overlay = {
	/** Red flash when the player takes a hit. */
	hit(seconds: number, animation: TimelineAnimation): Promise<void>;
	/** Round or match card: green for a win, black for a loss. */
	result(won: boolean, matchOver: boolean, seconds: number, fade: number, animation: TimelineAnimation): Promise<void>;
	/** Drops the overlay and the card instantly, for a sync. */
	reset(): void;
};

const HIT_COLOR = "#5c0a0a";
const WIN_COLOR = "#0d2f14";
const LOSS_COLOR = "#000000";
/** How much of the screen the tint covers when fully faded in. */
const TINT_STRENGTH = 0.35;

export function createOverlay(ctx: SceneContext, timeline: Timeline): Overlay {
	// Full-view plane under the camera; its opacity is the strength of every screen tint.
	const material = ctx.touch(new THREE.MeshBasicMaterial({
		color: 0x000000,
		transparent: true,
		opacity: TINT_STRENGTH,
		depthTest: false,
		depthWrite: false,
	}));
	const screen = new THREE.Mesh(ctx.touch(new THREE.PlaneGeometry(2, 2)), material);
	screen.name = "screen";
	screen.position.set(0, 0, -0.5);
	screen.renderOrder = 999;
	// Hidden from the start: a 2x2 plane half a metre from the eye covers the whole viewport, so an
	// untinted one would read as a dark filter over everything.
	screen.visible = false;
	ctx.camera.add(screen);
	ctx.touch({ dispose() { screen.removeFromParent(); } });

	const card = spawnLabel(ctx, {
		text: "ROUND WON",
		background: "rgba(12, 12, 16, 0.72)",
		color: "#b7f5bf",
		scale: 0.5,
	});
	card.name = "round result";
	card.position.set(0, 0.1, -1.6);
	card.visible = false;
	// Like the HUD it belongs to the screen, not the world: no depth test, drawn last.
	card.material.depthTest = false;
	card.material.depthWrite = false;
	card.renderOrder = 1000;
	ctx.camera.add(card);
	ctx.touch({ dispose() { card.removeFromParent(); } });

	const view = new THREE.Vector2();

	const update = (): void => {
		ctx.camera.getViewSize(0.5, view);
		screen.scale.set(view.x / 2, view.y / 2, 1);

		ctx.camera.getViewSize(1.6, view);
		const image = card.material.map!.image as HTMLCanvasElement;
		const ratio = image.width / image.height;
		const scale = Math.min(0.5, view.x * 0.85 / ratio, view.y * 0.6);
		card.scale.set(scale * ratio, scale, 1);
		screen.updateMatrixWorld();
		card.updateMatrixWorld();
	};

	// Laid out right before drawing, so zoom, resize and label changes are always current.
	screen.onBeforeRender = update;
	card.onBeforeRender = update;

	return {
		async hit(seconds, animation): Promise<void> {
			material.color.set(HIT_COLOR);
			animation.opacity(screen, 0);
			screen.visible = true;
			ctx.invalidate();
			await animation.fade(screen, "in", seconds * 0.25);
			if (!animation.active()) return;
			await animation.fade(screen, "out", seconds * 0.75);
			if (!animation.active()) return;
			screen.visible = false;
			ctx.invalidate();
		},
		async result(won, matchOver, seconds, fade, animation): Promise<void> {
			updateLabel(card, {
				text: matchOver ? (won ? "YOU WIN" : "YOU DIED") : (won ? "ROUND WON" : "ROUND LOST"),
				color: won ? "#b7f5bf" : "#ff7777",
			});
			material.color.set(won ? WIN_COLOR : LOSS_COLOR);
			animation.opacity(screen, 0);
			animation.opacity(card, 0);
			screen.visible = true;
			card.visible = true;
			ctx.invalidate();
			await Promise.all([
				animation.fade(screen, "in", fade),
				animation.fade(card, "in", fade),
			]);
			if (!animation.active()) return;
			await animation.wait(seconds);
			if (!animation.active()) return;
			// A finished match keeps the card up; the React layer takes over from there.
			if (matchOver) return;
			await Promise.all([
				animation.fade(screen, "out", fade),
				animation.fade(card, "out", fade),
			]);
			if (!animation.active()) return;
			screen.visible = false;
			card.visible = false;
			ctx.invalidate();
		},
		reset(): void {
			screen.visible = false;
			card.visible = false;
			material.color.set(LOSS_COLOR);
			timeline.opacity(card, 1);
			timeline.opacity(screen, 0);
			ctx.invalidate();
		},
	};
}
