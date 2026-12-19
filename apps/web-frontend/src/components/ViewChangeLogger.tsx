import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { logViewChange } from '../observability';

/** Sends a verbose-status log each time the RUM view (the route) changes. */
export function ViewChangeLogger() {
  const { pathname } = useLocation();
  const previous = useRef<string | null>(null);
  useEffect(() => {
    if (previous.current === pathname) return;
    logViewChange({ path: pathname, previousPath: previous.current });
    previous.current = pathname;
  }, [pathname]);
  return null;
}
