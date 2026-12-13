import GUI from "lil-gui";
import type { Room } from "../world/room";
import type { Dealer } from "../world/dealer";
import type { Shotgun } from "../world/shotgun";
import { DEFAULT_SEAT, seatPlayer, type seatParam } from "../world/seat";
import { psxSettings } from "../engine/psx";
import type { SceneContext } from "../engine/stateInit";

/** The whole lil-gui panel: light tuning for the room. */
export function createGui(ctx: SceneContext, room: Room, dealer: Dealer, shotgunObj: Shotgun): GUI {
	const gui = new GUI({ title: "scene", width: 260 });

	const applyLights = (): void => {
		room.apply();
		ctx.invalidate();
	};
	
	const lights = gui.addFolder("lights");
	lights.add(room.params, "lampIntensity", 0, 200, 1).name("lamp").onChange(applyLights);
	lights.addColor(room.params, "lampColor").name("lamp color").onChange(applyLights);
	lights.add(room.params, "ambientIntensity", 0, 2, 0.01).name("ambient").onChange(applyLights);
	lights.add(room.params, "fillIntensity", 0, 100, 1).name("fills").onChange(applyLights);
	lights.add(room.params, "flickerAmount", 0, 5, 0.01).name("flicker").onChange(applyLights);
	lights.add(room.params, "flickerSpeed", 1, 100, 1).name("flicker speed").onChange(applyLights);
	lights.close();

	const shader = gui.addFolder("shader");
	shader.add(psxSettings, "pixelSize", 1, 36, 1).name("vertex snap").onChange(ctx.invalidate);
	shader.add(psxSettings, "jitter", 0, 0.01, 0.00001).name("vertex jitter").onChange(ctx.invalidate);
	shader.add(psxSettings, "affine", 0, 20, 0.1).name("texture warp").onChange(ctx.invalidate);
	shader.add(psxSettings, "colorLevels", 2, 50, 1).name("color levels").onChange(ctx.invalidate);
	shader.add(psxSettings, "dither", 0, 2, 0.0001).name("dither").onChange(ctx.invalidate);
	shader.close();

	const render = gui.addFolder("render");
	render.add(psxSettings, "renderScale", 1, 8, 1).name("resolution ÷").onChange(ctx.resize).listen();

	const shotgun = gui.addFolder("shotgun");
	shotgun.add({
		live: () => {
			shotgunObj.blast(true);
			ctx.invalidate();
		},
	}, "live").name("live shot");
	shotgun.add({
		blank: () => {
			shotgunObj.blast(false);
			ctx.invalidate();
		},
	}, "blank").name("blank shot");
	shotgun.add(shotgunObj.params, "blastIntensity", 0, 300, 1).name("blast intensity");
	shotgun.add(shotgunObj.params, "blastDuration", 0.05, 2, 0.01).name("blast duration");
	shotgun.add(shotgunObj.params, "gunPosX", -2, 2, 0.01).name("position x").onChange(ctx.invalidate);
	shotgun.add(shotgunObj.params, "gunPosY", -2, 2, 0.01).name("position y").onChange(ctx.invalidate);
	shotgun.add(shotgunObj.params, "gunPosZ", -3, 1, 0.01).name("position z").onChange(ctx.invalidate);
	shotgun.add(shotgunObj.params, "gunRotateX", -Math.PI, Math.PI, 0.01).name("rotate x").onChange(ctx.invalidate);
	shotgun.add(shotgunObj.params, "gunRotateY", -Math.PI, Math.PI, 0.01).name("rotate y").onChange(ctx.invalidate);
	shotgun.add(shotgunObj.params, "gunRotateZ", -Math.PI, Math.PI, 0.01).name("rotate z").onChange(ctx.invalidate);
	shotgun.close();
	
	// The panel needs plain numbers on a plain object; the camera is moved through seatPlayer
	// so the OrbitControls pivot and limits are rebuilt for the new position.
	const seat: seatParam = {
		x: ctx.camera.position.x,
		y: ctx.camera.position.y,
		z: ctx.camera.position.z,
		fov: ctx.camera.fov
	};
	const applySeat = (): void => {
		seatPlayer(ctx, seat);
		ctx.invalidate();
	};
	const player = gui.addFolder("player");
	player.add(seat, "x", -5, 5, 0.05).name("position x").onChange(applySeat);
	player.add(seat, "y", 0.3, 3, 0.05).name("position y").onChange(applySeat);
	player.add(seat, "z", -50, 50, 0.05).name("position z").onChange(applySeat);
	player.add(seat, "fov", 20, 150, 0.05).name("Fov").onChange(applySeat);
	player.add({
		reset: () => {
			Object.assign(seat, DEFAULT_SEAT);
			applySeat();
			for (const controller of gui.controllersRecursive()) controller.updateDisplay();
		},
	}, "reset").name("reset to defaults");
	player.close();

	const dealerFolder = gui.addFolder("dealer");
	dealerFolder.add(dealer.params, "spinSpeed", 0, 5, 0.05).name("spin speed").onChange(ctx.invalidate);
	dealerFolder.add(dealer.params, "bobSpeed", 0, 5, 0.05).name("bob speed").onChange(ctx.invalidate);
	dealerFolder.add(dealer.params, "bobAmplitude", 0, 0.3, 0.005).name("bob amplitude").onChange(ctx.invalidate);

	return gui;
}
