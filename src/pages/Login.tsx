import { useEffect, useState } from 'react'
import { signIn, signUp, resetPassword, setOfflineMode, signInWithGoogle, completeGoogleRedirect } from '@/services/firebase/auth'
import { AltheaAvatar } from '@/components/brand/AltheaAvatar'

type Mode = 'in' | 'up' | 'reset'

export default function Login({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<Mode>('in')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [busy, setBusy] = useState(false)

  const [googleBusy, setGoogleBusy] = useState(false)

  useEffect(() => {
    let active = true
    completeGoogleRedirect()
      .then((user) => {
        if (active && user) { onDone() }
      })
      .catch((e: any) => {
        if (active) { setError(e?.message || 'No se pudo iniciar sesión con Google.') }
      })
    return () => { active = false }
  }, [onDone])

  const loginWithGoogle = async () => {
    setError('')
    setOk('')
    setGoogleBusy(true)
    try {
      const user = await signInWithGoogle()
      if (user) { onDone() }
    } catch (e: any) {
      setError(e?.message || 'No se pudo iniciar sesión con Google.')
    } finally {
      setGoogleBusy(false)
    }
  }

  const submit = async () => {
    setError('')
    setOk('')
    const cleanEmail = email.trim()
    const cleanName = name.trim()
    if (!cleanEmail.includes('@')) {
      setError('Ingresá un correo válido.')
      return
    }
    if (mode === 'up' && cleanName.length < 2) {
      setError('Ingresá tu nombre.')
      return
    }
    if (mode !== 'reset' && password.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.')
      return
    }
    if (mode === 'up' && password !== confirm) {
      setError('Las contraseñas no coinciden.')
      return
    }
    setBusy(true)
    try {
      if (mode === 'in') {
        await signIn(cleanEmail, password)
      } else if (mode === 'up') {
        const user = await signUp(cleanEmail, password, cleanName)
        try {
          const { db } = await import('@/services/storage/db')
          const existing = await db.userProfile.get('me').catch(() => null) as any
          if (!existing) {
            await db.userProfile.put({
              id: 'me',
              displayName: cleanName,
              email: cleanEmail,
              goal: 'mantenimiento',
              level: 'principiante',
              availableDays: [],
              trainingTime: '',
              equipment: [],
              units: { weight: 'kg', liquid: 'ml' },
              lang: 'es',
              coachIntensity: 'profesional',
              onboardingDone: false,
              hydrationGoalMl: 2000,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            } as any)
          } else if (!existing.displayName || !existing.email) {
            await db.userProfile.put({
              ...existing,
              displayName: existing.displayName || cleanName,
              email: existing.email || cleanEmail,
              updatedAt: new Date().toISOString(),
            })
          }
          void user
        } catch { /* noop: perfil mínimo no bloquea */ }
      } else {
        await resetPassword(cleanEmail)
        setOk('Te enviamos un correo para restablecer la contraseña. Revisá también spam.')
        return
      }
      onDone()
    } catch (e: any) {
      setError(e?.message || 'Ocurrió un error.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen bg-transparent p-4 sm:px-5 lg:px-8 mx-auto flex flex-col justify-center gap-4">
      <div className="flex flex-col items-center gap-3 text-center">
        <AltheaAvatar
          context="hero"
          size={200}
          alt="Busto clásico de Althea: figura de mármol con corona de laurel de bronce"
        />
        <div>
          <div className="font-headline-lg text-3xl lg:text-4xl font-semibold tracking-tight text-on-surface">Althea</div>
          <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant mt-1">
            {mode === 'in' && 'Iniciá sesión para sincronizar tu entrenamiento'}
            {mode === 'up' && 'Creá tu cuenta con datos mínimos'}
            {mode === 'reset' && 'Recuperá tu contraseña'}
          </p>
        </div>
      </div>

      <div className="bg-surface-container-low/90 backdrop-blur-sm border border-outline-variant rounded-lg p-4 space-y-3">
        {mode !== 'reset' && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => { setMode('in'); setError(''); setOk(''); }}
              className={`min-h-[44px] rounded-lg border font-label-md text-[10px] font-semibold uppercase tracking-widest ${mode === 'in' ? 'bg-primary text-on-primary border-primary' : 'bg-surface/60 border-outline-variant text-on-surface-variant'}`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => { setMode('up'); setError(''); setOk(''); }}
              className={`min-h-[44px] rounded-lg border font-label-md text-[10px] font-semibold uppercase tracking-widest ${mode === 'up' ? 'bg-primary text-on-primary border-primary' : 'bg-surface/60 border-outline-variant text-on-surface-variant'}`}
            >
              Crear cuenta
            </button>
          </div>
        )}

        {mode === 'up' && (
          <label className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
            Nombre
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tu nombre"
              autoComplete="name"
              className="w-full mt-1 bg-surface/60 backdrop-blur-sm border border-outline-variant rounded p-3 font-body-md text-sm text-on-surface"
            />
          </label>
        )}

        <label className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
          Correo electrónico
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="vos@correo.com"
            autoComplete="email"
            className="w-full mt-1 bg-surface/60 backdrop-blur-sm border border-outline-variant rounded p-3 font-body-md text-sm text-on-surface"
          />
        </label>

        {mode !== 'reset' && (
          <label className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
            Contraseña
            <div className="relative mt-1">
              <input
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
                className="w-full bg-surface/60 backdrop-blur-sm border border-outline-variant rounded p-3 pr-14 font-body-md text-sm text-on-surface"
              />
              <button
                type="button"
                onClick={() => setShowPass(v => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[44px] px-2 font-label-md text-[10px] font-semibold uppercase tracking-widest text-primary"
                aria-label={showPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {showPass ? 'Ocultar' : 'Ver'}
              </button>
            </div>
          </label>
        )}

        {mode === 'up' && (
          <label className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
            Confirmar contraseña
            <div className="relative mt-1">
              <input
                type={showConfirm ? 'text' : 'password'}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Repetí la contraseña"
                autoComplete="new-password"
                className="w-full bg-surface/60 backdrop-blur-sm border border-outline-variant rounded p-3 pr-14 font-body-md text-sm text-on-surface"
              />
              <button
                type="button"
                onClick={() => setShowConfirm(v => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[44px] px-2 font-label-md text-[10px] font-semibold uppercase tracking-widest text-primary"
                aria-label={showConfirm ? 'Ocultar confirmación' : 'Mostrar confirmación'}
              >
                {showConfirm ? 'Ocultar' : 'Ver'}
              </button>
            </div>
          </label>
        )}

        {error && <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant st-error-text">{error}</p>}
        {ok && <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant st-success-text">{ok}</p>}

        <button onClick={submit} disabled={busy} className="btn-primary w-full disabled:opacity-50">
          {busy
            ? 'Procesando…'
            : mode === 'in'
              ? 'Entrar'
              : mode === 'up'
                ? 'Crear cuenta'
                : 'Enviar correo'}
        </button>

        {mode === 'up' && (
          <p className="font-body-sm text-[11px] text-on-surface-variant text-center">
            Después de crear la cuenta vas a completar tu perfil en el onboarding.
          </p>
        )}

        {mode !== 'reset' && (
          <>
            <div className="flex items-center gap-3 py-1">
              <div className="flex-1 h-px bg-outline-variant/50" />
              <span className="text-[10px] font-label-caps text-on-surface-variant uppercase">o</span>
              <div className="flex-1 h-px bg-outline-variant/50" />
            </div>
            <button
              onClick={loginWithGoogle}
              disabled={googleBusy || busy}
              className="w-full min-h-[44px] rounded-lg border border-outline-variant bg-surface/60 backdrop-blur-sm text-on-surface font-label-md text-[12px] font-semibold uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-surface-container transition-colors disabled:opacity-50"
            >
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                <path fill="#4285F4" d="M16.51 8H8.98v3h4.3c-.18 1-.74 1.48-1.6 2.04v2.01h2.6a7.8 7.8 0 0 0 2.38-5.88c0-.57-.05-.66-.15-1.18z" />
                <path fill="#34A853" d="M8.98 17c2.16 0 3.97-.72 5.3-1.94l-2.6-2.04a4.8 4.8 0 0 1-7.18-2.54H1.83v2.07A8 8 0 0 0 8.98 17z" />
                <path fill="#FBBC05" d="M4.5 10.48a4.8 4.8 0 0 1 0-3.07V5.34H1.83a8 8 0 0 0 0 7.21l2.67-2.07z" />
                <path fill="#EA4335" d="M8.98 4.18c1.17 0 2.23.4 3.06 1.2l2.3-2.3A8 8 0 0 0 1.83 5.34l2.67 2.07a4.8 4.8 0 0 1 4.48-3.23z" />
              </svg>
              {googleBusy ? 'Conectando…' : 'Continuar con Google'}
            </button>
          </>
        )}

        <div className="flex justify-between font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
          {mode === 'in' ? (
            <button onClick={() => { setMode('reset'); setError(''); setOk(''); }} className="min-w-[44px] min-h-[44px] px-3 py-1.5 text-primary">Olvidé mi contraseña</button>
          ) : (
            <button onClick={() => { setMode('in'); setError(''); setOk(''); }} className="min-w-[44px] min-h-[44px] px-3 py-1.5 text-primary">Volver</button>
          )}
          {mode === 'in' && <span className="px-3 py-1.5 text-on-surface-variant/70">?Borraste tu cuenta? Inici? sesi?n o cre? una nueva.</span>}
        </div>
      </div>

      <button
        onClick={() => {
          setOfflineMode(true)
          onDone()
        }}
        className="btn-secondary w-full"
      >
        Continuar sin cuenta (solo en este dispositivo)
      </button>
    </div>
  )
}
