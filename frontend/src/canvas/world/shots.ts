import * as THREE from "three";
import type { Shell } from "@pointblank/shared";
import type { SceneContext } from "../engine/stateInit";
import type { TimelineAnimation } from "../engine/timeline";
import type { Overlay } from "../ui/overlay";
import type { Dealer } from "./dealer";
import type { GunHolder, GunPose, Shotgun, Side } from "./shotgun";

/** Durations of one shot, in seconds; the GUI edits these through `GameScene.params`. */
export type ShotTimings = {
	handoff: number;
	aim: number;
	settle: number;
	hit: number;
};

/**
 * The shot sequence: hand the gun over, aim, fire, report the hit and recover. Every step uses the
 * same gun and dealer the rest of the scene shows, so the animation cannot disagree with the board.
 */
export type Shots = {
	/** Snaps the gun to a holder's rest pose and forgets any aim. */
	place(holder: GunHolder): void;
	/** Stops the flash and forgets any aim, for an instant sync. */
	reset(): void;
	passGun(to: Side, animation: TimelineAnimation): Promise<void>;
	aim(shooter: Side, target: Side, animation: TimelineAnimation): Promise<void>;
	/** Snaps to the aimed pose immediately, without queueing. */
	aimNow(shooter: Side, target: Side): void;
	fire(shell: Shell, animation: TimelineAnimation): Promise<void>;
	hit(target: Side, animation: TimelineAnimation): Promise<void>;
	shot(shooter: Side, target: Side, shell: Shell, animation: TimelineAnimation): Promise<void>;
};

// The barrel points along the gun's own +X; recoil travels back down it.
const BARREL = new THREE.Vector3(1, 0, 0);
// How high the gun rises while it changes hands.
const HANDOFF_LIFT = 0.14;
const TABLE_LIFT = 0.12;

export function createShots(
	ctx: SceneContext,
	shotgun: Shotgun,
	dealer: Dealer,
	overlay: Overlay,
	timings: ShotTimings,
	onFire: (shell: Shell) => void,
): Shots {
	let lastAim: string | null = null;
	let lastAimRevision = -1;

	// The gun owns who holds it, so this module cannot disagree with what is on screen.
	const place = (next: GunHolder): void => {
		shotgun.place(next);
		lastAim = null;
		lastAimRevision = -1;
	};

	const passGun = async (to: Side, animation: TimelineAnimation): Promise<void> => {
		if (shotgun.holder() === to) return;
		const startsOnTable = shotgun.holder() === "table";
		if (!startsOnTable) {
			// A hand-off goes back to the table first: the gun is set down, then picked up.
			const table = shotgun.pose("table");
			await animation.move(shotgun.group, table.position, table.quaternion, timings.handoff * 0.55, TABLE_LIFT);
			if (!animation.active()) return;
			place("table");
		}
		const rest = shotgun.pose(to);
		const seconds = startsOnTable ? timings.handoff : timings.handoff * 0.45;
		await animation.move(shotgun.group, rest.position, rest.quaternion, seconds, HANDOFF_LIFT);
		if (!animation.active()) return;
		place(to);
	};

	/** Each shooter/target combination has its own absolute, directly editable pose. */
	const aimPose = (shooter: Side, target: Side): GunPose => {
		const pose = shotgun.params.aim[shooter][target];
		return {
			position: new THREE.Vector3(pose.x, pose.y, pose.z),
			quaternion: new THREE.Quaternion().setFromEuler(
				new THREE.Euler(pose.rotX, pose.rotY, pose.rotZ, "YXZ"),
			),
		};
	};

	const aim = async (shooter: Side, target: Side, animation: TimelineAnimation): Promise<void> => {
		if (shotgun.holder() !== shooter) {
			await passGun(shooter, animation);
			if (!animation.active()) return;
		}
		const key = `${shooter}>${target}`;
		// A pose change (GUI tweak, re-place) invalidates the cached aim, so the gun is re-aimed.
		if (key === lastAim && shotgun.revision() === lastAimRevision) return;
		const pose = aimPose(shooter, target);
		lastAim = key;
		lastAimRevision = shotgun.revision();
		await animation.move(shotgun.group, pose.position, pose.quaternion, timings.aim);
	};

	/** Snaps straight to the aimed pose, without touching the queue. For tuning and for a state sync. */
	const aimNow = (shooter: Side, target: Side): void => {
		shotgun.moveTo(aimPose(shooter, target), shooter);
		lastAim = `${shooter}>${target}`;
		lastAimRevision = shotgun.revision();
	};

	const fire = async (shell: Shell, animation: TimelineAnimation): Promise<void> => {
		const position = shotgun.group.position.clone();
		const quaternion = shotgun.group.quaternion.clone();
		const { recoil: kick } = shotgun.params;
		// Kick back down the barrel with the muzzle rising, then return to the aimed pose.
		const recoil = position.clone().addScaledVector(BARREL.clone().negate().applyQuaternion(quaternion), kick.back);
		const orientation = quaternion.clone().multiply(
			new THREE.Quaternion().setFromEuler(new THREE.Euler(kick.pitch, 0, kick.roll, "YXZ")),
		);
		shotgun.blast(shell === "live");
		onFire(shell);
		ctx.invalidate();
		// The muzzle flash runs on its own clock underneath the kick.
		await animation.move(shotgun.group, recoil, orientation, kick.kick);
		if (!animation.active()) return;
		await animation.move(shotgun.group, position, quaternion, kick.recover);
		if (!animation.active()) return;
		await animation.wait(Math.max(0, shotgun.params.blastDuration - kick.kick - kick.recover));
	};

	const hit = async (target: Side, animation: TimelineAnimation): Promise<void> => {
		if (target === "opponent") {
			dealer.hit(timings.hit);
			ctx.invalidate();
			await animation.wait(timings.hit);
			return;
		}
		await overlay.hit(timings.hit, animation);
	};

	const shot = async (shooter: Side, target: Side, shell: Shell, animation: TimelineAnimation): Promise<void> => {
		await aim(shooter, target, animation);
		if (!animation.active()) return;
		await fire(shell, animation);
		if (shell === "live" && animation.active()) await hit(target, animation);
		if (!animation.active()) return;
		// Recover to the ready pose, so the next turn starts from a known position.
		const rest = shotgun.pose(shooter);
		await animation.move(shotgun.group, rest.position, rest.quaternion, timings.settle);
		if (animation.active()) { lastAim = null; lastAimRevision = -1; }
	};

	return { place, reset(): void { shotgun.reset(); lastAim = null; lastAimRevision = -1; }, passGun, aim, aimNow, fire, hit, shot };
}