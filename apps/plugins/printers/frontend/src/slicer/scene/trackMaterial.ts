// How the lines of a print are drawn: one short bar per segment, as wide and as high as the nozzle laid it, with light
// and shade. All of them are one draw call.
import {
  BufferAttribute,
  Color,
  DataTexture,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  NearestFilter,
  RGBAFormat,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
} from 'three';
import type { LayerPath } from './meshData';

export type ColorBy = 'tool' | 'feature';
const COLORS = 256;

/**
 * The outline of a bar as [side, up, turned to the side]: flat above and below, bulging at the sides. Points where two
 * faces meet with a crease come twice.
 */
const OUTLINE: [side: number, up: number, turn: number][] = [
  [-1, 1, 0],
  [1, 1, 0],
  [1, 1, 1],
  [1, 0, 1],
  [1, -1, 1],
  [1, -1, 0],
  [-1, -1, 0],
  [-1, -1, 1],
  [-1, 0, 1],
  [-1, 1, 1],
];
/** Pairs of outline points with a face between them; the underside last. */
const FACES = [
  [0, 1],
  [2, 3],
  [3, 4],
  [7, 8],
  [8, 9],
  [5, 6],
];
/** The points a rounded end closes, in order. */
const END = [9, 2, 3, 4, 7, 8];
/** Without the underside and the ends: enough while the view moves. */
export const ROUGH_INDICES = (FACES.length - 1) * 6;

/** x: which end of the segment (2 and 3: the tip beyond it), y: side, z: up, w: turned to the side. */
function barShape(): { corners: Float32Array; index: Uint8Array } {
  const corners: number[] = [];
  for (const end of [0, 1]) for (const [side, up, turn] of OUTLINE) corners.push(end, side, up, turn);
  corners.push(2, 0, 0, 0, 3, 0, 0, 0);
  const far = OUTLINE.length;
  const index: number[] = [];
  for (const [a, b] of FACES) index.push(a, b, a + far, b, b + far, a + far);
  END.forEach((point, at) => {
    const next = END[(at + 1) % END.length];
    index.push(2 * far, next, point, 2 * far + 1, point + far, next + far);
  });
  return { corners: new Float32Array(corners), index: new Uint8Array(index) };
}

const vertexShader = `
  in vec4 corner;
  in vec4 line;
  in float top;
  in vec4 look;
  uniform sampler2D colors;
  uniform int row;
  uniform vec2 viewport;
  out vec3 tint;
  out vec3 facing;
  out vec3 toEye;

  void main() {
    int key = int((row == 0 ? look.y : look.x) + 0.5);
    vec4 color = texelFetch(colors, ivec2(key, row), 0);
    if (color.a < 0.5) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    tint = color.rgb;
    float halfWidth = look.z / 200.0;
    float halfHeight = look.w / 200.0;
    vec2 along = line.zw - line.xy;
    float size = length(along);
    along = size > 0.0 ? along / size : vec2(1.0, 0.0);
    vec2 aside = vec2(along.y, -along.x);

    bool isTip = corner.x > 1.5;
    bool isEnd = isTip ? corner.x > 2.5 : corner.x > 0.5;
    // The flat part is narrower by the bulge of the sides.
    float flatHalf = max(halfWidth - halfHeight, halfWidth * 0.3);
    float reach = corner.z == 0.0 ? halfWidth : flatHalf;
    vec3 at = vec3(isEnd ? line.zw : line.xy, top - halfHeight + corner.z * halfHeight);
    at.xy += aside * corner.y * reach;
    if (isTip) at.xy += along * halfWidth * (isEnd ? 0.8 : -0.8);

    vec4 seen = viewMatrix * vec4(at, 1.0);
    gl_Position = projectionMatrix * seen;
    toEye = normalize(cameraPosition - at);

    // Up close each line is round. From afar, where a line is hardly a pixel, that would flicker: there a wall is as
    // smooth as a wall and a surface as flat as a surface.
    float pixels = halfHeight * projectionMatrix[1][1] * viewport.y / max(-seen.z, 0.001);
    float detail = smoothstep(0.8, 2.5, pixels);
    vec3 sideways = vec3(aside * corner.y, 0.0);
    vec3 round = normalize(sideways + vec3(0.0, 0.0, corner.z * 0.9));
    vec3 plain = normalize(sideways * (1.0 - abs(toEye.z)) + vec3(0.0, 0.0, toEye.z + 0.001));
    facing = isTip
      ? vec3(along * (isEnd ? 1.0 : -1.0), 0.0)
      : corner.w > 0.5 ? normalize(mix(plain, round, detail)) : vec3(0.0, 0.0, corner.z);
  }`;

