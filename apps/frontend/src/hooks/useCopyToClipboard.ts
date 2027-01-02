import { useToastMessage } from '../components/toastProvider';

export interface CopyToastText {
  title: string;
  description?: string;
}

async function writeToClipboard(text: string): Promise<void> {
  if (!navigator?.clipboard?.writeText) throw new Error('The browser has no Clipboard API');
  await navigator.clipboard.writeText(text);
}

/**
 * Returns a function that copies text to the clipboard and toasts the outcome. The caller supplies
 * the texts, so each screen keeps its own wording. Nothing to copy, a browser without the Clipboard
 * API and a rejected write all end in the failure toast. `write` replaces how the text is copied.
 */
export function useCopyToClipboard(failure: CopyToastText, write = writeToClipboard) {
  const toast = useToastMessage();
  return async (text: string | undefined, success: CopyToastText) => {
    if (!text) {
      toast.error(failure);
      return;
    }
    try {
      await write(text);
    } catch {
      toast.error(failure);
      return;
    }
    toast.success(success);
  };
}
