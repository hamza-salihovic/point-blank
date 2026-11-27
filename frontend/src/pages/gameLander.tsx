import { useEffect, useRef, useState } from "react";
import WebGL from "three/addons/capabilities/WebGL.js";
import { createScene } from "../canvas/scene";
import { Header } from "../components/Header";
import { useBackendStatus } from "../hooks/useBackendStatus";

export function GameLander() {
  const { health, users, error } = useBackendStatus();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);//span element
  const [webgl] = useState(() => WebGL.isWebGL2Available());

  useEffect(() => {
    if (!webgl) {//check using useState;
      return;
    }
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    return createScene(canvas, {
      onFps: (fps) => { //fps updater
        if (fpsRef.current !== null) {
          fpsRef.current.textContent = `fps: ${fps}`;
        }
      },
    });
  }, [webgl]);

  return (
    <main className="flex h-dvh pt-0.5 flex-col gap-1 bg-zinc-900 p-6 text-zinc-100">
      <Header database={health?.database ?? null} users={users} error={error} fpsRef={fpsRef} />
      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border-2 border-cyan-900 bg-zinc-800 shadow-lg shadow-cyan-950/50">
        {webgl ? (
          <canvas ref={canvasRef} className="block h-full w-full" />
        ) : (
          <p className="p-6 text-zinc-400">Webgl is not supported</p>
        )}
      </div>
    </main>
  );
}
