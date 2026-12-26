function probe(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    // A browser keeps few contexts at a time: this one is given back at once.
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!context;
  } catch {
    return false;
  }
}

let supported: boolean | undefined;

/** Whether this browser can draw 3D; without it the pages show a message instead of the view. Tried once per page. */
export const hasWebGl = (): boolean => (supported ??= probe());

/** Phones and small computers get the coarser layer preview. */
export function isWeakDevice(): boolean {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return (memory !== undefined && memory <= 4) || window.matchMedia?.('(pointer: coarse)').matches === true;
}
