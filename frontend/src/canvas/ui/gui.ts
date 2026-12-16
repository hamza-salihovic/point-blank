import GUI from "lil-gui";
import type { Room } from "../world/room";
import type { Dealer } from "../world/dealer";
import type { GunHolder, Shotgun } from "../world/shotgun";
import { DEFAULT_SEAT, seatPlayer, type seatParam } from "../world/seat";
import { psxSettings } from "../engine/psx";
import type { SceneContext } from "../engine/stateInit";
import type { GameScene, Side } from "../scene";
import type { PoseValues } from "../world/positions";

/** The whole lil-gui panel: light tuning for the room, and a button per scene-animation call. */
export function createGui(ctx: SceneContext, room: Room, dealer: Dealer, shotgunObj: Shotgun, scene: GameScene): GUI {
	const gui = new GUI({ title: "scene", width: 260 });

	// One button for every scene animation, so the whole match flow can be checked without a server.
	const api = gui.addFolder("scene api");
	const button = (label: string, action: () => unknown): void => {
		api.add({ [label]: action }, label);
	};
	button("intro", () => scene.intro());
	button("loadout 2 live / 3 blank", () => scene.showLoadout({ live: 2, blank: 3 }));
	button("pass gun → self", () => scene.passGun("self"));
	button("pass gun → opponent", () => scene.passGun("opponent"));
	button("aim self → opponent", () => scene.aim("self", "opponent"));
	button("aim self → self", () => scene.aim("self", "self"));
	button("aim opponent → opponent", () => scene.aim("opponent", "opponent"));
	button("aim opponent → self", () => scene.aim("opponent", "self"));
	button("fire live", () => scene.fire("live"));
	button("fire blank", () => scene.fire("blank"));
	button("shot self → opponent, live", () => scene.shot("self", "opponent", "live"));
	button("shot self → self, blank", () => scene.shot("self", "self", "blank"));
	button("shot opponent → self, live", () => scene.shot("opponent", "self", "live"));
	button("shot opponent → opponent, blank", () => scene.shot("opponent", "opponent", "blank"));
	button("hit self", () => scene.hit("self"));
	button("hit opponent", () => scene.hit("opponent"));
	button("round end: self wins", () => scene.roundEnd("self", false));
	button("round end: self wins, last", () => scene.roundEnd("self", true));
	button("round end: opponent wins", () => scene.roundEnd("opponent", false));
	button("round end: opponent wins, last", () => scene.roundEnd("opponent", true));
	button("opponent away", () => scene.setOpponentAway(true));
	button("opponent back", () => scene.setOpponentAway(false));
	button("sync self", () => scene.sync({ holder: "self", opponentAway: false }));
	button("sync opponent, away", () => scene.sync({ holder: "opponent", opponentAway: true }));

	api.add(scene.params, "fade", 0.05, 2, 0.01).name("fade s");
	api.add(scene.params, "handoff", 0.2, 1.5, 0.05).name("gun handoff s");
	api.add(scene.params, "loadout", 0.2, 6, 0.1).name("loadout s");
	api.add(scene.params, "aim", 0, 1.5, 0.01).name("aim s");
	api.add(scene.params, "settle", 0.05, 0.8, 0.01).name("recover s");
	api.add(scene.params, "hit", 0.05, 1.5, 0.01).name("hit s");
	api.add(scene.params, "roundEnd", 0.2, 4, 0.1).name("round end s");
	api.close();

	const applyLights = (): void => {
		room.apply();
		ctx.invalidate();
	};
	
	const lights = gui.addFolder("lights");
	lights.add(room.params, "lampIntensity", 0, 200, 1).name("lamp").onChange(applyLights);
	lights.addColor(room.params, "lampColor").name("lamp color").onChange(applyLights);
	lights.add(room.params, "ambientIntensity", 0, 20, 0.01).name("ambient").onChange(applyLights);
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
	render.close();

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
	shotgun.add(shotgunObj.params, "blastIntensity", 0, 300, 1).name("blast intensity").onChange(ctx.invalidate);
	shotgun.add(shotgunObj.params, "blastDuration", 0.05, 2, 0.01).name("blast duration").onChange(ctx.invalidate);

	const { pose, aim: aimValues } = shotgunObj.params;

	// Each folder edits the pose it names and then shows it, so a drag is visible even when the gun
	// is currently in another hand.
	const showPose = (holder: GunHolder): void => {
		shotgunObj.place(holder);
		ctx.invalidate();
	};
	const poseFolder = (label: string, holder: GunHolder, values: PoseValues): void => {
		const folder = shotgun.addFolder(label);
		const changed = (): void => showPose(holder);
		for (const key of ["x", "y", "z"] as const) {
			folder.add(values, key, -3, 3, 0.01).name(`position ${key}`).onChange(changed);
		}
		for (const key of ["rotX", "rotY", "rotZ"] as const) {
			folder.add(values, key, -Math.PI, Math.PI, 0.01).name(`rotate ${key.slice(3).toLowerCase()}`).onChange(changed);
		}
	};
	poseFolder("in hand", "self", pose.inHand);
	poseFolder("opponent hand", "opponent", pose.opponent);
	const onTable = shotgun.addFolder("on table");
	for (const key of ["x", "y", "z"] as const) {
		onTable.add(pose.onTable, key, -0.6, 0.6, 0.01).name(key === "y" ? "lift y" : `offset ${key}`).onChange(() => showPose("table"));
	}
	for (const key of ["rotX", "rotY", "rotZ"] as const) {
		onTable.add(pose.onTable, key, -Math.PI, Math.PI, 0.01).name(`rotate ${key.slice(3).toLowerCase()}`).onChange(() => showPose("table"));
	}
	onTable.close();

	// Each folder edits the complete world pose for one explicit shooter/target state.
	const aiming = shotgun.addFolder("aiming");
	const aimFolder = (label: string, shooter: Side, target: Side, values: PoseValues, open = false): void => {
		const folder = aiming.addFolder(label);
		for (const key of ["x", "y", "z"] as const) {
			folder.add(values, key, -3, 3, 0.01).name(`position ${key}`).onChange(() => scene.aimNow(shooter, target));
		}
		for (const key of ["rotX", "rotY", "rotZ"] as const) {
			folder.add(values, key, -Math.PI, Math.PI, 0.01)
				.name(`rotate ${key.slice(3).toLowerCase()}`)
				.onChange(() => scene.aimNow(shooter, target));
		}
		if (!open) folder.close();
	};
	aimFolder("self aims at opponent", "self", "opponent", aimValues.self.opponent, true);
	aimFolder("self aims at self", "self", "self", aimValues.self.self);
	aimFolder("opponent aims at self", "opponent", "self", aimValues.opponent.self);
	aimFolder("opponent aims at opponent", "opponent", "opponent", aimValues.opponent.opponent);

	const recoil = shotgun.addFolder("recoil");
	recoil.add(shotgunObj.params.recoil, "back", 0, 0.5, 0.005).name("kick back").onChange(ctx.invalidate);
	recoil.add(shotgunObj.params.recoil, "pitch", -0.6, 0.6, 0.005).name("muzzle rise").onChange(ctx.invalidate);
	recoil.add(shotgunObj.params.recoil, "roll", -0.6, 0.6, 0.005).name("roll").onChange(ctx.invalidate);
	recoil.add(shotgunObj.params.recoil, "kick", 0.01, 0.3, 0.005).name("kick s").onChange(ctx.invalidate);
	recoil.add(shotgunObj.params.recoil, "recover", 0.01, 0.5, 0.005).name("return s").onChange(ctx.invalidate);
	recoil.close();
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
	dealerFolder.close();

	return gui;
}
