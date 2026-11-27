import { type SceneContext, drawFPS } from "./stateInit";

export function initFunction(ctx: SceneContext, onFps: (fps: number) => void, updateScene: (dt: number) => boolean): void
{
	const canvas = ctx.renderer.domElement;
	drawFPS(ctx, onFps, updateScene);
	
	const resize = () => {
		const width = canvas.clientWidth
		const height = canvas.clientHeight
		if (width === 0 || height === 0) return

		ctx.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
		ctx.renderer.setSize(width, height, false)

		ctx.camera.aspect = width / height
		ctx.camera.updateProjectionMatrix()
	}
	
	const observer = new ResizeObserver(resize);
	observer.observe(canvas);
	
	ctx.touch({ dispose(){observer.disconnect()} });
	resize() // apply the initial size
}