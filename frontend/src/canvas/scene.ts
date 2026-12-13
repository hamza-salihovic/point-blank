import { seatPlayer } from "./world/seat";
import { createDealer } from "./world/dealer";
import { initFunction } from "./engine/init";
import { createRoom } from "./world/room";
import { createShotgun } from "./world/shotgun";
import { stateInit } from "./engine/stateInit";
import { psxSettings } from "./engine/psx";
import { createGui } from "./ui/gui";

type SceneOptions = { onFps: (fps: number) => void; maxFps?: number; renderScale?: number };

/**
 * Composition root. Build order: engine -> player seat -> room -> shotgun -> dealer -> GUI.
 * Everything the scene creates is disposed by `ctx.dispose` on unmount.
 */
export function createScene(canvas: HTMLCanvasElement, { onFps, maxFps, renderScale }: SceneOptions): () => void {
	psxSettings.renderScale = renderScale ?? 1;
	const ctx = stateInit(canvas);

	seatPlayer(ctx);
	const room = createRoom(ctx);
	const shotgun = createShotgun(ctx);
	const dealer = createDealer(ctx);
	const gui = createGui(ctx, room, dealer, shotgun);

	const updateScene = (dt: number): boolean => {
		const dealerChanged = dealer.update(dt);
		const shotgunChanged = shotgun.update(dt);
		const roomChanged = room.update(dt);
		return dealerChanged || shotgunChanged || roomChanged;
	};

	initFunction(ctx, onFps, updateScene, maxFps);

	return () => {
		ctx.renderer.setAnimationLoop(null);
		gui.destroy();
		// LIFO: materials, geometries, listeners and the resize observer.
		for (let i = ctx.dispose.length - 1; i >= 0; i--) {
			ctx.dispose[i].dispose();
		}
	};
}
