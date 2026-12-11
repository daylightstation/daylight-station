import { useEffect, useRef } from 'react';

/**
 * Runs `onLock` once for every explicit parent Lock (each rise of `lockSeq`
 * from ParentUnlockContext), never for the value it mounted with.
 */
export function useOnParentLock(lockSeq, onLock) {
  const seen = useRef(lockSeq);
  const handler = useRef(onLock);
  handler.current = onLock;
  useEffect(() => {
    if (lockSeq === seen.current) return;
    seen.current = lockSeq;
    handler.current?.();
  }, [lockSeq]);
}

export default useOnParentLock;
