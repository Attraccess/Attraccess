import { useEffect, useRef, useState } from 'react';

/**
 * The language the visual editor runs in. It cannot change its language while it runs, so the page mounts it anew for
 * another one; `prepareRemount` runs first and must bring everything visible in the canvas into the value the new
 * editor starts from. Until it is done, or when it fails, the editor stays in the old language and keeps its content.
 */
export function useEditorLanguage(appLanguage: string, prepareRemount: () => Promise<void>): string {
  const [editorLanguage, setEditorLanguage] = useState(appLanguage);
  const prepare = useRef(prepareRemount);
  prepare.current = prepareRemount;

  useEffect(() => {
    if (appLanguage === editorLanguage) return;
    let cancelled = false;
    prepare.current().then(
      () => {
        if (!cancelled) setEditorLanguage(appLanguage);
      },
      (error) => console.error('The email editor could not take over the new language', error),
    );
    return () => {
      cancelled = true;
    };
  }, [appLanguage, editorLanguage]);

  return editorLanguage;
}
