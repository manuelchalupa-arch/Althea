import BrandIcon from '@/components/brand/BrandIcon';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { BODY_PARTS } from '@/services/exerciseGym';
import {
  createCustomExercise,
  fileToExerciseImage,
  updateCustomExercise,
  type CustomExercise,
  type CustomInput,
} from '@/services/training/customExercises';
import {
  DuplicateExerciseError,
  findExerciseDuplicates,
  type DuplicateMatch,
} from '@/services/training/exerciseDuplicates';
import { measurementModeFor } from '@/services/training/measurementCatalog';
import type { MeasurementMode } from '@/types';
import { displayBodyPart, displayCategory, displayEquipment } from '@/utils/exerciseLabels';
import { displayMuscle } from '@/utils/muscleMap';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

// Formulario de ejercicio personalizado (§32): bloques compactos + previsualización.
// Catálogos (músculos, equipos, categorías, partes) vienen por props desde Biblioteca:
// misma taxonomía, sin paralelos.
export default function BibliotecaCustomForm({
  initial,
  muscles,
  equipment,
  categories,
  onSaved,
  onClose,
}: {
  initial?: CustomExercise | null;
  muscles: string[];
  equipment: string[];
  categories: string[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<'form' | 'preview'>('form');
  const [name, setName] = useState(initial?.name || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [bodyPart, setBodyPart] = useState(initial?.bodyPart || 'chest');
  const [muscle, setMuscle] = useState(initial?.muscle || '');
  const [secondaryMuscles, setSecondaryMuscles] = useState<string[]>(
    initial?.secondaryMuscles || []
  );
  const [primaryPct, setPrimaryPct] = useState<number>(initial?.muscleBreakdown?.[0]?.pct ?? 70);
  const [secondaryPcts, setSecondaryPcts] = useState<number[]>(
    initial?.muscleBreakdown?.slice(1).map(s => s.pct) || []
  );
  const [category, setCategory] = useState(initial?.category || 'strength');
  const [equip, setEquip] = useState(initial?.equipment || '');
  // P1: modalidad de medición; por defecto se clasifica (nombre + equipo).
  const [measurementMode, setMeasurementMode] = useState<MeasurementMode>(
    initial?.measurementModes?.[0] ??
      measurementModeFor({
        name: initial?.name,
        equipment: initial?.equipment,
        category: initial?.category,
      }) ??
      'WEIGHT_REPS'
  );
  const [machine, setMachine] = useState(initial?.machine || '');
  const [image, setImage] = useState<string | undefined>(initial?.imageDataUrl);
  const [gifUrl, setGifUrl] = useState(initial?.gifUrl || '');
  const [imgErr, setImgErr] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [dupe, setDupe] = useState<DuplicateMatch | null>(null);
  const [dupConfirm, setDupConfirm] = useState<DuplicateMatch[] | null>(null);
  const dialogRef = useDialogA11y<HTMLDivElement>(true, onClose);

  // Aviso en vivo de duplicado mientras el usuario completa el formulario.
  useEffect(() => {
    setDupConfirm(null);
    let alive = true;
    const t = setTimeout(() => {
      if (!name.trim() || !muscle || !equip) {
        setDupe(null);
        return;
      }
      void findExerciseDuplicates(
        { name, muscle, equipment: equip, machine, secondaryMuscles },
        initial?.id
      )
        .then(ms => {
          if (alive) {
            setDupe(ms[0] ?? null);
          }
        })
        .catch(() => {
          if (alive) {
            setDupe(null);
          }
        });
    }, 500);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [name, muscle, equip, machine, secondaryMuscles, initial]);

  const toggleSec = (m: string) => {
    if (secondaryMuscles.includes(m)) {
      const i = secondaryMuscles.indexOf(m);
      setSecondaryMuscles(secondaryMuscles.filter(x => x !== m));
      setSecondaryPcts(secondaryPcts.filter((_, j) => j !== i));
    } else {
      setSecondaryMuscles([...secondaryMuscles, m]);
      setSecondaryPcts([...secondaryPcts, 0]);
    }
  };
  const sum = primaryPct + secondaryPcts.reduce((a, b) => a + (Number(b) || 0), 0);

  const collect = (): CustomInput => ({
    name,
    description,
    bodyPart,
    muscle,
    secondaryMuscles,
    primaryPct: Number(primaryPct) || 0,
    secondaryPcts: secondaryMuscles.map((_, i) => Number(secondaryPcts[i]) || 0),
    category,
    equipment: equip,
    machine,
    imageDataUrl: image,
    gifUrl: gifUrl.trim() || undefined,
    measurementMode,
  });

  const onPreview = async () => {
    const { validateCustomInput } = await import('@/services/training/customExercises');
    const errs = validateCustomInput(collect());
    setErrors(errs);
    if (errs.length === 0) {
      setStep('preview');
    }
  };
  const onSave = async (confirmed = false) => {
    setSaving(true);
    try {
      if (initial) {
        await updateCustomExercise(initial.id, collect(), { confirmDuplicate: confirmed });
      } else {
        await createCustomExercise(collect(), { confirmDuplicate: confirmed });
      }
      onSaved();
    } catch (e: unknown) {
      if (e instanceof DuplicateExerciseError) {
        // Primera guardada con coincidencias → pedir doble confirmación.
        setDupConfirm(e.matches);
      } else {
        setErrors([e instanceof Error ? e.message : 'No se pudo guardar']);
        setStep('form');
      }
    } finally {
      setSaving(false);
    }
  };
  const onFile = async (f: File | undefined) => {
    if (!f) {
      return;
    }
    setImgErr('');
    try {
      setImage(await fileToExerciseImage(f));
    } catch {
      setImgErr('No se pudo leer la imagen');
    }
  };

  const previewBreakdown = [
    { name: displayMuscle(muscle || '—'), pct: primaryPct, role: 'Principal' as const },
    ...secondaryMuscles.map((m, i) => ({
      name: displayMuscle(m),
      pct: secondaryPcts[i] || 0,
      role: 'Secundario' as const,
    })),
  ];
  const summaryMuscles = displayMuscle(muscle || '—');
  const summaryLine = [
    displayBodyPart(bodyPart),
    muscle ? displayMuscle(muscle) : '',
    displayEquipment(equip),
  ]
    .filter(Boolean)
    .join(' · ');

  // Portal a body: `.shell-content` crea stacking context (z-10) y la nav móvil (z-50) tapaba los botones del pie.
  return createPortal(
    <div className="fixed inset-0 bg-black/60 z-[9999] flex items-end sm:items-center justify-center p-0 sm:p-4 althea-modal">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={initial ? 'Editar ejercicio' : 'Agregar ejercicio'}
        tabIndex={-1}
        className="bg-surface-container-low/95 backdrop-blur-md border border-outline-variant rounded-t-2xl sm:rounded-2xl w-full max-w-lg lg:max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden"
      >
        <header className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b border-outline-variant/60">
          <h3 className="font-headline-lg text-base font-semibold text-on-surface">
            {initial ? 'Editar ejercicio' : '+ Agregar ejercicio'}
          </h3>
          <button
            onClick={onClose}
            aria-label="Cerrar"
            className="w-8 h-8 shrink-0 rounded-full bg-surface border border-outline-variant flex items-center justify-center"
          >
            <BrandIcon name="close" size={16} />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3">
          {step === 'form' ? (
            <>
              <section className="space-y-1.5">
                <div className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                  Información básica
                </div>
                <label className="block font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                  Nombre *
                  <input
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="Ej: Press unilateral en polea"
                    maxLength={80}
                    className="w-full mt-1 bg-surface border border-outline-variant rounded p-2 font-body-md text-sm text-on-surface"
                  />
                </label>
                <label className="block font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                  Descripción *
                  <textarea
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    rows={2}
                    maxLength={300}
                    placeholder="Qué hace el ejercicio y cómo se ejecuta"
                    className="w-full mt-1 bg-surface border border-outline-variant rounded p-2 font-body-md text-sm text-on-surface"
                  />
                </label>
              </section>

              <section className="space-y-1.5">
                <div className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                  Clasificación (mismo catálogo de Biblioteca)
                </div>
                {muscles.length === 0 && (
                  <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant st-error-text">
                    Sin conexión: no se pudo cargar el catálogo. Reintentá con internet para
                    clasificar.
                  </p>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <label className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                    Parte *
                    <select
                      value={bodyPart}
                      onChange={e => setBodyPart(e.target.value)}
                      className="w-full mt-1 bg-surface border border-outline-variant rounded p-2 font-body-md text-sm text-on-surface"
                    >
                      {BODY_PARTS.map(p => (
                        <option key={p} value={p}>
                          {displayBodyPart(p)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                    Músculo principal *
                    <select
                      value={muscle}
                      onChange={e => setMuscle(e.target.value)}
                      className="w-full mt-1 bg-surface border border-outline-variant rounded p-2 font-body-md text-sm text-on-surface"
                    >
                      <option value="">Seleccionar…</option>
                      {muscles.map(m => (
                        <option key={m} value={m}>
                          {displayMuscle(m)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                    Tipo de movimiento *
                    <select
                      value={category}
                      onChange={e => setCategory(e.target.value)}
                      className="w-full mt-1 bg-surface border border-outline-variant rounded p-2 font-body-md text-sm text-on-surface"
                    >
                      <option value="">Seleccionar…</option>
                      {categories.map(c => (
                        <option key={c} value={c}>
                          {displayCategory(c)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                    Equipo *
                    <select
                      value={equip}
                      onChange={e => setEquip(e.target.value)}
                      className="w-full mt-1 bg-surface border border-outline-variant rounded p-2 font-body-md text-sm text-on-surface"
                    >
                      <option value="">Seleccionar…</option>
                      {equipment.map(c => (
                        <option key={c} value={c}>
                          {displayEquipment(c)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="block font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant mt-1">
                  Modalidad de medición
                  <select
                    value={measurementMode}
                    onChange={e => setMeasurementMode(e.target.value as MeasurementMode)}
                    className="w-full mt-1 bg-surface border border-outline-variant rounded p-2 font-body-md text-sm text-on-surface"
                  >
                    <option value="WEIGHT_REPS">Peso + repeticiones</option>
                    <option value="REPS">Solo repeticiones</option>
                    <option value="DURATION">Tiempo (segundos)</option>
                  </select>
                </label>
                <label className="block font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                  Máquina específica (opcional)
                  <input
                    value={machine}
                    onChange={e => setMachine(e.target.value)}
                    placeholder="Ej: Press de pecho Hammer"
                    maxLength={80}
                    className="w-full mt-1 bg-surface border border-outline-variant rounded p-2 font-body-md text-sm text-on-surface"
                  />
                </label>
              </section>

              <section className="space-y-1.5">
                <div className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                  Activación muscular (debe sumar 100%)
                </div>
                <div className="flex items-end gap-2">
                  <label className="flex-1 font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                    Principal: {summaryMuscles} — %
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={primaryPct}
                      onChange={e => setPrimaryPct(Number(e.target.value))}
                      className="w-full mt-1 bg-surface border border-outline-variant rounded p-2 font-body-md text-sm text-on-surface"
                    />
                  </label>
                  <p
                    className={`pb-2 font-label-md text-[10px] font-semibold uppercase tracking-widest ${Math.abs(sum - 100) > 0.001 ? 'st-error-text' : 'st-success-text'}`}
                  >
                    Suma: {Math.round(sum * 10) / 10}%
                  </p>
                </div>
                <div className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                  Músculos secundarios (tocá para agregar/quitar)
                </div>
                <div className="flex gap-1 flex-wrap max-h-28 overflow-auto">
                  {muscles
                    .filter(m => m !== muscle)
                    .map(m => (
                      <button
                        key={m}
                        onClick={() => toggleSec(m)}
                        aria-pressed={secondaryMuscles.includes(m)}
                        className={`px-2 py-1 rounded-full border font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant ${secondaryMuscles.includes(m) ? 'bg-surface-container-high border-primary text-on-surface' : 'bg-surface border-outline-variant text-on-surface-variant'}`}
                      >
                        {displayMuscle(m)}
                      </button>
                    ))}
                </div>
                {secondaryMuscles.map((m, i) => (
                  <label
                    key={m}
                    className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant flex items-center gap-2"
                  >
                    {displayMuscle(m)} — %
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={secondaryPcts[i] ?? 0}
                      onChange={e => {
                        const nx = [...secondaryPcts];
                        nx[i] = Number(e.target.value);
                        setSecondaryPcts(nx);
                      }}
                      className="flex-1 bg-surface border border-outline-variant rounded p-2 font-body-md text-sm text-on-surface"
                    />
                  </label>
                ))}
              </section>

              <section className="space-y-1.5">
                <div className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                  Multimedia (opcional)
                </div>
                {image ? (
                  <div className="flex items-center gap-2">
                    <img
                      src={image}
                      alt="previsualización"
                      className="w-16 h-16 rounded object-contain bg-surface/60 border border-outline-variant"
                    />
                    <div className="flex gap-2">
                      <label className="px-3 py-2 rounded bg-surface border border-outline-variant font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant cursor-pointer">
                        Reemplazar
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={e => onFile(e.target.files?.[0])}
                        />
                      </label>
                      <button
                        onClick={() => setImage(undefined)}
                        className="px-3 py-2 rounded bg-surface border border-outline-variant font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant"
                      >
                        Eliminar
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="block w-full py-2 rounded bg-surface border border-dashed border-outline-variant font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant text-center cursor-pointer">
                    Agregar imagen
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={e => onFile(e.target.files?.[0])}
                    />
                  </label>
                )}
                {imgErr && (
                  <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant st-error-text">
                    {imgErr}
                  </p>
                )}
                <label className="block font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                  URL del GIF (opcional, si no hay imagen se usa como vista)
                  <input
                    value={gifUrl}
                    onChange={e => setGifUrl(e.target.value)}
                    placeholder="https://…"
                    maxLength={500}
                    className="w-full mt-1 bg-surface border border-outline-variant rounded p-2 font-body-md text-sm text-on-surface"
                  />
                </label>
              </section>
            </>
          ) : (
            <>
              <div className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant font-medium">
                PREVISUALIZACIÓN
              </div>
              <div className="rounded bg-surface-container-low/90 backdrop-blur-sm border border-outline-variant overflow-hidden">
                <div className="relative w-full aspect-[4/3] bg-surface/60 border-b border-outline-variant flex items-center justify-center">
                  {image || gifUrl ? (
                    <img
                      src={image || gifUrl}
                      alt={name}
                      className="relative w-full h-full object-contain"
                    />
                  ) : (
                    <span className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                      Sin imagen
                    </span>
                  )}
                </div>
                <div className="p-3">
                  <div className="font-body-md text-sm text-on-surface font-medium">
                    {name || 'Sin nombre'}
                  </div>
                  <div className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                    {summaryLine || 'Sin clasificar'}
                  </div>
                  <div className="mt-2 space-y-1">
                    {previewBreakdown.map(m => (
                      <div key={m.name} className="flex items-center gap-2">
                        <span className="flex-1 font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                          {m.name} <span className="text-on-surface-variant">· {m.role}</span>
                        </span>
                        <span className="font-body-md text-sm text-on-surface font-medium">
                          {m.pct}%
                        </span>
                        <div className="w-20 h-2 bg-surface/60 border border-outline-variant rounded-full overflow-hidden">
                          <div
                            className={`h-full ${m.role === 'Principal' ? 'bg-primary' : 'bg-secondary'}`}
                            style={{ width: `${Math.max(0, Math.min(100, m.pct))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Parte superior del botón de guardado: errores + resumen compacto. */}
        <footer className="shrink-0 border-t border-outline-variant/60 bg-surface-container-low/95 px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2">
          {dupConfirm && (
            <div
              role="alert"
              className="rounded border border-error/40 bg-error/10 px-2 py-1.5 space-y-1.5"
            >
              <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest st-error-text">
                ⚠ Coincide con{' '}
                {dupConfirm.length > 1
                  ? `${dupConfirm.length} ejercicios ya cargados`
                  : 'un ejercicio ya cargado'}
                : {dupConfirm.map(m => `“${m.name}”`).join(', ')}. ¿Guardar igual?
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setDupConfirm(null)}
                  className="flex-1 py-2 min-h-[40px] rounded bg-surface border border-outline-variant font-label-caps text-[10px] uppercase tracking-widest text-on-surface-variant"
                >
                  Volver
                </button>
                <button
                  onClick={() => void onSave(true)}
                  disabled={saving}
                  className="flex-1 py-2 min-h-[40px] rounded bg-error/20 border border-error/40 font-label-caps text-[10px] uppercase tracking-widest font-bold text-error disabled:opacity-60"
                >
                  {saving ? 'Guardando…' : 'Sí, guardar igual'}
                </button>
              </div>
            </div>
          )}
          {dupe && (
            <div
              role="status"
              className={`rounded border px-2 py-1 ${dupe.level === 'block' ? 'border-error/40 bg-error/10' : 'border-outline-variant bg-surface'}`}
            >
              <p
                className={`font-label-md text-[10px] font-semibold uppercase tracking-widest ${dupe.level === 'block' ? 'st-error-text' : 'text-on-surface-variant'}`}
              >
                {dupe.level === 'block' ? '⚠ ' : '💡 '}
                {dupe.reason}
              </p>
            </div>
          )}
          {errors.length > 0 && (
            <div className="max-h-24 overflow-y-auto rounded border border-error/40 bg-error/10 px-2 py-1">
              {errors.map(e => (
                <p
                  key={e}
                  className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant st-error-text"
                >
                  {e}
                </p>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between gap-2 min-w-0 font-label-md text-[10px] uppercase tracking-widest">
            <span className="truncate font-semibold text-on-surface">
              {name.trim() || 'Sin nombre'}
            </span>
            <span className="truncate text-on-surface-variant">
              {summaryLine || 'Sin clasificar'}
            </span>
          </div>
          {step === 'form' ? (
            <div className="flex gap-2">
              <button
                onClick={onClose}
                className="flex-1 py-2.5 min-h-[44px] rounded bg-surface border border-outline-variant font-body-md text-sm text-on-surface"
              >
                Cancelar
              </button>
              <button
                onClick={onPreview}
                className="flex-1 py-2.5 min-h-[44px] rounded bg-primary text-on-surface font-medium"
              >
                Previsualizar
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <button
                onClick={() => setStep('form')}
                className="flex-1 py-2.5 min-h-[44px] rounded bg-surface border border-outline-variant font-body-md text-sm text-on-surface"
              >
                Volver
              </button>
              <button
                onClick={() => void onSave()}
                disabled={saving}
                className="flex-1 py-2.5 min-h-[44px] rounded bg-primary text-on-surface font-medium disabled:opacity-50"
              >
                {saving ? 'Guardando…' : initial ? 'Guardar cambios' : 'Guardar ejercicio'}
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>,
    document.body
  );
}
