import * as THREE from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"


type Disposable = { dispose(): void, name?: string };
export interface SceneContext {
	scene: THREE.Scene,
	camera: THREE.PerspectiveCamera,
	renderer: THREE.WebGLRenderer
	dispose: Disposable[]
	touch: <T extends Disposable>(func: T) => T,
	controls: OrbitControls
}


export function drawFPS(ctx: SceneContext, onFps: (fps: number) => void, updateScene: (dt: number) => boolean){
	const timer = ctx.touch(new THREE.Timer());
	timer.connect(document);
	let dt = 0;
	let acc = 0;
	let real = 0;
	let average = 0;
	const smoothing = 0.99;
	const targetfps = 30;
	let fps = targetfps;
	let moved;
	const frameinterval = 1/targetfps;

	ctx.renderer.setAnimationLoop((time: number) => {
		timer.update(time);
		dt = timer.getDelta();
		acc += dt; // accumulator 
		real += dt; //real elasped time since last frame
		if (acc < (frameinterval)) return; // if acc matches 1 frame
		acc %= frameinterval;
		
		//just logging current framerate and smoothing changes
		average = 1/real;
		fps = (fps * smoothing) + (average * (1-smoothing));
		onFps(Math.round(fps));
		//actual use rendering here.
		moved = ctx.controls.update();
		if (updateScene(real) || moved){
		ctx.renderer.render(ctx.scene, ctx.camera);
		}
		real = 0;
	})
}



export function stateInit(canvas: HTMLCanvasElement): SceneContext
{
	const dispose: Disposable[] = [];
	const touch =  <T extends Disposable>(func: T): T =>{ dispose.push(func); return func};
	
	const renderer  = touch(new THREE.WebGLRenderer({canvas, antialias: true}));
	renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(70, 
		canvas.clientWidth/canvas.clientHeight, 0.1, 100);
	camera.position.z = 5;
	scene.background = new THREE.Color(0x0a0a0f);
	scene.add(new THREE.AmbientLight(0xffffff, 0.03));
	
	const controls = touch(new OrbitControls(camera, canvas));
	controls.enableDamping= true;
	controls.dampingFactor = 0.03;

	
	const sunlight = new THREE.DirectionalLight(0xffffff);
	sunlight.position.set(-2,0.5,1.5);
	scene.add(sunlight);
	scene.add(camera);


	return { scene, camera, renderer, dispose, touch, controls}
}