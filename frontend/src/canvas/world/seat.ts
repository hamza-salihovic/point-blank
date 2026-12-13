import * as THREE from "three";
import type { SceneContext } from "../engine/stateInit";

const PIVOT_DISTANCE = 0.06;
const LOOK_AT = new THREE.Vector3(0, 1.05, -1.2);

export type seatParam = {
	x: number, y: number, z:number, fov:number
};

/** Where the player sits when the scene starts. Copy it before mutating. */
export const DEFAULT_SEAT: seatParam = { x: 0, y: 1.6, z: 2.0, fov: 70};

/** Seat the player at the near edge of the table with a limited head turn. */
export function seatPlayer(ctx: SceneContext, seat: seatParam = DEFAULT_SEAT): void {
	const { camera, controls } = ctx;
	
	camera.position.set(seat.x, seat.y, seat.z);
	camera.fov = seat.fov;
	const viewDirection = LOOK_AT.clone().sub(camera.position).normalize();

	// Orbit a pivot a few centimetres ahead of the eye: this turns the head instead of moving the body.
	controls.target.copy(camera.position).addScaledVector(viewDirection, PIVOT_DISTANCE);
	camera.lookAt(controls.target);

	controls.minDistance = PIVOT_DISTANCE;
	controls.maxDistance = PIVOT_DISTANCE;
	controls.minAzimuthAngle = -Math.PI / 5;
	controls.maxAzimuthAngle = Math.PI / 5;
	controls.minPolarAngle = Math.PI / 2 - Math.PI / 9;
	controls.maxPolarAngle = Math.PI / 2 + Math.PI / 9;
	controls.update();
	camera.updateProjectionMatrix();
}
