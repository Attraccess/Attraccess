/** The longest side of the preview picture that is saved with a sliced file. */
const MAX_SIDE = 512;

/** A PNG of a canvas, scaled down for a preview; null when the browser cannot make one. */
export function pictureOf(canvas: HTMLCanvasElement): Promise<Blob | null> {
  const factor = Math.min(1, MAX_SIDE / Math.max(canvas.width, canvas.height, 1));
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(canvas.width * factor));
  small.height = Math.max(1, Math.round(canvas.height * factor));
  const context = small.getContext('2d');
  if (!context) return Promise.resolve(null);
  context.drawImage(canvas, 0, 0, small.width, small.height);
  return new Promise((resolve) => small.toBlob(resolve, 'image/png'));
}
