import { useEffect, useState } from 'react';

/** El instante actual (ms), actualizado cada `every` ms: para lo que vence solo, como un turno retenido. */
export function useNow(every = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}
