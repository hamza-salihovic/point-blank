import * as THREE from "three";
import { spawnBox, spawnPlane, spawnModel } from "../engine/3dSpawn";
import { psxify } from "../engine/psx";
import type { SceneContext } from "../engine/stateInit";
import tableUrl from "../../assets/models/Table.glb?url"

/**
 * Owns the industrial room shell, the table model, and every light.
 * `params` is what the GUI edits; `apply()` pushes it into the lights.
 */
export type Room = {
	group: THREE.Group;
	/** The table model, so the intro can fade it in on its own. */
	table: THREE.Group;
	params: {
		lampIntensity: number;
		lampColor: string;
		ambientIntensity: number;
		fillIntensity: number;
		flickerAmount: number;
		flickerSpeed: number;
	};
	apply(): void;
	/** 0..1 turn urgency for the lamp flicker. */
	setUrgency(value: number): void;
	update(dt: number): boolean;
};

export function createRoom(ctx: SceneContext): Room {
	const group = new THREE.Group();
	group.name = "room";
	ctx.scene.add(group);
	ctx.touch({ dispose() { group.removeFromParent(); } });

	// Room shell: floor, ceiling, back and two side walls.
	const floor = spawnPlane(ctx, 8, 10, "#232529");
	floor.rotation.x = -Math.PI / 2;
	floor.name = "floor";
	ctx.addStatic(floor);

	const ceiling = spawnPlane(ctx, 8, 10, "#191b1f");
	ceiling.rotation.x = Math.PI / 2;
	ceiling.position.y = 3.4;
	ceiling.name = "ceiling";

	const backWall = spawnPlane(ctx, 8, 3.4, "#3a3d44");
	backWall.position.set(0, 1.7, -5);
	backWall.name = "wall back";

	const leftWall = spawnPlane(ctx, 10, 3.4, "#34373e");
	leftWall.rotation.y = Math.PI / 2;
	leftWall.position.set(-4, 1.7, 0);
	leftWall.name = "wall left";

	const rightWall = spawnPlane(ctx, 10, 3.4, "#34373e");
	rightWall.rotation.y = -Math.PI / 2;
	rightWall.position.set(4, 1.7, 0);
	rightWall.name = "wall right";

	group.add(floor, ceiling, backWall, leftWall, rightWall);

	// The table: the model is already centred on the origin, so it only needs to enter the group.
	const table  = spawnModel(ctx, tableUrl, {scale: 1});
	table.name = "table";
	group.add(table);
	ctx.addStatic(table);

	// Hanging lamp above the table.
	const cord = spawnBox(ctx, [0.02, 0.3, 0.02], "#1c1e21");
	cord.name = "lamp cord";
	cord.position.set(0, 3.25, 0);
	group.add(cord);

	const shade = new THREE.Mesh(
		ctx.touch(new THREE.CylinderGeometry(0.12, 0.42, 0.24, 8, 1, true)),
		ctx.touch(new THREE.MeshStandardMaterial({
			color: "#3d4148",
			metalness: 0.6,
			roughness: 0.45,
			side: THREE.DoubleSide,
		})),
	);
	psxify(shade.material);
	shade.position.set(0, 3.02, 0);
	shade.name = "lamp shade";
	group.add(shade);

	const bulb = new THREE.Mesh(
		ctx.touch(new THREE.SphereGeometry(0.07, 8, 6)),
		ctx.touch(new THREE.MeshBasicMaterial({ color: "#ffd9a8" })),
	);
	psxify(bulb.material);
	bulb.name = "lamp bulb";
	bulb.position.set(0, 2.92, 0);
	group.add(bulb);

	// Lights: one lamp over the table, a dim ambient fill, and two coloured wall fills.
	const lamp = ctx.touch(new THREE.PointLight("#ffd9a8", 40, 12, 2.5));
	lamp.name = "light lamp";
	lamp.position.set(0, 2.9, 0);
	group.add(lamp);

	const ambient = ctx.touch(new THREE.AmbientLight("#8a93b5", 2));
	ambient.name = "light ambient";
	group.add(ambient);

	const fillLeft = ctx.touch(new THREE.PointLight("#ff3b30", 1, 10, 3));
	fillLeft.name = "light fill left";
	fillLeft.position.set(-3.4, 2.4, -3.5);
	group.add(fillLeft);

	const fillRight = ctx.touch(new THREE.PointLight("#3b7bff", 1, 10, 3));
	fillRight.name = "light fill right";
	fillRight.position.set(3.4, 2.4, -3.5);
	group.add(fillRight);

	let time = 0;
	let urgency = 0;
	// Last values pushed into the lamp; the update reports a change only when these move.
	let lastIntensity = -1;
	let lastColor = "";
	const params = {
		lampIntensity: lamp.intensity,
		lampColor: "#ffd9a8",
		ambientIntensity: ambient.intensity,
		fillIntensity: fillLeft.intensity,
		flickerAmount: 1,
		flickerSpeed: 37,
	};

	return {
		group,
		table,
		params,
		apply(): void {
			lamp.color.set(params.lampColor);
			ambient.intensity = params.ambientIntensity;
			fillLeft.intensity = params.fillIntensity;
			fillRight.intensity = params.fillIntensity;
		},
		setUrgency(value: number): void {
			urgency = Math.min(1, Math.max(0, value));
		},
		update(dt: number): boolean {
			time += dt;
			const speed = params.flickerSpeed * (1 + urgency * 1.6);
			const strength = params.flickerAmount * (1 + urgency * 1.8);
			const flicker = 0.05 * Math.sin(time * speed) + 0.05 * Math.sin(time * speed * 1.43);
			const brightness = 1 - strength * flicker;
			const intensity = params.lampIntensity * brightness;
			// With the flicker off this settles to one value and stops asking for frames.
			if (intensity === lastIntensity && params.lampColor === lastColor) return false;
			lastIntensity = intensity;
			lastColor = params.lampColor;
			lamp.intensity = intensity;
			bulb.material.color.set(params.lampColor).multiplyScalar(brightness);
			return true;
		},
	};
}
