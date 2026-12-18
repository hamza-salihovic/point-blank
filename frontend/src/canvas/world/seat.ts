import type { SceneContext } from "../engine/stateInit";
import { POSITIONS, type ScenePositions } from "./positions";

const PIVOT_DISTANCE = 0.06;

export type seatParam = {
	x: number, y: number, z:number, fov:number
};

/**
 * Where the player sits when the scene starts, from the shared layout. Far enough back that a gun
 * lying on the middle of the table stays inside the frame. Copy it before mutating.
 */
export const DEFAULT_SEAT: seatParam = { ...POSITIONS.seat };

/** Seat the player at the near edge of the table with a limited head turn. */
export function seatPlayer(ctx: SceneContext, seat: seatParam = DEFAULT_SEAT, positions: ScenePositions = POSITIONS): void {
	const { camera, controls } = ctx;
	
	camera.position.set(seat.x, seat.y, seat.z);
	camera.fov = seat.fov;
	const viewDirection = positions.lookAt.clone().sub(camera.position).normalize();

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
