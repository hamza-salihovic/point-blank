import * as THREE from "three";
import { stateInit } from "./stateInit";
import { initFunction } from "./init";
import { spawnOrb, spawnLabel, updateLabel } from "./3dSpawn";

type SceneOptions = { onFps: (fps: number) => void };
export function createScene(canvas: HTMLCanvasElement, { onFps }: SceneOptions): () => void {
	

const ctx = stateInit(canvas);

//-------- workspace
const needRender = true;
const camera = ctx.camera;
const touch = ctx.touch;
const scene = ctx.scene;



let descent= true;
let velo =  -1;
let bounces = 0;
const updateScene = (dt: number): boolean => {
	if (needRender === true) {

		if (descent === false){//orb bounce animation
			velo -= 2.6 * dt;
			orbgroup.position.y -= dt * velo;
			if(orbgroup.position.y >= 0.5){
				bounces++;
				updateLabel(orbLabel, {text: `bounce ${bounces}`})
				velo = -velo*0.6;
				descent = true;
			}
		}
		else{
			velo -= 2.6 * dt;
			orbgroup.position.y += dt * velo;
			if(orbgroup.position.y <= 0){
				descent = false;
			}
		}
		if(TimerSprite.position.x <= 4) //sprite travel animation
			TimerSprite.position.x += dt;
		else if(TimerSprite.position.y >= -2.2)
			TimerSprite.position.y -= dt;
		else
			TimerSprite.position.set(-2, 2.2, -5);
		return true;
	}
	return false;
};


const orbgroup = new THREE.Group();//orb creation
orbgroup.add(spawnOrb(ctx));
const orbLabel = touch(spawnLabel(ctx, {text: "bounce"}));
orbLabel.position.set(0,1,0.6);
orbgroup.add(orbLabel);
scene.add(orbgroup);


// using the label spawn function
const TimerSprite = touch(spawnLabel(ctx, { text: "hey", background: "rgb(25, 23, 63)" }));
camera.add(TimerSprite);
TimerSprite.position.set(-2, 2.2, -5);
let i = 0;
const labelTimer = window.setInterval(() => {
	updateLabel(TimerSprite,{text:`heyo ${i}`, scale: +`${0.2}`} );
	i++;
}, 500);


//-------- workspace


initFunction(ctx, onFps, updateScene);
return () => {
	ctx.renderer.setAnimationLoop(null);
	window.clearInterval(labelTimer);
	for (const disposable of ctx.dispose) {disposable.dispose();}
};
}
