import { REST_LOCK_CHANGE_EVENT, isRestLocked } from '@/services/training/restLock';
import { useEffect, useState } from 'react';

export function useRestLocked(): boolean {
  const [locked, setLocked] = useState(isRestLocked);
  useEffect(() => {
    const onChange = () => setLocked(isRestLocked());
    onChange();
    window.addEventListener(REST_LOCK_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(REST_LOCK_CHANGE_EVENT, onChange);
  }, []);
  return locked;
}
