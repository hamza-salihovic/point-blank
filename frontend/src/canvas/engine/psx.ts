import * as THREE from "three";


// reference shader has been adopted from ...
// Francisco Cidade  |  https://fcidade.com  |  https://fcidade.itch.io

/**
 * The PlayStation 1 look, in one place. Every material patched by psxify() reads these values at
 * draw time, so editing one repaints on the next drawn frame without a shader recompile.
 */
export const psxSettings = {
	/** Screen grid that vertices snap to, in screen pixels. 1 is the pixel grid (barely visible); 16 is very coarse. */
	pixelSize: 3,
	/** Whole-number downscale of the drawing buffer: 1 is native, 3 renders one ninth of the pixels. */
	renderScale: 1,
	/** Brightness steps per colour channel. 31 is the console's 5 bits; 255 disables quantisation. */
	colorLevels: 31,
	/** Strength of the ordered dither. 0 gives flat colour bands; 1 is the console's mix. */
	dither: 1,
	/** How far a texture may swim, in UV repeats. 0 keeps textures perspective-correct. */
	affine: 0,
	/** Maximum animated vertex offset per axis in object-space units. 0 leaves geometry still. */
	jitter: 0.0004,
};

// One uniform set shared by every patched material; three uploads it once per program.
const uniforms = {
	uResolution: { value: new THREE.Vector2(1, 1) },
	uPixelSize: { value: 0 },
	uColorLevels: { value: 0 },
	uDither: { value: 0 },
	uAffine: { value: 0 },
	uJitter: { value: 0 },
	uTime: { value: 0 },
};

const JITTER_HZ = 12;

/** Whole-number factor the drawing buffer is reduced by. */
export const renderScale = (): number => Math.max(1, Math.round(psxSettings.renderScale));

/** Drawing-buffer size in whole pixels for a CSS-sized canvas at the current render scale. */
export const bufferSize = (width: number, height: number, scale = renderScale()): { width: number; height: number } => ({
	width: Math.max(1, Math.floor(width / scale)),
	height: Math.max(1, Math.floor(height / scale)),
});

// Snap and dither are screen-size settings, so they shrink with the buffer: at scale 3 one buffer
// pixel already covers three screen pixels, and going coarser would wobble geometry nine times harder.
const pixelGrid = (): number => Math.max(1, Math.round(psxSettings.pixelSize / renderScale()));

const VERTEX_DECL = /* glsl */`
uniform vec2 uResolution;
uniform float uPixelSize;
uniform float uTime;
uniform float uJitter;
varying vec3 vPsxAffine;

// Noise fixed to the vertex position: coincident vertices of touching triangles hash the same way,
// so the surface stretches instead of splitting along its seams.
vec3 psxHash( vec3 p ) {
	p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) );
	p += dot( p, p.yxz + 33.33 );
	return fract( ( p.xxy + p.yxx ) * p.zyx );
}
`;

// Object-space noise: the silhouette shivers on its own, independent of the camera.
const VERTEX_JITTER = /* glsl */`
if ( uJitter > 0.0 ) {
	transformed += ( psxHash( position + uTime ) - 0.5 ) * uJitter;
}
`;

const VERTEX_BODY = /* glsl */`
#ifdef USE_MAP

	vPsxAffine = vec3( vMapUv * gl_Position.w, gl_Position.w );

#endif

// Screen-space snap: round the projected position to a fixed grid. As the camera turns, a vertex
// hops from one cell to the next, which is the PS1 wobble.
if ( gl_Position.w > 0.0 ) {
	vec2 grid = uResolution * 0.5 / max( uPixelSize, 1.0 );
	vec2 ndc = gl_Position.xy / gl_Position.w;
	gl_Position.xy = floor( ndc * grid + 0.5 ) / grid * gl_Position.w;
}
`;

const FRAGMENT_DECL = /* glsl */`
uniform float uPixelSize;
uniform float uColorLevels;
uniform float uDither;
uniform float uAffine;
varying vec3 vPsxAffine;

// The 4x4 ordered dither, built from four 2x2 ones.
float psxBayer2( vec2 p ) {
	p = floor( p );
	return fract( p.x * 0.5 + p.y * p.y * 0.75 );
}

// Round every colour to uColorLevels steps; the dither decides which way a value falls.
vec3 psxQuantize( vec3 color ) {
	vec2 cell = gl_FragCoord.xy / max( uPixelSize, 1.0 );
	float t = ( psxBayer2( cell * 0.5 ) * 0.25 + psxBayer2( cell ) - 0.5 ) * uDither;
	float levels = max( uColorLevels, 1.0 );
	return clamp( floor( color * levels + t + 0.5 ) / levels, 0.0, 1.0 );
}

// The affine coordinate is the perspective-correct one divided by the vertex depth, which is what the
// console did; uAffine caps how far the texture may slide, so 0 is plain perspective correction.
vec2 psxWarpUv( vec2 uv ) {
	vec2 shift = vPsxAffine.xy / max( vPsxAffine.z, 0.0001 ) - uv;
	return uv + shift * ( uAffine / max( uAffine + length( shift ), 0.0001 ) );
}
`;

const FRAGMENT_MAP = /* glsl */`
#ifdef USE_MAP

	vec4 sampledDiffuseColor = texture2D( map, psxWarpUv( vMapUv ) );

	#ifdef DECODE_VIDEO_TEXTURE

		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );

	#endif

	diffuseColor *= sampledDiffuseColor;

#endif
`;

const FRAGMENT_DITHER = /* glsl */`
#include <dithering_fragment>

gl_FragColor.rgb = psxQuantize( gl_FragColor.rgb );
`;

/** Patches a built-in material in place; call it before the material is rendered for the first time. */
export function psxify(material: THREE.Material): void {
	material.onBeforeCompile = (shader) => {
		Object.assign(shader.uniforms, uniforms);
		shader.vertexShader = shader.vertexShader
			.replace("#include <common>", `#include <common>\n${VERTEX_DECL}`)
			.replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERTEX_JITTER}`)
			.replace("#include <project_vertex>", `#include <project_vertex>\n${VERTEX_BODY}`);
		shader.fragmentShader = shader.fragmentShader
			.replace("#include <common>", `#include <common>\n${FRAGMENT_DECL}`)
			.replace("#include <map_fragment>", FRAGMENT_MAP)
			.replace("#include <dithering_fragment>", FRAGMENT_DITHER);
	};
}

/** Pushes the shared settings into every patched material; call once per frame before rendering. */
export function updatePsxUniforms(renderer: THREE.WebGLRenderer): void {
	renderer.getDrawingBufferSize(uniforms.uResolution.value);
	uniforms.uPixelSize.value = pixelGrid();
	uniforms.uColorLevels.value = psxSettings.colorLevels;
	uniforms.uDither.value = psxSettings.dither;
	uniforms.uAffine.value = psxSettings.affine;
	uniforms.uJitter.value = psxSettings.jitter;
	if (psxSettings.jitter > 0) uniforms.uTime.value = Math.floor(performance.now() * JITTER_HZ / 1000) / JITTER_HZ;
}
