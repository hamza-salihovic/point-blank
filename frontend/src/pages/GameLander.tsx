import { useEffect, useRef, useState } from "react";
import WebGL from "three/addons/capabilities/WebGL.js";
import { createScene } from "../canvas/scene";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { useBackendStatus } from "../hooks/useBackendStatus";
import { usePageTitle } from "../hooks/usePageTitle";

export function GameLander() {
const { health, users, error } = useBackendStatus();
const canvasRef = useRef<HTMLCanvasElement>(null);
const fpsRef = useRef<HTMLSpanElement>(null);//span element
const [webgl] = useState(() => WebGL.isWebGL2Available());
usePageTitle("Scene demo");

useEffect(() => {
	if (!webgl) {//check using useState;
		return;
	}
	const canvas = canvasRef.current;
	if (canvas === null) {
		return;
	}
	const scene = createScene(canvas, {
		onFps: (fps) => { //fps updater
			if (fpsRef.current !== null) {
			fpsRef.current.textContent = `fps: ${fps}`;
			}
		},
	});
	return () => scene.dispose();
}, [webgl]);

	return (
	<main className="flex h-dvh min-h-0 flex-col gap-3 bg-canvas p-5 text-ink">
	<Header database={health?.database ?? null} users={users} error={error} fpsRef={fpsRef} />
			<div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-card border border-line bg-surface">
				{webgl ? (
					<canvas ref={canvasRef} className="block h-full w-full [image-rendering:pixelated]" />
				) : (
					<p className="p-6 text-sm text-muted">
						WebGL is not supported in this browser.
					</p>
				)}
			</div>
	<p className="text-xs text-faint">
		Scene demo · press the on-screen controls to fire.
	</p>
	<Footer />
	</main>
);
}
