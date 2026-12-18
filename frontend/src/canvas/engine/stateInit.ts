import * as THREE from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import {bufferSize, psxSettings, updatePsxUniforms} from "./psx";
import { createPhysics, type Physics } from "./physics";

type Disposable = { dispose(): void };
export interface SceneContext {
	scene: THREE.Scene,
	camera: THREE.PerspectiveCamera,
	renderer: THREE.WebGLRenderer
	dispose: Disposable[]
	touch: <T extends Disposable>(func: T) => T,
	controls: OrbitControls
	/** Null until Rapier has loaded its wasm; bodies can only be created after that. */
	readonly physics: Physics | null
	/** True once the scene has been disposed; async callbacks must stop touching it. */
	readonly torn: boolean
	/** Makes a mesh immovable in the physics world; safe to call before `physics` exists. */
	addStatic: (object: THREE.Object3D) => void
	/** Asks the loop for one more frame; call it after changing the scene without animating. */
	invalidate: () => void
	consumeDirty: () => boolean
	/** Rebuilds the drawing buffer from the canvas CSS size and the current render scale. */
	resize: () => void
}


export function drawFPS(ctx: SceneContext, onFps: (fps: number) => void, updateScene: (dt: number) => boolean, maxFps?: number){
	const timer = ctx.touch(new THREE.Timer());
	timer.connect(document);
	// Undefined or 0 is uncapped: every animation frame is simulated and drawn.
	const frameinterval = maxFps !== undefined && maxFps > 0 ? 1 / maxFps : 0;
	const reportInterval = 1;
	// Automatic downscale stops here; past it the picture is too coarse to read. The GUI can go further.
	const MAX_AUTO_SCALE = 5;
	// Consecutive slow windows needed before the buffer shrinks; one healthy window resets the count.
	const SLOW_WINDOWS = 5;
	let acc = 0;        // clamped time towards the next allowed frame
	let elapsed = 0;    // clamped time since the last processed frame
	let frames = 0;     // frames drawn in the current report window
	let windowTime = 0; // unclamped seconds since the window opened
	let grace = 0; // amount of times framerate was lower than allowed.
	ctx.renderer.setAnimationLoop((time: number) => {
		timer.update(time);
		const rawDt = timer.getDelta();
		const dt = Math.min(Math.max(rawDt, 0), 0.1);
		if (rawDt > 0) windowTime += rawDt;
		acc += dt;
		elapsed += dt;
		if (acc < frameinterval) return; // capped: skip this animation frame
		acc = frameinterval > 0 ? acc % frameinterval : 0;

		frames++;
		if (windowTime >= reportInterval) {
			const reading = Math.round(frames / windowTime);
			onFps(reading);
			frames = 0;
			windowTime = 0;
			// Too slow: render fewer pixels. The buffer is rebuilt and the next window measures it.
			const floor = maxFps !== undefined && maxFps > 0 ? Math.min(30, Math.max(1, maxFps - 2)) : 30;
			if (reading >= floor) {
				// A healthy window cancels a slow run, so one load hitch cannot degrade the buffer.
				grace = 0;
			} else if (psxSettings.renderScale < MAX_AUTO_SCALE) {
				grace += 1;
				if (grace >= SLOW_WINDOWS) {
					psxSettings.renderScale += 1;
					ctx.resize();
					grace = 0;
				}
			}
		}
		const moved = ctx.controls.update();
		const physicsChanged = ctx.physics !== null && ctx.physics.step(elapsed);
		const sceneChanged = updateScene(elapsed);
		if (ctx.consumeDirty() || moved || sceneChanged || physicsChanged || psxSettings.jitter > 0){
			updatePsxUniforms(ctx.renderer);
			ctx.renderer.render(ctx.scene, ctx.camera);
		}
		elapsed = 0;
	})
}



export function stateInit(canvas: HTMLCanvasElement): SceneContext
{
	const dispose: Disposable[] = [];
	const touch =  <T extends Disposable>(func: T): T =>{ 
		dispose.push(func);
		return func};
	
	let physics: Physics | null = null;
	let torn = false;
	dispose.push({ dispose() { torn = true; } });
	
	const width = Math.max(1, canvas.clientWidth);
	const height = Math.max(1, canvas.clientHeight);
	const renderer  = touch(new THREE.WebGLRenderer({canvas}));
	renderer.setSize(width, height, false);
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(70, width / height, 0.1, 100);
	camera.position.z = 5;
	scene.background = new THREE.Color(0x0a0a0f);
	scene.add(camera);

	const controls = touch(new OrbitControls(camera, canvas));
	controls.enableDamping = true;
	controls.dampingFactor = 0.06;
	controls.rotateSpeed = 0.35;
	controls.enablePan = false;
	controls.enableZoom = false;

	// The camera framing and the lights belong to the world (see world/seat.ts and world/room.ts).
	let dirty = true;
	// Meshes registered before Rapier is ready are boxed once the world arrives.
	const statics: THREE.Object3D[] = [];

	// The only place the drawing buffer changes size: the resize observer and the render-scale
	// setting both come through here.
	const resize = (): void => {
		const width = canvas.clientWidth;
		const height = canvas.clientHeight;
		if (width === 0 || height === 0) return;
		const buffer = bufferSize(width, height);
		// Ratio stays 1 and the buffer is sized in whole pixels: three r187 floors in setSize but
		// rounds in setViewport, so a fractional ratio leaves a one-pixel seam. Scaling the buffer
		// instead of the CSS size is what the browser then upscales, with nearest-neighbour.
		renderer.setPixelRatio(1);
		renderer.setSize(buffer.width, buffer.height, false);
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
		dirty = true;
	};

	const ctx: SceneContext = {
		scene, camera, renderer, dispose, touch, controls,
		get physics() { return physics; },
		get torn() { return torn; },
		addStatic: (object) => {
			// Queued while Rapier loads, added straight away once it is there.
			if (physics === null) statics.push(object);
			else physics.addStatic(object);
		},
		invalidate: () => { dirty = true; },
		consumeDirty: () => {
			const wasDirty = dirty;
			dirty = false;
			return wasDirty;
		},
		resize,
	};

	// Rapier loads asynchronously, so the world arrives after the scene has already been handed out.
	void createPhysics(ctx).then((loaded) => {
		if (torn) {
			loaded.world.free();
			return;
		}
		for (const object of statics) loaded.addStatic(object);
		statics.length = 0;
		physics = loaded;
		ctx.invalidate();
	}).catch((error) => {
		// eslint-disable-next-line no-console -- physics initialization failures need a visible diagnostic
		console.warn("Failed to initialize physics", error);
		ctx.invalidate();
	});

	return ctx;
}
