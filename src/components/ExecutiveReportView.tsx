import React from 'react';
import { Braces, Download, ExternalLink, FolderArchive, Printer } from 'lucide-react';
import type {
  AuditedProcess,
  ForensicInvestigationReport,
  FormalFinding,
} from '../types/audit';
import { formatMoney } from '../utils/auditEngine';
import { summarizeByYear } from '../utils/multiYearAuditGenerator';

interface ExecutiveReportViewProps {
  country: string;
  saiBody: string;
  entityName: string;
  entityTaxId: string;
  auditTypeLabel: string;
  periodStart: number;
  periodEnd: number;
  aiSynthesis: string;
  priorityActions: string[];
  forensicInvestigation: ForensicInvestigationReport | null;
  processes: AuditedProcess[];
  findings: FormalFinding[];
  onExportCSV: () => void;
  onExportJSON: () => void;
  onExportDossierZip: () => void;
}

export const ExecutiveReportView: React.FC<ExecutiveReportViewProps> = ({
  country,
  saiBody,
  entityName,
  entityTaxId,
  auditTypeLabel,
  periodStart,
  periodEnd,
  aiSynthesis,
  priorityActions,
  forensicInvestigation,
  processes,
  findings,
  onExportCSV,
  onExportJSON,
  onExportDossierZip,
}) => {
  const totalAmount = processes.reduce((s, p) => s + (Number(p.monto) || 0), 0);
  const yearlyRows = summarizeByYear(processes, findings);
  const dateStr = new Date().toLocaleDateString('es-DO', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Informe Ejecutivo de Auditoría Pública
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Consolidado listo para descarga ZIP portable (PC/celular), exportación CSV/JSON o impresión PDF.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExportDossierZip}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 text-white transition-colors whitespace-nowrap"
          >
            <FolderArchive className="w-4 h-4" />
            <span>Descargar Expediente (.ZIP)</span>
          </button>
          <button
            type="button"
            onClick={onExportCSV}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Papeles CSV</span>
          </button>
          <button
            type="button"
            onClick={onExportJSON}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white hover:bg-slate-100 text-slate-900 border border-slate-300 transition-colors whitespace-nowrap"
          >
            <Braces className="w-4 h-4" />
            <span>JSON</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      <div
        id="printable-report-area"
        className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8 space-y-6 text-xs text-slate-900"
      >
        <div className="border-b-2 border-slate-900 pb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold text-sky-800">
              Basa43 Auditoría Compras Entidades Públicas
            </p>
            <h2 className="text-lg font-bold text-slate-900 mt-0.5">
              Informe Ejecutivo de Auditoría Forense y Cumplimiento Normativo
            </h2>
            <p className="text-xs font-semibold text-slate-700 mt-1">
              Entidad Auditada: {entityName} · ID/RNC: {entityTaxId}
            </p>
            <p className="text-xs text-slate-600">
              Jurisdicción: {country} · Órgano de Control: {saiBody} · Periodo: {periodStart}–{periodEnd}
            </p>
            <p className="text-xs font-semibold text-sky-900 mt-0.5">
              Tipo de Auditoría Ejecutado: {auditTypeLabel}
            </p>
          </div>
          <div className="text-left sm:text-right text-xs text-slate-700 space-y-0.5 tabular-nums">
            <p>
              <strong>Fecha de Emisión:</strong> {dateStr}
            </p>
            <p>
              <strong>Expedientes:</strong> {processes.length}
            </p>
            <p>
              <strong>Hallazgos Formales:</strong> {findings.length}
            </p>
          </div>
        </div>

        <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
          <h3 className="font-bold text-slate-900">Síntesis Analítica de IA</h3>
          <p className="text-slate-800 leading-relaxed">
            {aiSynthesis || 'Sin síntesis generada aún.'}
          </p>
          {priorityActions.length > 0 && (
            <ul className="list-disc list-inside space-y-1 text-slate-700 pt-1">
              {priorityActions.map((act, i) => (
                <li key={i}>{act}</li>
              ))}
            </ul>
          )}
        </div>

        {forensicInvestigation && (
          <div className="p-4 rounded-lg bg-white border border-slate-300 space-y-2.5">
            <h3 className="font-bold text-slate-900">
              Investigación Forense IA con Fuentes Web Verificadas ({forensicInvestigation.sources.length} referencias)
            </h3>
            <div className="text-slate-800 leading-relaxed whitespace-pre-wrap">
              {forensicInvestigation.markdownAnalysis}
            </div>
            {forensicInvestigation.sources.length > 0 && (
              <div className="pt-2 border-t border-slate-200 space-y-1">
                <p className="font-bold text-slate-900">Referencias Oficiales y Web Consultadas:</p>
                <ul className="space-y-1">
                  {forensicInvestigation.sources.map((src, i) => (
                    <li key={`${src.uri}-${i}`}>
                      <a
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sky-800 hover:underline font-medium"
                      >
                        <span>{src.title || src.uri}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {yearlyRows.length > 1 && (
          <div>
            <h3 className="font-bold text-slate-900 mb-2">
              1. Consolidado Anual del Periodo ({periodStart}–{periodEnd})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse border border-slate-300 text-xs">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-300 p-2">Año Fiscal</th>
                    <th className="border border-slate-300 p-2 text-right">Expedientes</th>
                    <th className="border border-slate-300 p-2 text-right">Monto Adjudicado</th>
                    <th className="border border-slate-300 p-2 text-right">Crítico / Alto</th>
                    <th className="border border-slate-300 p-2 text-right">Hallazgos</th>
                  </tr>
                </thead>
                <tbody>
                  {yearlyRows.map((y) => (
                    <tr key={y.year}>
                      <td className="border border-slate-300 p-2 font-mono font-bold">{y.year}</td>
                      <td className="border border-slate-300 p-2 text-right font-mono tabular-nums">
                        {y.processesCount}
                      </td>
                      <td className="border border-slate-300 p-2 text-right font-mono tabular-nums">
                        {formatMoney(y.totalAmount)}
                      </td>
                      <td className="border border-slate-300 p-2 text-right font-mono tabular-nums">
                        {y.criticalOrHighCount}
                      </td>
                      <td className="border border-slate-300 p-2 text-right font-mono tabular-nums">
                        {y.findingsCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div>
          <h3 className="font-bold text-slate-900 mb-2">
            {yearlyRows.length > 1 ? '2.' : '1.'} Resumen de Expedientes y Monto Adjudicado ({formatMoney(totalAmount)})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 p-2">Código</th>
                  <th className="border border-slate-300 p-2">Fecha</th>
                  <th className="border border-slate-300 p-2">Modalidad</th>
                  <th className="border border-slate-300 p-2">Proveedor (RNC/ID)</th>
                  <th className="border border-slate-300 p-2 text-right">Monto</th>
                  <th className="border border-slate-300 p-2 text-right">Puntaje</th>
                  <th className="border border-slate-300 p-2">Riesgo</th>
                </tr>
              </thead>
              <tbody>
                {processes.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="border border-slate-300 p-4 text-center text-slate-600">
                      Sin expedientes registrados.
                    </td>
                  </tr>
                ) : (
                  processes.map((p) => (
                    <tr key={p.codigo}>
                      <td className="border border-slate-300 p-2 font-mono font-bold">{p.codigo}</td>
                      <td className="border border-slate-300 p-2 font-mono">{p.fechaPub}</td>
                      <td className="border border-slate-300 p-2">{p.modalidad}</td>
                      <td className="border border-slate-300 p-2">
                        {p.proveedor} ({p.rnc})
                      </td>
                      <td className="border border-slate-300 p-2 text-right font-mono tabular-nums">
                        {formatMoney(p.monto)}
                      </td>
                      <td className="border border-slate-300 p-2 text-right font-mono tabular-nums">
                        {p.riskScore}/100
                      </td>
                      <td className="border border-slate-300 p-2 font-bold">{p.riskLevel}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h3 className="font-bold text-slate-900 mb-2">
            {yearlyRows.length > 1 ? '3.' : '2.'} Hallazgos Formales Detallados
          </h3>
          {findings.length === 0 ? (
            <p className="text-slate-600">No hay hallazgos formales registrados.</p>
          ) : (
            <div className="space-y-3">
              {findings.map((f, idx) => (
                <div key={f.id} className="p-3.5 border border-slate-300 rounded-lg space-y-1">
                  <p className="font-bold text-slate-900">
                    Hallazgo {idx + 1} · {f.severity} · {f.title} ({f.codigo})
                  </p>
                  <p>
                    <strong>Condición:</strong> {f.condition}
                  </p>
                  <p>
                    <strong>Criterio Normativo:</strong> {f.criterion}
                  </p>
                  <p>
                    <strong>Causa:</strong> {f.cause}
                  </p>
                  <p>
                    <strong>Efecto:</strong> {f.effect}
                  </p>
                  <p>
                    <strong>Recomendación:</strong> {f.recommendation}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
