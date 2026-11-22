import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ExternalLink,
  FileBadge,
  Globe2,
  Info,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  AuditedProcess,
  ForensicInvestigationReport,
  FormalFinding,
  RiskLevel,
} from '../types/audit';
import { formatMoney } from '../utils/auditEngine';
import { extractProcessYear, summarizeByYear } from '../utils/multiYearAuditGenerator';

interface MatrixFindingsViewProps {
  processes: AuditedProcess[];
  findings: FormalFinding[];
  auditTypeLabel: string;
  aiSynthesis: string;
  priorityActions: string[];
  forensicInvestigation: ForensicInvestigationReport | null;
  isSynthesizing: boolean;
  onReRunAI: () => void;
  onRefreshFindings: () => void;
  onRemoveProcess: (codigo: string) => void;
  onGoToInvestigate: () => void;
}

const RISK_FILTERS: Array<'Todos' | RiskLevel> = ['Todos', 'Crítico', 'Alto', 'Moderado', 'Bajo'];

function RiskSignal({ level }: { level: RiskLevel }) {
  switch (level) {
    case 'Crítico':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700 whitespace-nowrap">
          <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
          <span>Crítico</span>
        </span>
      );
    case 'Alto':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>Alto</span>
        </span>
      );
    case 'Moderado':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-700 whitespace-nowrap">
          <Info className="w-3.5 h-3.5 shrink-0" />
          <span>Moderado</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Bajo</span>
        </span>
      );
  }
}

