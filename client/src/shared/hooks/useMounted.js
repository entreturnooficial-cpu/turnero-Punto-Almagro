import { useEffect, useRef } from 'react';

/** ref.current: si sigue en pantalla. Para no hacer nada con una respuesta que llega cuando ya se fue. */
export function useMounted() {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
