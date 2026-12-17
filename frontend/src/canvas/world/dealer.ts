import * as THREE from "three";
import { spawnLabel, spawnOrb, updateLabel } from "../engine/3dSpawn";
import type { SceneContext } from "../engine/stateInit";
import { POSITIONS, type ScenePositions } from "./positions";

/**
 * Owns the single dealer across the table: an orb with a face that turns and bobs,
 * with its label pinned in front of the face.
 */
export type Dealer = {
	group: THREE.Group;
	params: DealerParams;
	/** Greys the orb and swaps its label while the opponent is disconnected. */
	setAway(away: boolean, instant?: boolean): void;
	/** Replaces the default label with the opponent's name. */
	setName(name: string): void;
	/** Flashes the dealer red for `seconds` when a live shell hits the opponent. */
	hit(seconds: number): void;
	update(dt: number): boolean;
};

export type DealerParams = {
	spinSpeed: number;
	bobSpeed: number;
	bobAmplitude: number;
};

const ORB_SCALE = 0.35;
const ORB_RADIUS = 1;
const FACE_Z = (ORB_RADIUS * ORB_SCALE) + 0.01; // the orb's surface, where the face sits
const ONLINE_COLOR = new THREE.Color("#cfd6e2");
const AWAY_COLOR = new THREE.Color("#4d525c");
const HIT_COLOR = new THREE.Color("#ff4040");
const AWAY_TRANSITION = 0.25;
const ease = (value: number): number => value * value * (3 - 2 * value);

export function createDealer(ctx: SceneContext, positions: ScenePositions = POSITIONS): Dealer {
	const group = new THREE.Group();
	group.name = "dealer";
	group.position.copy(positions.dealer);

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
		spinSpeed: 0.45,
		bobSpeed: 1.2,
		bobAmplitude: 0.04,
	};

	let name = "DEALER";
	let spin = 0;
	let bob = 0;
	let isAway = false;
	let awayMix = 0;
	let awayFrom = 0;
	let awayTo = 0;
	let awayElapsed = AWAY_TRANSITION;
	let hitDuration = 0;
	let hitRemaining = 0;

	const orbMaterial = orb.material as THREE.MeshStandardMaterial;

	return {
		group,
		params,
		setAway(away: boolean, instant = false): void {
			if (isAway === away && !instant) return;
			isAway = away;
			awayFrom = awayMix;
			awayTo = away ? 1 : 0;
			// A state sync snaps the colour and drops any hit flash; live events ease into it.
			if (instant) {
				awayMix = awayTo;
				awayElapsed = AWAY_TRANSITION;
				hitRemaining = 0;
			} else {
				awayElapsed = 0;
			}
			updateLabel(label, {
				text: away ? "PLAYER DISCONNECTED" : name,
				background: away ? "rgba(70, 24, 24, 0.85)" : "rgba(20, 16, 14, 0.85)",
			});
		},
		setName(next: string): void {
			name = next;
			if (!isAway) updateLabel(label, { text: name });
		},
		hit(seconds: number): void {
			hitDuration = seconds;
			hitRemaining = seconds;
		},
		update(dt: number): boolean {
			let changed = false;
			if (params.spinSpeed !== 0) spin += dt * params.spinSpeed;
			// The bob only matters when it has an amplitude; skipping it keeps the value bounded.
			if (params.bobAmplitude !== 0) bob += dt * params.bobSpeed;
			const y = positions.dealer.y + Math.sin(bob) * params.bobAmplitude;
			if (pivot.rotation.y !== spin || group.position.y !== y) {
				pivot.rotation.y = spin;
				group.position.y = y;
				changed = true;
			}

			if (awayElapsed < AWAY_TRANSITION) {
				awayElapsed = Math.min(AWAY_TRANSITION, awayElapsed + dt);
				awayMix = awayFrom + (awayTo - awayFrom) * ease(awayElapsed / AWAY_TRANSITION);
			}
			if (hitRemaining > 0) {
				hitRemaining = Math.max(0, hitRemaining - dt);
			}
			const hitMix = hitDuration > 0 ? hitRemaining / hitDuration : 0;
			const color = ONLINE_COLOR.clone().lerp(AWAY_COLOR, awayMix).lerp(HIT_COLOR, hitMix);
			if (!orbMaterial.color.equals(color)) {
				orbMaterial.color.copy(color);
				changed = true;
			}
			return changed;
		},
	};
}
