import * as THREE from "three";
import type * as RAPIER from "@dimforge/rapier3d-compat";
import type { SceneContext } from "./stateInit";

type Rapier = typeof import("@dimforge/rapier3d-compat");

const GRAVITY = -12;
const FIXED_STEP = 1 / 60;
const MAX_STEPS = 8;

export type Physics = {
	world: RAPIER.World;
	/** False once the world is freed or a step has thrown; nothing may touch the world after that. */
	readonly ok: boolean;
	/** A dynamic body for a spent case, parked disabled so it neither falls nor collides until fired. */
	createCase(size: THREE.Vector3): RAPIER.RigidBody;
	/** A box around the object's own bounds; measured later if its mesh has not loaded yet. */
	addStatic(object: THREE.Object3D): void;
	/** Advances the simulation; true only when something actually moved. */
	step(dt: number): boolean;
};

// A flat surface has no thickness, so it becomes a slab this deep under itself.
const FLAT = 0.2;
// Below this speed a body is at rest, even if the engine has not put it to sleep yet.
const STILL = 0.05;

// Loaded on demand so nothing else has to hold a reference to the wasm; cleared on failure so a
// later call can try again instead of reusing the rejected promise forever.
let ready: Promise<Rapier> | null = null;
const loadRapier = (): Promise<Rapier> => {
	if (ready === null) {
		ready = import("@dimforge/rapier3d-compat")
			.then(async (module) => {
				await module.init();
				return module;
			})
			.catch((error: unknown) => {
				ready = null;
				throw error;
			});
	}
	return ready;
};

export async function createPhysics(ctx: SceneContext): Promise<Physics> {
	const rapier = await loadRapier();

	const world = new rapier.World({ x: 0, y: GRAVITY, z: 0 });
	world.timestep = FIXED_STEP;

	// Rapier is wasm: one bad call can leave its internals borrowed, and every later call then
	// throws "recursive use". Once that happens the world is dead, so it is stopped and never
	// touched again, instead of throwing once per frame.
	let disposed = false;
	let failure: unknown = null;
	ctx.touch({
		dispose() {
			if (disposed || failure !== null) return;
			disposed = true;
			world.free();
		},
	});

	let acc = 0;
	const pending: THREE.Object3D[] = [];

	// Measured lazily: a spawned model has no bounds until its file has finished loading.
	const flush = (): void => {
		for (let i = pending.length - 1; i >= 0; i--) {
			const object = pending[i];
			const box = new THREE.Box3().setFromObject(object);
			if (box.isEmpty()) continue;
			// Dropped before the body exists, so a throw cannot leave it queued forever.
			pending.splice(i, 1);
			const centre = box.getCenter(new THREE.Vector3());
			const size = box.getSize(new THREE.Vector3());
			if (size.y < FLAT) {
				centre.y -= FLAT / 2;
				size.y = FLAT;
			}
			const body = world.createRigidBody(
				rapier.RigidBodyDesc.fixed().setTranslation(centre.x, centre.y, centre.z),
			);
			world.createCollider(rapier.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2), body);
		}
	};

	return {
		world,
		get ok() { return !disposed && failure === null; },
		createCase(size: THREE.Vector3): RAPIER.RigidBody {
			const body = world.createRigidBody(
				rapier.RigidBodyDesc.dynamic()
					.setEnabled(false)
					.setCcdEnabled(true)
					.setLinearDamping(0.6)
					.setAngularDamping(0.9),
			);
			world.createCollider(
				rapier.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
					.setRestitution(0.2)
					.setFriction(1),
				body,
			);
			return body;
		},
		addStatic(object: THREE.Object3D): void {
			if (disposed || failure !== null) return;
			pending.push(object);
		},
		step(dt: number): boolean {
			if (disposed || failure !== null) return false;
			try {
				flush();
				acc += dt;
				let stepped = false;
				for (let i = 0; i < MAX_STEPS && acc >= FIXED_STEP; i++) {
					world.step();
					acc -= FIXED_STEP;
					stepped = true;
				}
				// Too far behind: drop the missed time instead of working it off as a burst next frame.
				if (acc >= FIXED_STEP) acc %= FIXED_STEP;
				if (!stepped) return false;
				// A world of bodies that are not moving did not change, so nobody needs to draw a frame.
				// getAll() is a plain JS array: reading velocities in a forEach callback would borrow the
				// physics objects from inside a Rapier call, which wasm rejects as unsafe aliasing.
				for (const body of world.bodies.getAll()) {
					if (!body.isEnabled() || body.isSleeping()) continue;
					const speed = body.linvel();
					if (speed.x * speed.x + speed.y * speed.y + speed.z * speed.z > STILL * STILL) {
						return true;
					}
				}
				return false;
			} catch (error) {
				// Silent on purpose: the app forbids console output; `ok` turns false instead.
				failure = error;
				return false;
			}
		},
	};
}
