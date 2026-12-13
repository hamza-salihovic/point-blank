import * as THREE from "three";
import { spawnModel } from "../engine/3dSpawn";
import type { SceneContext } from "../engine/stateInit";
import { createCanisters } from "./canister";
import shotgunUrl from "../../assets/models/Shotgun.glb?url"

// The chamber in the gun's own space; the barrel points along the gun's local +X.
const CHAMBER = new THREE.Vector3(0, 0.54, 0);

export type Shotgun = {
	group: THREE.Group;
	params: {
		blastIntensity: number;
		blastDuration: number;
		gunPosX: number,
		gunPosY: number,
		gunPosZ: number,
		gunRotateX: number,
		gunRotateY: number,
		gunRotateZ: number,
	};
	blast(live: boolean): void;
	update(dt: number): boolean;
};

export function createShotgun(ctx: SceneContext): Shotgun {
	const group = spawnModel(ctx, shotgunUrl, {scale: 1, renderorder: 10});
	group.name = "shotgun";
	// Parented to the camera so the gun stays in the player's hands.
	group.position.set(-0.24, -0.66, -0.85);
	ctx.camera.add(group);
	ctx.touch({ dispose() { group.removeFromParent(); } });

	const flash = ctx.touch(new THREE.PointLight("#ffd9a8", 0, 9, 2));
	flash.name = "light blast";
	// Barrel tip in the model's own space: the GLB spans X -1.23..1.03, muzzle ring at (1.03, 0.54).
	flash.position.set(1.2, 0.54, 0);
	group.add(flash);


	const BLAST_DURATION = 0.2;
	// Nothing is flashing until blast(). Starting at BLAST_DURATION would light the flash whenever
	// the GUI raises blastDuration above 0.2.
	let blastTime = Infinity;

	const canisters = createCanisters(ctx);

	// Hands a case to the pool from the chamber, heading down the barrel.
	const fire = (live: boolean): void => {
		group.updateWorldMatrix(true, false);
		const start = group.localToWorld(CHAMBER.clone());
		const direction = new THREE.Vector3(1, 0, 0).applyQuaternion(group.getWorldQuaternion(new THREE.Quaternion()));
		canisters.fire(live, start, direction);
	};

	const params = {
		blastIntensity: 120,
		blastDuration: BLAST_DURATION,
		gunPosX: group.position.x,
		gunPosY: group.position.y,
		gunPosZ: group.position.z,
		gunRotateX: 0,
		gunRotateY: 1.5,
		gunRotateZ: 0,
	};

	return {
		group,
		params,
		blast(live: boolean): void {
			blastTime = 0;
			fire(live);
		},
		update(dt: number): boolean {
			group.position.set(params.gunPosX,params.gunPosY,params.gunPosZ);
			group.rotation.x = params.gunRotateX;
			group.rotation.y = params.gunRotateY;
			group.rotation.z = params.gunRotateZ;

			const canistersChanged = canisters.update(dt);

			if (blastTime >= params.blastDuration) return canistersChanged;
			blastTime += dt;
			if (blastTime >= params.blastDuration) {
				flash.intensity = 0;
				return true;
			}
			flash.intensity = params.blastIntensity * Math.sin(Math.PI * (blastTime / params.blastDuration));
			return true;
		},
	};
}
