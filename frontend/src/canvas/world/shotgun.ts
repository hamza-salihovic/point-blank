import * as THREE from "three";
import { spawnModel } from "../engine/3dSpawn";
import type { SceneContext } from "../engine/stateInit";
import { POSITIONS, type PoseValues, type ScenePositions } from "./positions";
import { createCanisters } from "./canister";
import shotgunUrl from "../../assets/models/Shotgun.glb?url"

// The chamber in the gun's own space; the barrel points along the gun's local +X.
const CHAMBER = new THREE.Vector3(0, 0.54, 0);

export type Side = "self" | "opponent";

export type GunHolder = Side | "table";

export type GunPose = { position: THREE.Vector3; quaternion: THREE.Quaternion };

export type Shotgun = {
	group: THREE.Group;
	params: {
		blastIntensity: number;
		blastDuration: number;
		pose: { inHand: PoseValues; onTable: PoseValues; opponent: PoseValues };
		aim: {
			self: { self: PoseValues; opponent: PoseValues };
			opponent: { self: PoseValues; opponent: PoseValues };
		};
		recoil: { back: number; pitch: number; roll: number; kick: number; recover: number };
	};
	/** Fires the gun: a live shell flashes the muzzle light, a blank only ejects its case. */
	blast(live: boolean): void;
	/** Resting pose of the gun on the table or in either player's hands. */
	pose(holder: GunHolder): GunPose;
	/** Snaps the gun to a holder's resting pose, without animating. */
	place(holder: GunHolder): void;
	/** Snaps the gun to an explicit pose and records who is holding it. */
	moveTo(pose: GunPose, holder: GunHolder): void;
	/** Who is holding the gun right now. */
	holder(): GunHolder;
	/** Bumped by every `place()`, so an aim cached from an older pose is redone. */
	revision(): number;
	/** Stops any flash, for an instant state sync. */
	reset(): void;
	update(dt: number): boolean;
};

export function createShotgun(ctx: SceneContext, positions: ScenePositions = POSITIONS): Shotgun {
	let holder: GunHolder = "table";
	/** Bumped by `place()`, so an aim computed from an older pose is not reused. */
	let poseRevision = 0;
	/** The model's own bounds, measured once on load; the table pose derives its height from them. */
	let localBounds: THREE.Box3 | null = null;

	const BLAST_DURATION = 0.2;

	// What the GUI tunes. Copied from the shared layout, so edits never mutate POSITIONS.
	const params = {
		blastIntensity: 120,
		blastDuration: BLAST_DURATION,
		pose: {
			inHand: { ...positions.gun.inHand },
			onTable: { ...positions.gun.onTable },
			opponent: { ...positions.gun.opponent },
		},
		aim: {
			self: {
				self: { ...positions.gun.aim.self.self },
				opponent: { ...positions.gun.aim.self.opponent },
			},
			opponent: {
				self: { ...positions.gun.aim.opponent.self },
				opponent: { ...positions.gun.aim.opponent.opponent },
			},
		},
		recoil: { back: 0.07, pitch: 0, roll: 0, kick: 0.045, recover: 0.12 },
	};

	const toQuaternion = (pose: PoseValues): THREE.Quaternion =>
		new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.rotX, pose.rotY, pose.rotZ, "YXZ"));

	// Centred on the table and resting exactly on it, then shifted by the on-table offsets.
	const tablePosition = (quaternion: THREE.Quaternion): THREE.Vector3 => {
		const offset = params.pose.onTable;
		if (localBounds === null) {
			return new THREE.Vector3(offset.x, positions.tableSurfaceY + offset.y, offset.z);
		}
		const laid = localBounds.clone().applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(quaternion));
		const centre = laid.getCenter(new THREE.Vector3());
		return new THREE.Vector3(
			-centre.x + offset.x,
			positions.tableSurfaceY - laid.min.y + offset.y,
			-centre.z + offset.z,
		);
	};

	const group = spawnModel(ctx, shotgunUrl, {
		scale: 1,
		onLoad(_model, container) {
			// Measure the model at the origin, then put its transform straight back, so a gun that was
			// already picked up or re-posed is not disturbed when the file finishes loading.
			const savedPosition = container.position.clone();
			const savedQuaternion = container.quaternion.clone();
			container.position.set(0, 0, 0);
			container.quaternion.identity();
			container.updateMatrixWorld(true);
			localBounds = new THREE.Box3().setFromObject(container);
			container.position.copy(savedPosition);
			container.quaternion.copy(savedQuaternion);
			if (holder === "table") place("table");
		},
	});
	group.name = "shotgun";
	// A scene object, not a camera child: it has to move to the opponent's side and aim back.
	// No renderorder either: its depth-clearing first-person trick would now draw it through the
	// table and the opponent.
	ctx.scene.add(group);
	ctx.touch({ dispose() { group.removeFromParent(); } });

	const flash = ctx.touch(new THREE.PointLight("#ffd9a8", 0, 9, 2));
	flash.name = "light blast";
	// Barrel tip in the model's own space: the GLB spans X -1.23..1.03, muzzle ring at (1.03, 0.54).
	flash.position.set(1.2, 0.54, 0);
	group.add(flash);


	// Nothing is flashing until blast(). Starting at BLAST_DURATION would light the flash whenever
	// the GUI raises blastDuration above 0.2.
	let blastTime = Infinity;
	let flashing = false;

	const canisters = createCanisters(ctx);

	// Hands a case to the pool from the chamber, heading down the barrel.
	const fire = (live: boolean): void => {
		group.updateWorldMatrix(true, false);
		const start = group.localToWorld(CHAMBER.clone());
		const direction = new THREE.Vector3(1, 0, 0).applyQuaternion(group.getWorldQuaternion(new THREE.Quaternion()));
		canisters.fire(live, start, direction);
	};

	const pose = (next: GunHolder): GunPose => {
		if (next === "table") {
			const quaternion = toQuaternion(params.pose.onTable);
			return { position: tablePosition(quaternion), quaternion };
		}
		const values = next === "opponent" ? params.pose.opponent : params.pose.inHand;
		return {
			position: new THREE.Vector3(values.x, values.y, values.z),
			quaternion: toQuaternion(values),
		};
	};

	const moveTo = (rest: GunPose, nextHolder: GunHolder): void => {
		group.position.copy(rest.position);
		group.quaternion.copy(rest.quaternion);
		holder = nextHolder;
		poseRevision += 1;
		group.updateMatrixWorld(true);
	};

	const place = (nextHolder: GunHolder): void => moveTo(pose(nextHolder), nextHolder);

	place("table");

	return {
		group,
		params,
		blast(live: boolean): void {
			// A blank fires no flash, and it also cuts one that is still fading out.
			flashing = live;
			blastTime = live ? 0 : Infinity;
			if (!live) flash.intensity = 0;
			fire(live);
		},
		pose,
		place,
		moveTo,
		holder: () => holder,
		revision: () => poseRevision,
		reset(): void {
			flashing = false;
			blastTime = Infinity;
			flash.intensity = 0;
		},
		update(dt: number): boolean {
			const canistersChanged = canisters.update(dt);
			if (!flashing || blastTime >= params.blastDuration) return canistersChanged;
			blastTime += dt;
			if (blastTime >= params.blastDuration) {
				flashing = false;
				flash.intensity = 0;
				return true;
			}
			flash.intensity = params.blastIntensity * Math.sin(Math.PI * (blastTime / params.blastDuration));
			return true;
		},
	};
}
