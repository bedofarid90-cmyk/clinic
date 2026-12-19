import { useEffect, useState } from 'react';

/**
 * Converts a Blob/File into a temporary Object URL and always revokes it
 * on change or unmount to avoid leaking browser memory.
 */
export function useObjectUrl(blob) {
  const [url, setUrl] = useState('');

  useEffect(() => {
    if (!blob) {
      setUrl('');
      return undefined;
    }
    const nextUrl = URL.createObjectURL(blob);
    setUrl(nextUrl);
    return () => URL.revokeObjectURL(nextUrl);
  }, [blob]);

  return url;
}
