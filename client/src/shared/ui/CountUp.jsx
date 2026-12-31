import { useLayoutEffect, useRef } from 'react';
import { isStill, tween } from '../utils/motion.js';

/** Un número que sube hasta su valor al aparecer, y del anterior al nuevo cuando cambia. delay: solo la primera vez. */
export function CountUp({ value, delay = 0 }) {
  const ref = useRef(null);
  const shown = useRef(0);
  const wait = useRef(delay);
  useLayoutEffect(() => {
    const from = shown.current;
    shown.current = value;
    if (isStill() || from === value) return undefined;
    const el = ref.current;
    const stop = tween((k) => (el.textContent = Math.round(from + (value - from) * k)), {
      delay: from ? 0 : wait.current,
    });
    return () => {
      stop();
      shown.current = from;
      el.textContent = value;
    };
  }, [value]);
  return <span ref={ref}>{value}</span>;
}
