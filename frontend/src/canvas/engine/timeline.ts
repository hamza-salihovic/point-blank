import * as THREE from "three";

type Move = {
	object: THREE.Object3D;
	fromPosition: THREE.Vector3;
	toPosition: THREE.Vector3;
	fromQuaternion: THREE.Quaternion;
	toQuaternion: THREE.Quaternion;
	duration: number;
	lift: number;
	elapsed: number;
	resolve: () => void;
};

type ShadeMaterial = { material: THREE.Material; from: number; to: number; transparent: boolean };

type Shade = {
	materials: ShadeMaterial[];
	duration: number;
	elapsed: number;
	resolve: () => void;
};

type Countdown = { duration: number; elapsed: number; resolve: () => void };
type OriginalMaterialState = { opacity: number; transparent: boolean };

/** Every material under an object, deduplicated because meshes share them. */
const materialsOf = (object: THREE.Object3D): THREE.Material[] => {
	const found = new Set<THREE.Material>();
	object.traverse((node) => {
		const mesh = node as THREE.Mesh;
		if (mesh.material === undefined) return;
		const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
		for (const material of list) found.add(material);
	});
	return [...found];
};

const originalStates = new WeakMap<THREE.Material, OriginalMaterialState>();
const originalMaterialState = (material: THREE.Material): OriginalMaterialState => {
	let state = originalStates.get(material);
	if (state === undefined) {
		state = { opacity: material.opacity, transparent: material.transparent };
		originalStates.set(material, state);
	}
	return state;
};

const setTransparent = (material: THREE.Material, transparent: boolean): void => {
	if (material.transparent === transparent) return;
	material.transparent = transparent;
	material.needsUpdate = true;
};

const setOpacity = (object: THREE.Object3D, value: number): void => {
	for (const material of materialsOf(object)) {
		const original = originalMaterialState(material);
		material.opacity = original.opacity * value;
		setTransparent(material, value < 1 ? true : original.transparent);
	}
};

const ease = (value: number): number => value * value * (3 - 2 * value);

/** Animation operations scoped to one queued task, so cancelled work cannot resume into a newer task. */
export type TimelineAnimation = {
	active(): boolean;
	move(object: THREE.Object3D, position: THREE.Vector3, quaternion: THREE.Quaternion, seconds: number, lift?: number): Promise<void>;
	fade(object: THREE.Object3D, to: "in" | "out", seconds: number): Promise<void>;
	wait(seconds: number): Promise<void>;
	opacity(object: THREE.Object3D, value: number): void;
};

/**
 * One queue and one frame clock for the scene animations. Work is serialised, so a batch of game
 * events can call these functions back to back and the animations play one after another.
 */
export type Timeline = {
	/** Runs `task` after everything already queued; resolves when it finishes or is cancelled. */
	run(task: (animation: TimelineAnimation) => Promise<void>): Promise<void>;
	/** Advances the animations; true while anything moved and a redraw is needed. */
	update(dt: number): boolean;
	/** Snaps every material under the object to an opacity, without animating. */
	opacity(object: THREE.Object3D, value: number): void;
	/** Cancels queued and in-flight work; awaiting callers resolve immediately. */
	clear(): void;
	/** Cancels everything and refuses new work, so nothing runs against a disposed scene. */
	dispose(): void;
};

