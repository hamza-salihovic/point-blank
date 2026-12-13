import { type SceneContext, drawFPS } from "./stateInit";

export function initFunction(ctx: SceneContext, onFps: (fps: number) => void, updateScene: (dt: number) => boolean, maxFps?: number): void
{
	const canvas = ctx.renderer.domElement;
	drawFPS(ctx, onFps, updateScene, maxFps);
	
	const resize = () => {
		ctx.resize()
	}
	
	const observer = new ResizeObserver(resize);
	observer.observe(canvas);

	const zoom = (event: WheelEvent): void => {
		event.preventDefault();
		const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? canvas.clientHeight : 1;
		ctx.camera.fov = Math.min(Math.max(ctx.camera.fov + event.deltaY * unit * 0.04, 20), 80);
		ctx.camera.updateProjectionMatrix();
		ctx.invalidate();
	};
	canvas.addEventListener("wheel", zoom, { passive: false });
	ctx.touch({ dispose: () => canvas.removeEventListener("wheel", zoom) });
	
	ctx.touch({ dispose(){observer.disconnect()} });
	resize() // apply the initial size
}