import { AltheaBadge } from '@/components/althea/AltheaBadge';
import { AltheaButton } from '@/components/althea/AltheaButton';
import { AltheaCard } from '@/components/althea/AltheaCard';
import { AltheaEmpty } from '@/components/althea/AltheaEmpty';
import { getInvite, joinWithInvite } from '@/services/crossfit/groups/groupsService';
import { inviteIsUsable } from '@/services/crossfit/groups/invite';
import type { CfGroupInvite } from '@/services/crossfit/groups/types';
import { currentUser } from '@/services/firebase/auth';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

function fmtDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('es-AR', { day: '2-digit', month: 'long', year: 'numeric' });
}

export default function CrossfitInvitacion() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const user = currentUser();
  const [invite, setInvite] = useState<CfGroupInvite | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      setLoading(true);
      try {
        const nextInvite = await getInvite(token);
        if (!alive) {
          return;
        }
        setInvite(nextInvite);
        setError('');
      } catch (e) {
        if (alive) {
          setError(e instanceof Error ? e.message : 'No se pudo abrir la invitación.');
        }
      } finally {
        if (alive) {
          setLoading(false);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [token, user]);

  const submit = async () => {
    if (!invite || !user) {
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const suggested = user.displayName?.trim() || user.email?.split('@')[0] || '';
      await joinWithInvite(token, suggested);
      setNotice('Ya sos parte del grupo.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo ingresar.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-on-surface-variant py-8 text-center">Cargando invitación…</p>;
  }

  const goBack = () => navigate('/crossfit');

  if (!user) {
    return (
      <AltheaCard>
        <AltheaEmpty
          icon="groups"
          title="Iniciá sesión para continuar"
          description="Para entrar a un grupo necesitás una cuenta de Althea."
          action={
            <AltheaButton className="min-h-[44px]" onClick={() => navigate('/login')}>
              Iniciar sesión
            </AltheaButton>
          }
        />
      </AltheaCard>
    );
  }

  if (!invite) {
    return (
      <AltheaCard>
        <AltheaEmpty
          icon="link"
          title="Enlace no válido"
          description="Puede estar mal copiado o pertenecer a una invitación que ya no existe."
          action={
            <AltheaButton className="min-h-[44px]" onClick={goBack}>
              Ir a CrossFit
            </AltheaButton>
          }
        />
      </AltheaCard>
    );
  }

  const usable = inviteIsUsable(invite);

  return (
    <div className="max-w-xl mx-auto space-y-4">
      <AltheaCard>
        <div className="space-y-2">
          <p className="font-label-caps text-[10px] uppercase tracking-[0.16em] text-on-surface-variant">
            Invitación privada
          </p>
          <h1 className="font-headline text-2xl font-semibold text-on-surface">
            {invite.groupName || 'Grupo de CrossFit'}
          </h1>
          <p className="text-sm text-on-surface-variant">
            Entrás directamente. El entrenador puede quitarte en cualquier momento.
          </p>
          {usable ? (
            <AltheaBadge variant="success">
              Invitación válida hasta el {fmtDate(invite.expiresAt)}
            </AltheaBadge>
          ) : (
            <AltheaBadge variant="warning">Esta invitación no está vigente</AltheaBadge>
          )}
          {invite.revoked && <p className="text-sm text-error">La invitación fue revocada.</p>}
        </div>
      </AltheaCard>

      {error && (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-secondary">
          {notice}
        </p>
      )}

      <div className="grid gap-2">
        <AltheaButton
          className="min-h-[44px]"
          loading={busy}
          disabled={!usable}
          onClick={() => void submit()}
        >
          Entrar al grupo
        </AltheaButton>
        <AltheaButton
          variant="secondary"
          className="min-h-[44px]"
          onClick={() => navigate('/crossfit?seccion=grupos')}
        >
          Ir a mis grupos
        </AltheaButton>
      </div>
    </div>
  );
}