export function createTimeline(): Timeline {
	let generation = 0;
	let dead = false;
	let tail: Promise<void> = Promise.resolve();
	const moves: Move[] = [];
	const shades: Shade[] = [];
	const waits: Countdown[] = [];
	const cancellations = new Set<() => void>();

	const run = (task: (animation: TimelineAnimation) => Promise<void>): Promise<void> => {
		if (dead) return Promise.resolve();
		const gen = generation;
		let cancel = (): void => {};
		const cancelled = new Promise<void>((resolve) => {
			cancel = resolve;
		});
		cancellations.add(cancel);
		const result = tail.then(async () => {
			try {
				if (gen !== generation) return;
				const active = (): boolean => gen === generation;
				const animation: TimelineAnimation = {
					active,
					move(object, position, quaternion, seconds, lift = 0) {
						if (!active()) return Promise.resolve();
						return move(object, position, quaternion, seconds, lift, active);
					},
					fade(object, to, seconds) {
						if (!active()) return Promise.resolve();
						return fade(object, to, seconds, active);
					},
					wait(seconds) {
						if (!active()) return Promise.resolve();
						return wait(seconds, active);
					},
					opacity(object, value) {
						if (active()) setOpacity(object, value);
					},
				};
				await Promise.race([task(animation), cancelled]);
			} finally {
				cancellations.delete(cancel);
			}
		});
		tail = result.then(() => {}, () => {});
		return result;
	};

	const move = (
		object: THREE.Object3D,
		position: THREE.Vector3,
		quaternion: THREE.Quaternion,
		seconds: number,
		lift: number,
		active: () => boolean,
	): Promise<void> => {
		if (!active()) return Promise.resolve();
		if (seconds <= 0) {
			object.position.copy(position);
			object.quaternion.copy(quaternion);
			return Promise.resolve();
		}
		return new Promise((resolve) => {
			moves.push({
				object,
				fromPosition: object.position.clone(),
				toPosition: position.clone(),
				fromQuaternion: object.quaternion.clone(),
				toQuaternion: quaternion.clone(),
				duration: seconds,
				lift,
				elapsed: 0,
				resolve,
			});
		});
	};

	const fade = (object: THREE.Object3D, to: "in" | "out", seconds: number, active: () => boolean): Promise<void> => {
		if (!active()) return Promise.resolve();
		if (seconds <= 0) {
			setOpacity(object, to === "in" ? 1 : 0);
			return Promise.resolve();
		}
		const materials = materialsOf(object).map((material) => {
			const original = originalMaterialState(material);
			const visible = to === "in";
			setTransparent(material, true);
			return {
				material,
				from: material.opacity,
				to: visible ? original.opacity : 0,
				transparent: visible ? original.transparent : true,
			};
		});
		return new Promise((resolve) => {
			shades.push({ materials, duration: seconds, elapsed: 0, resolve });
		});
	};

	const wait = (seconds: number, active: () => boolean): Promise<void> => {
		if (!active() || seconds <= 0) return Promise.resolve();
		return new Promise((resolve) => {
			waits.push({ duration: seconds, elapsed: 0, resolve });
		});
	};

	const update = (dt: number): boolean => {
		let changed = false;

		for (let i = moves.length - 1; i >= 0; i--) {
			const tween = moves[i];
			tween.elapsed += dt;
			const progress = Math.min(1, tween.elapsed / tween.duration);
			const t = ease(progress);
			tween.object.position.lerpVectors(tween.fromPosition, tween.toPosition, t);
			tween.object.position.y += Math.sin(Math.PI * progress) * tween.lift;
			tween.object.quaternion.slerpQuaternions(tween.fromQuaternion, tween.toQuaternion, t);
			changed = true;
			if (t >= 1) {
				moves.splice(i, 1);
				tween.resolve();
			}
		}

		for (let i = shades.length - 1; i >= 0; i--) {
			const shade = shades[i];
			shade.elapsed += dt;
			const t = ease(Math.min(1, shade.elapsed / shade.duration));
			for (const entry of shade.materials) {
				entry.material.opacity = entry.from + (entry.to - entry.from) * t;
				if (shade.elapsed >= shade.duration) setTransparent(entry.material, entry.transparent);
			}
			changed = true;
			if (shade.elapsed >= shade.duration) {
				shades.splice(i, 1);
				shade.resolve();
			}
		}

		// A plain wait does not need a redraw; it only keeps the queue moving.
		for (let i = waits.length - 1; i >= 0; i--) {
			const timer = waits[i];
			timer.elapsed += dt;
			if (timer.elapsed >= timer.duration) {
				waits.splice(i, 1);
				timer.resolve();
			}
		}

		return changed;
	};

	const clear = (): void => {
		generation += 1;
		for (const cancel of cancellations) cancel();
		cancellations.clear();
		for (const tween of moves) tween.resolve();
		for (const shade of shades) shade.resolve();
		for (const timer of waits) timer.resolve();
		moves.length = 0;
		shades.length = 0;
		waits.length = 0;
		tail = Promise.resolve();
	};

	return {
		run,
		update,
		opacity(object: THREE.Object3D, value: number): void {
			setOpacity(object, value);
		},
		clear,
		dispose(): void {
			dead = true;
			clear();
		},
	};
}
