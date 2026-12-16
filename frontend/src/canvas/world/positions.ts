import * as THREE from "three";

/** A pose as plain numbers, so a GUI can bind each axis and copying one is a single literal. */
export type PoseValues = {
	x: number; y: number; z: number;
	rotX: number; rotY: number; rotZ: number;
};

/**
 * Every fixed world-space value the scene shares between modules. Each world module takes this
 * instead of writing its own literals, so moving the table or the dealer moves everything that
 * hangs off them. Adding a value is one line here plus the one read that uses it; deleting it is
 * the same line removed, and nothing else changes.
 */
export type ScenePositions = {
	/** Top of the table model (from Table.glb's bounds): anything resting on it sits at this height. */
	tableSurfaceY: number;
	/** Point on the table the player's view is aimed at when the scene starts. */
	lookAt: THREE.Vector3;
	/** Where the player sits. Copy it before mutating; seatPlayer does not. */
	seat: { x: number; y: number; z: number; fov: number };
	/** The dealer across the table. */
	dealer: THREE.Vector3;
	gun: {
		/** In the player's hands, barrel down the table. */
		inHand: PoseValues;
		/** On the table: x/z are offsets from its centre, y is a lift above its surface. */
		onTable: PoseValues;
		/** In the opponent's hands, mirrored across the table. */
		opponent: PoseValues;
		/** Absolute gun poses for each shooter/target state; GUI values replace these directly. */
		aim: {
			self: { self: PoseValues; opponent: PoseValues };
			opponent: { self: PoseValues; opponent: PoseValues };
		};
	};
	/** The announcement shells, relative to the table's centre. */
	loadout: {
		/** Sideways distance of each row from the centre: live on one side, blank on the other. */
		rowX: number;
		/** z of the row's centre, towards the player. */
		rowZ: number;
		/** Gap between shells; shrinks so a long row still fits inside `span`. */
		spacing: number;
		/** Longest a row may get, keeping it inside the table. */
		span: number;
		/** Height of a case's axis above the table when it lies on its side. */
		radius: number;
	};
};

/** Rotations use euler order "YXZ": yaw first, then the lay-flat roll, then pitch. */
export const POSITIONS: ScenePositions = {
	tableSurfaceY: 1.125,
	lookAt: new THREE.Vector3(0, 1.05, -1.2),
	seat: { x: 0, y: 1.8, z: 2.2, fov: 70 },
	dealer: new THREE.Vector3(0, 1.5, -2.2),
	gun: {
		inHand: { x: 0.24, y: 1.14, z: 0.5, rotX: 1.5, rotY: 0, rotZ: -1.5 },
		onTable: { x: 0, y: 0, z: 0, rotX: Math.PI / 2, rotY: 0, rotZ: 0 },
		opponent: { x: -0.24, y: 1.14, z: -0.6, rotX: 1.6, rotY: 0, rotZ: 1.3 },
		aim: {
			self: {
				self: { x: 0.70, y: 1.20, z: 1, rotX: 0, rotY: -2.15, rotZ: 0 },
				opponent: { x: 0.26, y: 1.14, z: 0.15, rotX: 0, rotY: 1.6, rotZ: -0.05 },
			},
			opponent: {
				self: { x: -0.45, y: 1, z: -1.5, rotX: 0, rotY: -1.38, rotZ: 0 },
				opponent: { x: -0.75, y: 1, z: -0.9, rotX: 0, rotY: 1.1, rotZ: 0.1 },
			},
		},
	},
	loadout: { rowX: 0.34, rowZ: 1, spacing: 0.1, span: 0.8, radius: 0.028 },
};
