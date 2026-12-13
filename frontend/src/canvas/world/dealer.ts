import * as THREE from "three";
import { spawnLabel, spawnOrb } from "../engine/3dSpawn";
import type { SceneContext } from "../engine/stateInit";

/**
 * Owns the single dealer across the table: an orb with a face that turns and bobs,
 * with its label pinned in front of the face.
 */
export type Dealer = {
	group: THREE.Group;
	params: DealerParams;
	update(dt: number): boolean;
};

export type DealerParams = {
	spinSpeed: number;
	bobSpeed: number;
	bobAmplitude: number;
};

const POSITION = new THREE.Vector3(0, 1.5, -2.2);
const ORB_SCALE = 0.35;
const ORB_RADIUS = 1;
const FACE_Z = (ORB_RADIUS * ORB_SCALE) + 0.01; // the orb's surface, where the face sits

export function createDealer(ctx: SceneContext): Dealer {
	const group = new THREE.Group();
	group.name = "dealer";
	group.position.copy(POSITION);

	const pivot = new THREE.Group();
	const orb = spawnOrb(ctx, { color: "#cfd6e2" });
	orb.scale.setScalar(ORB_SCALE);
	orb.name = "dealer orb";
	pivot.add(orb);

	const label = spawnLabel(ctx, {
		text: "DEALER",
		background: "rgba(20, 16, 14, 0.85)",
		scale: 0.32,
	});
	label.position.set(0, 0, FACE_Z + 0.4);

	group.add(pivot, label);
	ctx.scene.add(group);
	ctx.touch({ dispose() { group.removeFromParent(); } });

	const params: DealerParams = {
		spinSpeed: 1.5,
		bobSpeed: 1.2,
		bobAmplitude: 0.08,
	};

	let spin = 0;
	let bob = 0;

	return {
		group,
		params,
		update(dt: number): boolean {
			if (params.spinSpeed !== 0) spin += dt * params.spinSpeed;
			// The bob only matters when it has an amplitude; skipping it keeps the value bounded.
			if (params.bobAmplitude !== 0) bob += dt * params.bobSpeed;
			const y = POSITION.y + Math.sin(bob) * params.bobAmplitude;
			// Nothing moved, so nothing needs drawing.
			if (pivot.rotation.y === spin && group.position.y === y) return false;
			pivot.rotation.y = spin;
			group.position.y = y;
			return true;
		},
	};
}
