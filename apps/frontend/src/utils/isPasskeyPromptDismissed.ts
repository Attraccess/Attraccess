/** Whether the user closed the browser's passkey prompt or it timed out; that is not worth an error message. */
export function isPasskeyPromptDismissed(error: unknown): boolean {
  return error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'AbortError');
}
