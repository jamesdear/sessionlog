import { useState } from 'react';

/**
 * A value, or while `keep` is false, the last one it had while `keep` was true: the previous
 * rows stay on screen while new ones load. React's pattern for a value from an earlier render
 * (state adjusted during render), so it needs `value` to keep its identity between renders.
 */
export function useKept<T>(value: T, keep: boolean): T {
  const [kept, setKept] = useState(value);
  if (keep && kept !== value) setKept(value);
  return keep ? value : kept;
}
