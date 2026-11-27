import * as THREE from "three"
import { SceneContext } from "./stateInit"


export function spawnOrb(ctx: SceneContext): THREE.Mesh{
	const touch = ctx.touch;
	const geo = touch(new THREE.IcosahedronGeometry(1, 9));
	const mat = touch(new THREE.MeshStandardMaterial({
		color: 0x0ff0f0,
		flatShading: true,
	}));
	const earthMesh = new THREE.Mesh(geo, mat);
	
	return earthMesh;
}

type LabelStyle = { text: string; background: string; color: string; scale: number };
type LabelOptions = Partial<LabelStyle>;

export function spawnLabel(ctx: SceneContext, options: LabelOptions = {}): THREE.Sprite {
	const texture = ctx.touch(new THREE.CanvasTexture(document.createElement("canvas")));
	texture.colorSpace = THREE.SRGBColorSpace;
	const sprite = new THREE.Sprite(ctx.touch(new THREE.SpriteMaterial({ map: texture, transparent: true })));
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


