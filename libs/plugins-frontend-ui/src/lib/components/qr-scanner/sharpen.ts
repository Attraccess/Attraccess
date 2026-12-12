/** How far around a pixel its surroundings reach, and how strongly the difference to them is exaggerated. */
const RADIUS = 2;
const AMOUNT = 3;

/**
 * Makes a blurred picture easier to decode: turns it grey and exaggerates every edge (an unsharp mask), in place. A
 * webcam with fixed focus cannot get a small code both large and sharp.
 */
export function sharpen({ data, width, height }: ImageData): void {
  const grey = new Float32Array(width * height);
  for (let i = 0; i < grey.length; i += 1)
    grey[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  const surroundings = boxBlur(boxBlur(grey, width, height, 1, width), height, width, width, 1);
  for (let i = 0; i < grey.length; i += 1) {
    // The array clamps to 0–255 by itself.
    const value = grey[i] + AMOUNT * (grey[i] - surroundings[i]);
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = value;
  }
}

/** Averages along one direction: `lines` lines of `length` pixels that lie `step` apart, the lines `lineStep` apart. */
function boxBlur(source: Float32Array, length: number, lines: number, step: number, lineStep: number): Float32Array {
  const result = new Float32Array(source.length);
  for (let line = 0; line < lines; line += 1) {
    const start = line * lineStep;
    // Beyond the border the outermost pixel repeats.
    const at = (position: number) => source[start + Math.min(Math.max(position, 0), length - 1) * step];
    let sum = 0;
    for (let offset = -RADIUS; offset <= RADIUS; offset += 1) sum += at(offset);
    for (let position = 0; position < length; position += 1) {
      result[start + position * step] = sum / (2 * RADIUS + 1);
      sum += at(position + RADIUS + 1) - at(position - RADIUS);
    }
  }
  return result;
}
