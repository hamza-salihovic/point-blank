import * as THREE from "three";
import type { ShellCounts } from "@pointblank/shared";
import { disposeObject, loadModel } from "../engine/3dSpawn";
import { psxify } from "../engine/psx";
import type { SceneContext } from "../engine/stateInit";
import type { TimelineAnimation } from "../engine/timeline";
import { BLANK_SHELL_URL, LIVE_SHELL_URL } from "./canister";
import { POSITIONS, type ScenePositions } from "./positions";

/**
 * The announcement loadout: the shells the engine dealt, laid out on the table beside the gun.
 * Only the composition is shown; the firing order stays hidden on the server.
 */
export type Loadout = {
	/** Places the shells, shows them for `seconds`, then clears them. */
	show(counts: ShellCounts, seconds: number, animation: TimelineAnimation): Promise<void>;
	/** Removes the shells that are on the table, if any. */
	clear(): void;
};

export function createLoadout(ctx: SceneContext, positions: ScenePositions = POSITIONS): Loadout {
	let shown: { group: THREE.Group; models: THREE.Group[] } | null = null;
	const { rowX, rowZ, spacing, span, radius } = positions.loadout;

	const clear = (): void => {
		if (shown === null) return;
		shown.group.removeFromParent();
		// The clones share the templates' geometry, materials and textures, so the templates free them.
		for (const model of shown.models) disposeObject(model);
		shown = null;
	};

	return {
		clear,
		async show(counts, seconds, animation): Promise<void> {
			clear();
			const group = new THREE.Group();
			group.name = "loadout";
			const models: THREE.Group[] = [];
			const pieces: { model: THREE.Object3D; x: number; z: number }[] = [];

			for (const entry of [
				{ url: LIVE_SHELL_URL, count: counts.live, side: -1 },
				{ url: BLANK_SHELL_URL, count: counts.blank, side: 1 },
			]) {
				if (entry.count <= 0) continue;
				let model: THREE.Group;
				try {
					model = await loadModel(entry.url);
				} catch {
					// A missing preview must not fail the whole animation; the loadout simply stays hidden.
					for (const loaded of models) disposeObject(loaded);
					return;
				}
				if (!animation.active()) {
					// The scene synced away while the GLB was in flight, so it was never shown.
					disposeObject(model);
					for (const loaded of models) disposeObject(loaded);
					return;
				}
				model.traverse((node) => {
					const mesh = node as THREE.Mesh;
					if (mesh.material === undefined) return;
					const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
					for (const material of list) psxify(material);
				});
				models.push(model);
				// One row per type, kept inside the table however long the loadout is.
				const gap = Math.min(spacing, span / Math.max(1, entry.count - 1));
				for (let i = 0; i < entry.count; i++) {
					pieces.push({
						model: model.clone(),
						x: entry.side * rowX,
						z: rowZ + (i - (entry.count - 1) / 2) * gap,
					});
				}
			}
			if (pieces.length === 0) return;

			pieces.forEach(({ model, x, z }) => {
				const bounds = new THREE.Box3().setFromObject(model);
				model.position.sub(bounds.getCenter(new THREE.Vector3()));
				const shell = new THREE.Group();
				shell.add(model);
				// Lying on its side, so the case reads as a spent shell and not a standing cylinder.
				shell.rotation.z = Math.PI / 2;
				shell.position.set(x, positions.tableSurfaceY + radius, z);
				group.add(shell);
			});

			ctx.scene.add(group);
			shown = { group, models };
			// The dealer lays them down: a short drop while they fade in.
			group.position.y = 0.12;
			animation.opacity(group, 0);
			ctx.invalidate();
			await Promise.all([
				animation.fade(group, "in", 0.2),
				animation.move(group, new THREE.Vector3(0, 0, 0), group.quaternion.clone(), 0.4),
			]);
			if (!animation.active()) { clear(); return; }
			await animation.wait(seconds);
			if (!animation.active()) { clear(); return; }
			await animation.fade(group, "out", 0.2);
			clear();
			ctx.invalidate();
		},
	};
}
