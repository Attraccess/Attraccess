export interface Point {
  x: number;
  y: number;
}

/** A QR code found in a frame. The corners run clockwise from the code's top left, in pixels of the video. */
export interface FoundCode {
  text: string;
  corners: [Point, Point, Point, Point];
}

/** A found code with the answer of the page that scans: `problem` says why it cannot be used, null when it can. */
export interface JudgedCode extends FoundCode {
  problem: string | null;
}

export interface FrameSize {
  width: number;
  height: number;
}
