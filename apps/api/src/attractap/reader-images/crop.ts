import type { CropRect } from './reader-jpeg';

/** A region of a picture in fractions (0..1) of its width and height, so it holds for every size of the picture. */
export interface FocusBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Room kept around the box, on each side, as a share of the box. */
export const FOCUS_PADDING = 0.08;
/** A crop is never smaller than this share of the largest rectangle of its shape: no extreme zoom. */
export const MIN_CROP_SHARE = 0.35;

/**
 * The rectangle a reader picture is cut to: the smallest of the variant's aspect (width / height) that holds the
 * focus box with padding, centred on the box and moved inside the picture. Never larger than the largest rectangle of
 * that aspect that fits the picture, never smaller than {@link MIN_CROP_SHARE} of it. Without a box: the centre.
 */
export function cropAround(picture: { width: number; height: number }, aspect: number, box: FocusBox | null): CropRect {
  const { width: pictureWidth, height: pictureHeight } = picture;
  const largestWidth = Math.min(pictureWidth, pictureHeight * aspect);
  let width = largestWidth;
  let centreX = pictureWidth / 2;
  let centreY = pictureHeight / 2;
  if (box) {
    const boxWidth = (box.x1 - box.x0) * pictureWidth * (1 + 2 * FOCUS_PADDING);
    const boxHeight = (box.y1 - box.y0) * pictureHeight * (1 + 2 * FOCUS_PADDING);
    width = Math.min(largestWidth, Math.max(boxWidth, boxHeight * aspect, largestWidth * MIN_CROP_SHARE));
    centreX = ((box.x0 + box.x1) / 2) * pictureWidth;
    centreY = ((box.y0 + box.y1) / 2) * pictureHeight;
  }
  const height = width / aspect;
  const left = Math.min(Math.max(centreX - width / 2, 0), pictureWidth - width);
  const top = Math.min(Math.max(centreY - height / 2, 0), pictureHeight - height);
  const rectWidth = Math.min(pictureWidth, Math.max(1, Math.round(width)));
  const rectHeight = Math.min(pictureHeight, Math.max(1, Math.round(height)));
  // Rounding must not push the rectangle over the edge, nor leave it without area: a picture of a pixel or two
  // rounds the position up to the edge.
  const rect = {
    left: Math.min(Math.round(left), pictureWidth - rectWidth),
    top: Math.min(Math.round(top), pictureHeight - rectHeight),
    width: rectWidth,
    height: rectHeight,
  };
  return rect;
}
