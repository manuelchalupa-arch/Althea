import { useRestLocked } from '@/hooks/useRestLocked';
import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/**
 * Mientras el descanso corre, no se puede ir a otra pestaña/sección.
 * La ruta actual al arrancar el bloqueo (la pestaña Entrenar) se mantiene.
 * No bloquea el fin del rest (skipRest), sólo navegación.
 */
export default function RestRouteGuard() {
  const location = useLocation();
  const navigate = useNavigate();
  const restLocked = useRestLocked();
  const lastAllowedRef = useRef(location.pathname);

  useEffect(() => {
    if (!restLocked) {
      lastAllowedRef.current = location.pathname;
      return;
    }
    if (location.pathname !== lastAllowedRef.current) {
      navigate(lastAllowedRef.current, { replace: true });
    }
  }, [restLocked, location.pathname, navigate]);

  return null;
}