const fragmentShader = `
  in vec3 tint;
  in vec3 facing;
  in vec3 toEye;
  out vec4 pixel;

  const vec3 KEY = vec3(-0.36, -0.60, 0.71);
  const vec3 FILL = vec3(0.80, 0.45, 0.40);

  void main() {
    vec3 normal = normalize(facing);
    float light = 0.26 + 0.76 * max(dot(normal, KEY), 0.0) + 0.20 * max(dot(normal, FILL), 0.0);
    float shine = pow(max(dot(normal, normalize(KEY + normalize(toEye))), 0.0), 24.0);
    pixel = vec4(tint * light + 0.07 * shine, 1.0);
    pixel = linearToOutputTexel(pixel);
  }`;

/** The colours a print is drawn in, one row for its spools and one for its kinds of lines; hidden ones are not drawn. */
export function createTrackMaterial() {
  const pixels = new Uint8Array(COLORS * 2 * 4);
  const texture = new DataTexture(pixels, COLORS, 2, RGBAFormat);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = texture.magFilter = NearestFilter;
  const material = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader,
    fragmentShader,
    uniforms: { colors: { value: texture }, row: { value: 0 }, viewport: { value: new Vector2(1, 1) } },
  });
  return {
    material,
    /** `colors` holds one colour per spool or kind of line and is repeated when there are more of them. */
    paint(by: ColorBy, colors: readonly string[], hidden: ReadonlySet<number>): void {
      const row = by === 'tool' ? 0 : 1;
      material.uniforms['row'].value = row;
      for (let key = 0; key < COLORS; key++) {
        const { r, g, b } = shaded(colors[key % colors.length]);
        pixels.set([r, g, b, hidden.has(key) ? 0 : 255], (row * COLORS + key) * 4);
      }
      texture.needsUpdate = true;
    },
    size(width: number, height: number): void {
      material.uniforms['viewport'].value.set(width, height);
    },
    dispose(): void {
      texture.dispose();
      material.dispose();
    },
  };
}

/** Pure white and black leave no room for light and shade: the lines of a print could not be told apart. */
function shaded(color: string): { r: number; g: number; b: number } {
  const hsl = new Color(color).getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace);
  const { r, g, b } = new Color()
    .setHSL(hsl.h, hsl.s, Math.min(0.92, Math.max(0.17, hsl.l)), SRGBColorSpace)
    .getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace);
  return { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255) };
}

/** All lines of a print, in the order they are printed: the first n of them are its first layers. */
export function trackGeometry(path: LayerPath): InstancedBufferGeometry {
  const { corners, index } = barShape();
  const count = path.feature.length;
  const tops = new Float32Array(count);
  for (const { z, start, count: length } of path.layers) tops.fill(z, start, start + length);
  const looks = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    looks[i * 4] = path.feature[i];
    looks[i * 4 + 1] = path.tool[i];
    looks[i * 4 + 2] = path.width[i];
    looks[i * 4 + 3] = path.height[i];
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.setAttribute('corner', new BufferAttribute(corners, 4));
  geometry.setAttribute('line', new InstancedBufferAttribute(path.lines, 4));
  geometry.setAttribute('top', new InstancedBufferAttribute(tops, 1));
  geometry.setAttribute('look', new InstancedBufferAttribute(looks, 4));
  geometry.instanceCount = count;
  return geometry;
}