export const MatrixFindingsView: React.FC<MatrixFindingsViewProps> = ({
  processes,
  findings,
  auditTypeLabel,
  aiSynthesis,
  priorityActions,
  forensicInvestigation,
  isSynthesizing,
  onReRunAI,
  onRefreshFindings,
  onRemoveProcess,
  onGoToInvestigate,
}) => {
  const [query, setQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'Todos' | RiskLevel>('Todos');
  const [yearFilter, setYearFilter] = useState<string>('Todos');

  const yearlySummary = useMemo(
    () => summarizeByYear(processes, findings),
    [processes, findings],
  );

  const availableYears = useMemo(
    () => yearlySummary.map((r) => String(r.year)),
    [yearlySummary],
  );

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    return processes.filter((p) => {
      const wText = p.weaknesses.map((w) => `${w.title} ${w.criterion}`).join(' ').toLowerCase();
      const matchQ =
        !q ||
        p.codigo.toLowerCase().includes(q) ||
        p.proveedor.toLowerCase().includes(q) ||
        p.rnc.toLowerCase().includes(q) ||
        p.modalidad.toLowerCase().includes(q) ||
        wText.includes(q);
      const matchSev = severityFilter === 'Todos' || p.riskLevel === severityFilter;
      const matchYear =
        yearFilter === 'Todos' || String(extractProcessYear(p)) === yearFilter;
      return matchQ && matchSev && matchYear;
    });
  }, [processes, query, severityFilter, yearFilter]);

  const filteredFindings = useMemo(() => {
    if (yearFilter === 'Todos') return findings;
    const codesInYear = new Set(
      processes
        .filter((p) => String(extractProcessYear(p)) === yearFilter)
        .map((p) => p.codigo),
    );
    return findings.filter((f) => codesInYear.has(f.codigo));
  }, [findings, processes, yearFilter]);

  return (
    <div className="space-y-6">
      {/* AI Executive Synthesis */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BrainCircuit className="w-5 h-5 text-sky-700 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Dictamen Analítico de IA · {auditTypeLabel}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onReRunAI}
            disabled={isSynthesizing}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            {isSynthesizing ? 'Evaluando con IA...' : 'Re-ejecutar IA Forense'}
          </button>
        </div>

        <p className="text-xs text-slate-700 leading-relaxed">
          {aiSynthesis ||
            'Extraiga expedientes oficiales DGCP o cargue archivos reales y ejecute la investigación IA para obtener el dictamen forense.'}
        </p>

        {priorityActions.length > 0 && (
          <div className="pt-3 border-t border-slate-200">
            <h3 className="text-xs font-bold text-slate-900 mb-1.5">
              Acciones Prioritarias Recomendadas por IA
            </h3>
            <ul className="list-disc list-inside space-y-1 text-xs text-slate-700">
              {priorityActions.map((act, idx) => (
                <li key={idx}>{act}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Deep Forensic AI Investigation with Verified Google Search Grounding Sources */}
      {forensicInvestigation && (
        <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2.5">
              <Globe2 className="w-5 h-5 text-sky-700 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Investigación Forense IA con Búsqueda Web Verificada ({forensicInvestigation.entityName})
                </h2>
                <p className="text-xs text-slate-600">
                  {forensicInvestigation.auditTypeLabel} · Periodo {forensicInvestigation.periodStart}–{forensicInvestigation.periodEnd} · Modelo {forensicInvestigation.model}
                </p>
              </div>
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              {new Date(forensicInvestigation.investigatedAt).toLocaleString('es-DO')}
            </span>
          </div>

          <div className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap bg-slate-50/70 p-4 rounded-lg border border-slate-200">
            {forensicInvestigation.markdownAnalysis}
          </div>

          {forensicInvestigation.sources.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-slate-900">
                Fuentes Públicas Verificadas (Google Search Grounding · {forensicInvestigation.sources.length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {forensicInvestigation.sources.map((src, idx) => (
                  <a
                    key={`${src.uri}-${idx}`}
                    href={src.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-sky-50 text-xs text-sky-900 font-medium transition-colors"
                  >
                    <span className="truncate">{src.title || src.uri}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0 text-sky-700" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Multi-Year Annual Breakdown (shown when >1 year audited) */}
      {yearlySummary.length > 1 && (
        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900">
              Consolidado Multianual ({yearlySummary[0].year}–{yearlySummary[yearlySummary.length - 1].year} · {yearlySummary.length} años)
            </h3>
            {yearFilter !== 'Todos' && (
              <button
                type="button"
                onClick={() => setYearFilter('Todos')}
                className="text-xs font-semibold text-sky-700 hover:underline"
              >
                Ver todos los años
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                  <th className="py-2.5 px-4">Año</th>
                  <th className="py-2.5 px-4 text-right">Expedientes</th>
                  <th className="py-2.5 px-4 text-right">Monto Adjudicado</th>
                  <th className="py-2.5 px-4 text-right">Crítico / Alto</th>
                  <th className="py-2.5 px-4 text-right">Hallazgos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {yearlySummary.map((row) => (
                  <tr
                    key={row.year}
                    onClick={() =>
                      setYearFilter((prev) =>
                        prev === String(row.year) ? 'Todos' : String(row.year),
                      )
                    }
                    className={`cursor-pointer transition-colors ${
                      yearFilter === String(row.year)
                        ? 'bg-sky-50 font-semibold'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2 px-4 font-mono tabular-nums font-bold text-slate-900">
                      {row.year}
                    </td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">
                      {row.processesCount}
                    </td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">
                      {formatMoney(row.totalAmount)}
                    </td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-red-700 font-semibold">
                      {row.criticalOrHighCount}
                    </td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">
                      {row.findingsCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Online Risk Matrix Table */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-col xl:flex-row gap-3 xl:items-center justify-between">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrar matriz por código, proveedor, RNC, modalidad o debilidad..."
              className="w-full pl-9 pr-4 py-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:ring-2 focus:ring-sky-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {availableYears.length > 1 && (
              <select
                aria-label="Filtrar por año"
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-sky-600 focus:outline-none"
              >
                <option value="Todos">Año: Todos ({availableYears.length})</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    Año {yr}
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              {RISK_FILTERS.map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setSeverityFilter(level)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    severityFilter === level
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                <th className="py-3 px-4">Expediente · Modalidad</th>
                <th className="py-3 px-4">Proveedor · RNC</th>
                <th className="py-3 px-4 text-right">Monto Adjudicado</th>
                <th className="py-3 px-4 text-right">Puntaje</th>
                <th className="py-3 px-4">Nivel</th>
                <th className="py-3 px-4">Debilidades Normativas y Forenses</th>
                <th className="py-3 px-4 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {processes.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center space-y-3">
                    <p className="text-xs font-semibold text-slate-600">
                      No hay expedientes reales cargados en la matriz actual.
                    </p>
                    <button
                      type="button"
                      onClick={onGoToInvestigate}
                      className="px-4 py-2 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 text-white transition-colors"
                    >
                      Ir a Extraer Expedientes Reales (INFOTEP / DGCP)
                    </button>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-600 font-medium">
                    No hay expedientes que coincidan con el filtro aplicado.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.codigo} className="align-top hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4">
                      <span className="font-mono font-bold text-slate-900 block">{p.codigo}</span>
                      <span className="text-xs text-slate-600 block">
                        {p.modalidad} · {p.fechaPub}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        {p.sourceUrl && (
                          <a
                            href={p.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:underline"
                          >
                            <span>Portal DGCP</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {p.contractUrl && (
                          <a
                            href={p.contractUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
                          >
                            <span>Contrato</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-slate-900 block">{p.proveedor}</span>
                      <span className="font-mono text-xs text-slate-600 block">
                        ID: {p.rnc}
                        {p.supplierStatus ? ` · RPE: ${p.supplierStatus}` : ''}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                      {formatMoney(p.monto)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                      {p.riskScore}/100
                    </td>
                    <td className="py-3 px-4">
                      <RiskSignal level={p.riskLevel} />
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      {p.weaknesses.length === 0 ? (
                        <span className="text-emerald-700 font-semibold">
                          Sin debilidades normativas detectadas
                        </span>
                      ) : (
                        <ul className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-slate-50/50">
                          {p.weaknesses.map((w, idx) => (
                            <li key={idx} className="p-2 text-xs">
                              <span className="font-bold text-slate-900 block">
                                {w.severity} · {w.title}
                              </span>
                              <span className="font-mono text-[11px] text-slate-600 block mt-0.5">
                                {w.criterion}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onRemoveProcess(p.codigo)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:text-red-700 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Quitar</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Detailed Formal Findings */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Hallazgos Formales de Auditoría ({filteredFindings.length})
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Estructura ISSAI: Título, Condición, Criterio Normativo, Causa, Efecto y Recomendación.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshFindings}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 text-white transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            <FileBadge className="w-4 h-4" />
            <span>Generar / Refrescar Hallazgos</span>
          </button>
        </div>

        {filteredFindings.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-600 font-medium">
            Sin hallazgos formales para el filtro actual.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredFindings.map((f, idx) => (
              <article
                key={f.id}
                className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5 text-xs"
              >
                <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-2.5">
                  <div>
                    <div className="text-xs text-slate-500 font-mono">
                      Hallazgo {idx + 1} · {f.codigo} · {f.country}
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 mt-0.5">{f.title}</h3>
                  </div>
                  <RiskSignal level={f.severity} />
                </div>
                <p className="text-slate-700 leading-relaxed">
                  <strong className="text-slate-900">Condición:</strong> {f.condition}
                </p>
                <p className="text-slate-700 leading-relaxed">
                  <strong className="text-slate-900">Criterio Normativo:</strong>{' '}
                  <span className="font-mono text-[11px] font-semibold text-sky-900">
                    {f.criterion}
                  </span>
                </p>
                <p className="text-slate-700 leading-relaxed">
                  <strong className="text-slate-900">Causa:</strong> {f.cause}
                </p>
                <p className="text-slate-700 leading-relaxed">
                  <strong className="text-slate-900">Efecto:</strong> {f.effect}
                </p>
                <div className="pt-2 border-t border-slate-200 text-slate-700 leading-relaxed flex flex-col gap-1.5">
                  <div>
                    <strong className="text-slate-900">Recomendación:</strong> {f.recommendation}
                  </div>
                  {(f.sourceUrl || f.contractUrl) && (
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {f.sourceUrl && (
                        <a
                          href={f.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:underline"
                        >
                          <span>Verificar Proceso Oficial</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {f.contractUrl && (
                        <a
                          href={f.contractUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
                        >
                          <span>Verificar Contrato Oficial</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
