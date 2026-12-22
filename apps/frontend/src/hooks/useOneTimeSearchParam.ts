import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * A query parameter the API adds when it sends the browser back, such as an error code. It is read once and removed
 * from the URL, so a reload or a shared link does not show it again.
 */
export function useOneTimeSearchParam(name: string): [value: string | null, dismiss: () => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const fromUrl = searchParams.get(name);
  const [value, setValue] = useState(fromUrl);

  useEffect(() => {
    if (fromUrl === null) return;
    setSearchParams(
      (params) => {
        params.delete(name);
        return params;
      },
      { replace: true },
    );
  }, [fromUrl, name, setSearchParams]);

  return [value, () => setValue(null)];
}
