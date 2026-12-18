import * as THREE from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import type { SceneContext } from "./stateInit"
import { psxify } from "./psx"

const modelLoader = new GLTFLoader()

type ModelResources = {
	meshes: THREE.Mesh[];
	geometries: Set<THREE.BufferGeometry>;
	materials: Set<THREE.Material>;
	textures: Set<THREE.Texture>;
};

const collectModelResources = (object: THREE.Object3D): ModelResources => {
	const resources: ModelResources = {
		meshes: [],
		geometries: new Set(),
		materials: new Set(),
		textures: new Set(),
	};
	object.traverse((node) => {
		if (!(node instanceof THREE.Mesh)) return;
		resources.meshes.push(node);
		resources.geometries.add(node.geometry);
		const materials = Array.isArray(node.material) ? node.material : [node.material];
		for (const material of materials) {
			resources.materials.add(material);
			for (const value of Object.values(material)) {
				if (value instanceof THREE.Texture) resources.textures.add(value);
			}
		}
	});
	return resources;
};

type ModelOptions = {
	scale: number,
	renderorder: number,
	onLoad: (model: THREE.Group, container: THREE.Group) => void,
	onError: (error: unknown) => void,
};

/**
 * Frees every geometry, material and texture under an object. Used for models that arrived after
 * their scene was disposed, and for previews the caller owns; meshes share resources, so each is
 * disposed once.
 */
export function disposeObject(object: THREE.Object3D): void {
	const resources = collectModelResources(object);
	for (const geometry of resources.geometries) geometry.dispose();
	for (const texture of resources.textures) texture.dispose();
	for (const material of resources.materials) material.dispose();
}

const modelLoads = new WeakMap<THREE.Object3D, Promise<void>>();

/** Resolves once a spawned model's children exist (or once its load has failed), never rejects. */
export function whenLoaded(object: THREE.Object3D): Promise<void> {
	return modelLoads.get(object) ?? Promise.resolve();
}

export function spawnModel(ctx: SceneContext, url: string, options: Partial<ModelOptions> = {}): THREE.Group {
	const { scale = 1, renderorder = 0, onLoad, onError } = options;
	const group = new THREE.Group();
	let resolveLoad = (): void => {};
	const loaded = new Promise<void>((resolve) => { resolveLoad = resolve; });
	modelLoads.set(group, loaded);
	modelLoader.load(url, (gltf) => {
		// StrictMode mounts, then unmounts, then mounts again: mount 1's files can land after
		// its scene is gone, and registering them there would leak the geometry and materials.
		if (ctx.torn) {
			disposeObject(gltf.scene);
			resolveLoad();
			return;
		}
		const model = gltf.scene;
		model.scale.setScalar(scale);
		const resources = collectModelResources(model);
		for (const geometry of resources.geometries) ctx.touch(geometry);
		for (const material of resources.materials) {
			// Every model in this scene wears the PS1 look; touch() itself only disposes.
			psxify(material);
			ctx.touch(material);
		}
		for (const texture of resources.textures) ctx.touch(texture);
		resources.meshes.forEach((mesh, index) => { mesh.renderOrder = renderorder + index; });
		if (renderorder > 0 && resources.meshes.length > 0) {
			resources.meshes[0].onBeforeRender = (renderer) => { renderer.clearDepth(); };
		}
		group.add(model);
		onLoad?.(model, group);
		resolveLoad();
		ctx.invalidate();
	}, undefined, (error) => {
		if (onError) {
			onError(error);
		} else {
			// eslint-disable-next-line no-console -- model load failures need a visible diagnostic
			console.warn(`Failed to load model "${url}"`, error);
		}
		resolveLoad();
	});
	return group;
}

/** Loads a model for one-off use; the caller owns and disposes it. */
export function loadModel(url: string): Promise<THREE.Group> {
	return new Promise((resolve, reject) => {
		modelLoader.load(url, (gltf) => { resolve(gltf.scene); }, undefined, reject);
	});
}

type OrbOptions = { color: THREE.ColorRepresentation; radius: number; detail: number };

export function spawnOrb(ctx: SceneContext, options: Partial<OrbOptions> = {}): THREE.Mesh{
	const { color = 0x0ff0f0, radius = 1, detail = 2 } = options;
	const geo = ctx.touch(new THREE.IcosahedronGeometry(radius, detail));
	const mat = ctx.touch(new THREE.MeshStandardMaterial({
		color,
		flatShading: true,
		roughness: 0.45,
		metalness: 0.15,
	}));
	psxify(mat);
	return new THREE.Mesh(geo, mat);
}

export function spawnBox(
	ctx: SceneContext,
	size: [number, number, number],
	color: string,
	metalness = 0.2,
	roughness = 0.7,
): THREE.Mesh {
	const [width, height, depth] = size;
	const geo = ctx.touch(new THREE.BoxGeometry(width, height, depth));
	const mat = ctx.touch(new THREE.MeshStandardMaterial({ color, metalness, roughness }));
	psxify(mat);
	return new THREE.Mesh(geo, mat);
}

export function spawnPlane(ctx: SceneContext, width: number, height: number, color: string): THREE.Mesh {
	const geo = ctx.touch(new THREE.PlaneGeometry(width, height));
	const mat = ctx.touch(new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
	psxify(mat);
	return new THREE.Mesh(geo, mat);
}

type LabelStyle = { text: string; background: string; color: string; scale: number };
type LabelOptions = Partial<LabelStyle>;

export function spawnLabel(ctx: SceneContext, options: LabelOptions = {}): THREE.Sprite {
	const texture = ctx.touch(new THREE.CanvasTexture(document.createElement("canvas")));
	texture.colorSpace = THREE.SRGBColorSpace;
	const sprite = new THREE.Sprite(ctx.touch(new THREE.SpriteMaterial({ map: texture, transparent: true, name: "label" })));
	sprite.userData = { text: "placeholder", background: "#3a6", color: "#fff", scale: 0.5, ...options };
	updateLabel(sprite);
	return sprite;
}

export function updateLabel(sprite: THREE.Sprite, options: LabelOptions = {}): void {
	const style = Object.assign(sprite.userData, options) as LabelStyle;
	const texture = sprite.material.map!;
	const canvas = texture.image as HTMLCanvasElement;
	const ctx = canvas.getContext("2d")!;
	ctx.font = "48px system-ui, sans-serif";
	canvas.width = Math.ceil(ctx.measureText(style.text).width) + 48;
	canvas.height = 96; // 96
	ctx.font = "48px system-ui, sans-serif";
	ctx.fillStyle = style.background;
	ctx.fillRect(canvas.width * 0.05, canvas.height * 0.15, canvas.width * 0.9, canvas.height * 0.7);
	ctx.fillStyle = style.color;
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.fillText(style.text, canvas.width / 2, canvas.height / 2);
	texture.dispose();
	texture.needsUpdate = true;
	sprite.scale.set(style.scale * canvas.width / canvas.height, style.scale, style.scale);
}
