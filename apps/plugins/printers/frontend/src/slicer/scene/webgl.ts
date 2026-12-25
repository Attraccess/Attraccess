/** Whether this browser can draw 3D; without it the pages show a message instead of the view. */
export function hasWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Phones and small computers get the coarser layer preview. */
export function isWeakDevice(): boolean {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return (memory !== undefined && memory <= 4) || window.matchMedia?.('(pointer: coarse)').matches === true;
}
