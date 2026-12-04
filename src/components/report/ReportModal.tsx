import { AltheaDatePicker } from '@/components/althea/AltheaDatePicker';
import AltheaOverlay from '@/components/overlay/AltheaOverlay';
import { downloadReportPdfWithBust } from '@/services/report/reportPdf';
import {
  categoriesForSection,
  generateReport,
  isCompleteReport,
  REPORT_SECTIONS,
  type ReportCategory,
  type ReportData,
  type ReportSelection,
} from '@/services/report/reportService';
import { useState } from 'react';

type SectionId = 'mediciones' | 'entrenamiento' | 'nutricion' | 'recuperacion';

/** Períodos de la UI → períodos del servicio (sin duplicar el motor de fechas). */
const PERIODS: Array<{
  id: SectionId extends never ? never : ReportSelection['period'];
  label: string;
}> = [
  { id: '7', label: 'Semanal' },
  { id: '30', label: 'Mensual' },
  { id: 'custom', label: 'Personalizado' },
];

export function ReportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [period, setPeriod] = useState<ReportSelection['period']>('30');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [sections, setSections] = useState<SectionId[]>(['entrenamiento']);
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // Las 4 secciones → informe completo.
  const completo = isCompleteReport(sections.flatMap(categoriesForSection) as ReportCategory[]);

  // Gasto del ejercicio: número real o null → nunca se inventa un valor.
  const gastoKcal = report?.entrenamiento?.gastoCalorico?.totalKcal ?? null;

  const clearReport = () => {
    setReport(null);
    setDownloaded(null);
    setDownloadError(null);
  };

  const toggle = (id: SectionId) => {
    setSections(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
    clearReport();
  };

  const handleGenerate = async () => {
    setError(null);
    clearReport();
    setLoading(true);
    try {
      if (!sections.length) {
        throw new Error('Seleccioná al menos una sección');
      }
      if (period === 'custom' && (!customStart || !customEnd)) {
        throw new Error('Indicá inicio y fin del período');
      }
      const categories = sections.flatMap(categoriesForSection) as ReportCategory[];
      const r = await generateReport({ period, customStart, customEnd, categories });
      setReport(r);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = async () => {
    if (!report) {
      return;
    }
    setDownloading(true);
    setDownloadError(null);
    try {
      setDownloaded(await downloadReportPdfWithBust(report));
    } catch (e: unknown) {
      setDownloadError(e instanceof Error ? e.message : String(e));
    } finally {
      setDownloading(false);
    }
  };

  if (!open) {
    return null;
  }

  return (
    <AltheaOverlay
      open={open}
      onClose={onClose}
      title="Generar informe"
      description="Usa datos reales de Althea. Seleccioná período y categorías."
    >
      <div className="althea-overlay__inner">
        <div className="bg-surface-container-low border border-outline-variant rounded-xl w-full max-w-2xl max-h-[90vh] overflow-auto">
          <div className="sticky top-0 bg-surface-container-low border-b border-outline-variant/40 p-4 flex items-center justify-between">
            <div>
              <div className="font-label-caps text-[10px] uppercase text-secondary">Informe</div>
              <h2 className="font-headline-lg text-lg font-semibold text-on-surface">
                Generar informe
              </h2>
              <p className="font-body-sm text-xs text-on-surface-variant">
                Usa datos reales de Althea. Seleccioná período y categorías.
              </p>
            </div>
            <button
              onClick={onClose}
              aria-label="Cerrar informe"
              className="min-w-12 min-h-12 rounded-lg border border-outline-variant text-on-surface-variant hover:text-on-surface"
            >
              ✕
            </button>
          </div>

          <div className="p-4 space-y-4">
            {/* Período */}
            <div>
              <div className="font-label-caps text-[10px] uppercase text-outline mb-2">Período</div>
              <div className="flex flex-wrap gap-1.5">
                {PERIODS.map(p => (
                  <button
                    key={p.id}
                    onClick={() => {
                      setPeriod(p.id);
                      clearReport();
                    }}
                    data-testid={`report-period-${p.id}`}
                    aria-pressed={period === p.id}
                    className={`min-h-[48px] px-4 font-label-caps text-[10px] font-semibold uppercase border ${period === p.id ? 'bg-surface-container-high border-primary text-on-surface' : 'bg-surface-container border-outline-variant/60 text-on-surface-variant'}`}
                  >
                    {p.label}
                  </button>
                ))}
                {period === 'custom' && (
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    <AltheaDatePicker
                      label="Desde"
                      value={customStart}
                      onChange={setCustomStart}
                      className="w-full"
                    />
                    <AltheaDatePicker
                      label="Hasta"
                      value={customEnd}
                      onChange={setCustomEnd}
                      className="w-full"
                    />
                  </div>
                )}
              </div>

              {/* Secciones */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="font-label-caps text-[10px] uppercase text-outline">
                    Secciones
                  </span>
                  {completo && (
                    <span
                      className="font-label-caps text-[10px] font-semibold uppercase text-secondary"
                      data-testid="report-complete-badge"
                    >
                      Informe completo
                    </span>
                  )}
                </div>
                <div
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                  data-testid="report-sections"
                >
                  {REPORT_SECTIONS.map(s => (
                    <label
                      key={s.id}
                      data-testid={`report-section-${s.id}`}
                      className={`flex items-start gap-3 p-3 min-h-[52px] rounded-lg border cursor-pointer ${sections.includes(s.id) ? 'bg-primary/10 border-primary/30' : 'bg-surface-container border-outline-variant/40'}`}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Incluir la sección ${s.label}`}
                        checked={sections.includes(s.id)}
                        onChange={() => toggle(s.id as SectionId)}
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <div className="font-label-caps text-[11px] font-semibold uppercase tracking-wider text-on-surface">
                          {s.label}
                        </div>
                        <div className="font-body-sm text-[11px] text-on-surface-variant">
                          {s.desc}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* Acciones */}
              <div className="mt-4">
                <button
                  onClick={handleGenerate}
                  disabled={loading}
                  data-testid="report-generate"
                  className="w-full min-h-[48px] rounded-lg bg-primary text-on-primary font-label-caps text-[11px] font-bold uppercase tracking-wider disabled:opacity-40"
                >
                  {loading ? 'Generando…' : 'Generar informe'}
                </button>
                {error && (
                  <div className="rounded border border-error/30 bg-error/10 p-2 font-body-sm text-xs text-error">
                    {error}
                  </div>
                )}
                {report && (
                  <div className="rounded-xl border border-outline-variant/40 bg-surface-container p-4 space-y-4">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-label-caps text-[10px] uppercase text-secondary">
                        {report.completo ? 'Informe completo' : report.periodLabel}
                      </span>
                      <span className="font-body-sm text-xs text-outline">
                        {report.range.start} → {report.range.end}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={handleDownload}
                        disabled={downloading || report.isEmpty}
                        data-testid="report-download"
                        className="min-h-[48px] px-4 flex items-center gap-2 rounded-lg bg-primary text-on-primary font-label-caps text-[11px] font-bold uppercase tracking-wider disabled:opacity-40"
                      >
                        {downloading ? 'Preparando…' : 'Descargar PDF'}
                      </button>
                      <span className="font-body-sm text-xs text-outline">
                        Se arma en el dispositivo, sin conexión.
                      </span>
                    </div>
                    {report.isEmpty && (
                      <p className="font-body-sm text-sm text-on-surface-variant">
                        Período vacío — no hay datos reales en este rango.
                      </p>
                    )}
                    {downloaded && (
                      <div
                        className="rounded border border-primary/30 bg-primary/10 p-2 font-body-sm text-xs text-on-surface"
                        data-testid="report-download-ok"
                      >
                        Listo: <strong>{downloaded}</strong>
                      </div>
                    )}
                    {downloadError && (
                      <div
                        className="rounded border border-error/30 bg-error/10 p-2 font-body-sm text-xs text-error"
                        data-testid="report-download-error"
                      >
                        No se pudo generar el PDF: {downloadError}
                      </div>
                    )}
                    {!report.isEmpty && (
                      <>
                        {report.entrenamiento && (
                          <section className="space-y-1">
                            <div className="font-label-caps text-[10px] uppercase text-outline">
                              Entrenamiento
                            </div>
                            <div className="grid grid-cols-2 gap-2 font-body-sm text-xs text-on-surface">
                              <span>
                                días entrenados:{' '}
                                <strong>{report.entrenamiento.diasEntrenados}</strong>
                              </span>
                              <span>
                                sesiones: <strong>{report.entrenamiento.sesiones}</strong>
                              </span>
                              <span>
                                volumen:{' '}
                                <strong>
                                  {report.entrenamiento.volumen.toLocaleString('es-ES')} kg
                                </strong>
                              </span>
                              <span>
                                series: <strong>{report.entrenamiento.series}</strong>
                              </span>
                              <span>
                                repeticiones: <strong>{report.entrenamiento.repeticiones}</strong>
                              </span>
                              <span>
                                frecuencia: <strong>{report.entrenamiento.frecuencia}</strong>
                              </span>
                              <span>
                                adherencia:{' '}
                                <strong>{report.entrenamiento.adherencia ?? '—'}%</strong>
                              </span>
                              <span>
                                rendimiento:{' '}
                                <strong>
                                  {report.entrenamiento.rendimiento?.volumenPorSesion.toLocaleString(
                                    'es-ES'
                                  )}{' '}
                                  kg/sesión
                                </strong>
                              </span>
                              <span data-testid="report-completas">
                                completas / incompletas:{' '}
                                <strong>
                                  {report.entrenamiento.completadas} /{' '}
                                  {report.entrenamiento.incompletas}
                                </strong>
                              </span>
                              <span>
                                duración:{' '}
                                <strong>
                                  {report.entrenamiento.duracionMin
                                    ? `${report.entrenamiento.duracionMin} min`
                                    : 'Sin datos'}
                                </strong>
                              </span>
                              <span data-testid="report-gasto">
                                gasto del ejercicio:
                                <strong>
                                  {gastoKcal !== null
                                    ? `${Math.round(gastoKcal)} kcal`
                                    : 'Sin datos suficientes para estimar'}
                                </strong>
                              </span>
                              <span>
                                distribución:
                                <strong>
                                  {(report.entrenamiento.distribucion ?? [])
                                    .filter(d => d.sesiones > 0)
                                    .map(d => `${d.dia} ${d.sesiones}`)
                                    .join(' · ') || 'Sin sesiones'}
                                </strong>
                              </span>
                            </div>
                            {report.entrenamiento.diasActividad?.mayor && (
                              <div className="text-on-surface-variant">
                                mayor actividad: {report.entrenamiento.diasActividad.mayor.fecha} (
                                {Math.round(report.entrenamiento.diasActividad.mayor.volumen)} kg)
                                {report.entrenamiento.diasActividad.menor
                                  ? ` · menor: ${report.entrenamiento.diasActividad.menor.fecha} (${Math.round(report.entrenamiento.diasActividad.menor.volumen)} kg)`
                                  : ''}
                              </div>
                            )}
                            {report.entrenamiento.observaciones.length > 0 && (
                              <div className="text-on-surface-variant">
                                observaciones: {report.entrenamiento.observaciones.join(' · ')}
                              </div>
                            )}
                            {report.entrenamiento.serieDiaria &&
                              report.entrenamiento.serieDiaria.length > 0 && (
                                <div className="text-on-surface-variant">
                                  volumen diario:{' '}
                                  {report.entrenamiento.serieDiaria
                                    .slice(-7)
                                    .map(
                                      d =>
                                        `${d.fecha.slice(5).replace('-', '/')} ${Math.round(d.volumen)} kg`
                                    )
                                    .join(' · ')}
                                  {report.entrenamiento.serieDiaria.length > 7
                                    ? ` · +${report.entrenamiento.serieDiaria.length - 7} días en el PDF`
                                    : ''}
                                </div>
                              )}
                          </section>
                        )}
                        {report.fuerza && (
                          <section className="space-y-1">
                            <div className="font-label-caps text-[10px] uppercase text-outline">
                              Fuerza
                            </div>
                            <div className="font-body-sm text-xs text-on-surface space-y-1">
                              <div>
                                peso máx: <strong>{report.fuerza.pesoMax} kg</strong> · reps:{' '}
                                <strong>{report.fuerza.repeticiones}</strong> · volumen:{' '}
                                <strong>{report.fuerza.volumen.toLocaleString('es-ES')} kg</strong>{' '}
                                · 1RM est.: <strong>{report.fuerza.rmEstimado} kg</strong>
                              </div>
                              {report.fuerza.progresoPorEjercicio.slice(0, 5).map(p => (
                                <div key={p.exerciseId} className="text-on-surface-variant">
                                  {p.exerciseId}: {p.pesoMax} kg × {p.reps} reps → 1RM {p.rm} kg
                                </div>
                              ))}
                              {report.fuerza.prs.slice(0, 3).map(p => (
                                <div
                                  key={`pr-${p.exerciseId}`}
                                  className="text-on-surface-variant"
                                  data-testid="report-pr"
                                >
                                  record {p.exerciseId}: {p.peso} kg × {p.reps} → 1RM {p.rm} kg (
                                  {p.fecha}
                                  {p.enPeriodo ? ' · en período' : ''})
                                </div>
                              ))}
                            </div>
                          </section>
                        )}
                        {report.musculos && (
                          <section className="space-y-1">
                            <div className="font-label-caps text-[10px] uppercase text-outline">
                              Músculos
                            </div>
                            <div className="font-body-sm text-xs text-on-surface">
                              <div>
                                {report.musculos.cargaPorGrupo
                                  .slice(0, 5)
                                  .map(c => `${c.muscle} ${c.volumen}kg ${c.pct}%`)
                                  .join(' · ') || '—'}
                              </div>
                              <div>
                                más trabajados: {report.musculos.gruposMas.join(', ') || '—'}
                              </div>
                              <div>
                                menos trabajados: {report.musculos.gruposMenos.join(', ') || '—'}
                              </div>
                            </div>
                          </section>
                        )}
                        {report.mediciones && (
                          <section className="space-y-1">
                            <div className="font-label-caps text-[10px] uppercase text-outline">
                              Mediciones
                            </div>
                            <div className="font-body-sm text-xs text-on-surface space-y-0.5">
                              <div>
                                peso:{' '}
                                <strong>
                                  {report.mediciones.peso?.inicial} →{' '}
                                  {report.mediciones.peso?.final} kg
                                </strong>{' '}
                                (
                                {report.mediciones.peso && report.mediciones.peso.delta > 0
                                  ? '+'
                                  : ''}
                                {report.mediciones.peso?.delta} kg · mín{' '}
                                {report.mediciones.peso?.min} · máx {report.mediciones.peso?.max})
                              </div>
                              {report.mediciones.grasaPct && (
                                <div>
                                  % grasa:{' '}
                                  <strong>
                                    {report.mediciones.grasaPct.inicial} →{' '}
                                    {report.mediciones.grasaPct.final}%
                                  </strong>{' '}
                                  ({report.mediciones.grasaPct.delta > 0 ? '+' : ''}
                                  {report.mediciones.grasaPct.delta})
                                </div>
                              )}
                              {report.mediciones.masaMuscularKg && (
                                <div>
                                  masa muscular:{' '}
                                  <strong>
                                    {report.mediciones.masaMuscularKg.inicial} →{' '}
                                    {report.mediciones.masaMuscularKg.final} kg
                                  </strong>{' '}
                                  ({report.mediciones.masaMuscularKg.delta > 0 ? '+' : ''}
                                  {report.mediciones.masaMuscularKg.delta})
                                </div>
                              )}
                              {report.mediciones.perimetros.map(p => (
                                <div key={p.clave} className="text-on-surface-variant">
                                  {p.clave}: {p.inicial} → {p.final} cm ({p.delta > 0 ? '+' : ''}
                                  {p.delta} cm)
                                </div>
                              ))}
                              <div className="text-outline">
                                {report.mediciones.dias} mediciones en el período
                              </div>
                            </div>
                          </section>
                        )}
                        {report.recuperacion && (
                          <section className="space-y-1">
                            <div className="font-label-caps text-[10px] uppercase text-outline">
                              Recuperación
                            </div>
                            <div className="font-body-sm text-xs text-on-surface">
                              <div>
                                score avg: {report.recuperacion.avgScore ?? '—'} · registros:{' '}
                                {report.recuperacion.scores.length}
                              </div>
                              <div>
                                fatiga, sueño, dolor, estrés, motivación — datos reales (
                                {report.recuperacion.scores.length} check-ins)
                              </div>
                            </div>
                          </section>
                        )}
                        {report.nutricion && (
                          <section className="space-y-1">
                            <div className="font-label-caps text-[10px] uppercase text-outline">
                              Nutrición
                            </div>
                            <div className="font-body-sm text-xs text-on-surface">
                              kcal {report.nutricion.calorias} · P {report.nutricion.proteinas}g · C{' '}
                              {report.nutricion.carbohidratos}g · G {report.nutricion.grasas}g ·
                              agua {report.nutricion.hidratacionMl} ml
                            </div>
                          </section>
                        )}
                        {report.conclusiones && report.conclusiones.length > 0 && (
                          <section className="space-y-1">
                            <div className="font-label-caps text-[10px] uppercase text-outline">
                              Conclusiones
                            </div>
                            <ul
                              className="font-body-sm text-xs text-on-surface space-y-0.5 list-disc pl-4"
                              data-testid="report-conclusiones"
                            >
                              {report.conclusiones.map((c, i) => (
                                <li key={i}>{c}</li>
                              ))}
                            </ul>
                          </section>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </AltheaOverlay>
  );
}
