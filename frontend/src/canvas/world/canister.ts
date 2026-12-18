import * as THREE from "three";
import type { RigidBody } from "@dimforge/rapier3d-compat";
import { spawnModel } from "../engine/3dSpawn";
import type { SceneContext } from "../engine/stateInit";
import liveUrl from "../../assets/models/Shell_live.glb?url"
import blankUrl from "../../assets/models/Shell_blank.glb?url"

/** The two case models, also used by the loadout preview. */
export const LIVE_SHELL_URL = liveUrl;
export const BLANK_SHELL_URL = blankUrl;

// How many spent cases lie on the table before the oldest one is reused.
const POOL = 3;
// Seconds a case stays on the table before its body is parked.
const LIFE = 5;
// Anything under the floor is gone.
const KILL_Y = -1;
const UP = new THREE.Vector3(0, 1, 0);

/** A loaded case model, ready to be cloned into a slot. */
type Template = { model: THREE.Group; centre: THREE.Vector3; size: THREE.Vector3 };

/** One reusable case: both meshes, and the body that carries them. */
type Slot = {
	holder: THREE.Group;
	live: THREE.Object3D;
	blank: THREE.Object3D;
	body: RigidBody;
	half: number;
	/** Seconds left before the case is cleared off the table. */
	life: number;
};

/**
 * Owns the spent cases: a fixed pool of bodies, thrown out of the gun and cleared after a while,
 * so the table never accumulates work for the physics world.
 */
export type Canisters = {
	/** Throws a live or blank case from `start`, heading along `direction`; both in world space. */
	fire(live: boolean, start: THREE.Vector3, direction: THREE.Vector3): void;
	/** Moves the cases onto their bodies and retires the ones that are done. */
	update(dt: number): boolean;
};

export function createCanisters(ctx: SceneContext): Canisters {
	// Both case models are loaded once, then cloned into the slots.
	const templates: { live?: Template; blank?: Template } = {};
	const load = (kind: "live" | "blank", url: string): void => {
		spawnModel(ctx, url, {
			onLoad(model) {
				const box = new THREE.Box3().setFromObject(model);
				// The case sits off its own middle; shifting it by this makes the body turn about it.
				templates[kind] = {
					model,
					centre: box.getCenter(new THREE.Vector3()).multiplyScalar(-1),
					size: box.getSize(new THREE.Vector3()),
				};
			},
		});
	};
	load("live", LIVE_SHELL_URL);
	load("blank", BLANK_SHELL_URL);

	const slots: Slot[] = [];
	let next = 0;

	// Built once, when the models and the physics world are both ready.
	const build = (): void => {
		const physics = ctx.physics;
		const live = templates.live;
		const blank = templates.blank;
		if (physics === null || !physics.ok || live === undefined || blank === undefined || slots.length > 0) return;

		const add = (holder: THREE.Group, template: Template): THREE.Object3D => {
			const mesh = template.model.clone();
			mesh.position.copy(template.centre);
			holder.add(mesh);
			return mesh;
		};

		for (let i = 0; i < POOL; i++) {
			const holder = new THREE.Group();
			holder.name = "shell";
			holder.visible = false;
			ctx.scene.add(holder);
			ctx.touch({ dispose() { holder.removeFromParent(); } });

			const body = physics.createCase(live.size);
			slots.push({
				holder,
				live: add(holder, live),
				blank: add(holder, blank),
				body,
				half: live.size.y / 2,
				life: 0,
			});
		}
	};

	return {
		fire(live: boolean, start: THREE.Vector3, direction: THREE.Vector3): void {
			const physics = ctx.physics;
			if (physics === null || !physics.ok) return;
			build();
			const slot = slots[next];
			if (slot === undefined) return;
			next = (next + 1) % POOL;
			// Both cases ride the same body; only the one that was fired is shown.
			slot.live.visible = live;
			slot.blank.visible = !live;
			slot.life = LIFE;

			// Out of the ejection port: along the barrel, a little to the side, and up.
			const side = direction.clone().cross(UP).normalize();
			const velocity = direction.clone().multiplyScalar(1.6).addScaledVector(side, 0.7).addScaledVector(UP, 1.3);
			const origin = start.clone();
			origin.y += slot.half + 0.02;

			slot.body.setEnabled(true);
			slot.body.setTranslation(origin, true);
			slot.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
			slot.body.setLinvel(velocity, true);
			slot.body.setAngvel({ x: 6, y: -4, z: 3 }, true);
			slot.holder.position.copy(origin);
			slot.holder.visible = true;
		},
		update(dt: number): boolean {
			// A dead or freed world cannot be read from; the cases are simply left where they are.
			const physics = ctx.physics;
			if (physics === null || !physics.ok) return false;
			let changed = false;
			for (const slot of slots) {
				if (!slot.holder.visible) continue;
				slot.life -= dt;
				const position = slot.body.translation();
				// Spent life or fallen off the room: park the body so nothing simulates it any more.
				if (slot.life <= 0 || position.y < KILL_Y) {
					slot.holder.visible = false;
					slot.body.sleep();
					slot.body.setEnabled(false);
					changed = true;
					continue;
				}
				slot.holder.position.copy(position);
				const rotation = slot.body.rotation();
				slot.holder.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
			}
			return changed;
		},
	};
}
