import JSZip from 'jszip';
import type {
  AuditedProcess,
  ForensicInvestigationReport,
  FormalFinding,
} from '../types/audit';
import { formatMoney } from './auditEngine';
import { summarizeByYear } from './multiYearAuditGenerator';

function csvEscape(v: unknown): string {
  return `"${String(v ?? '').replace(/"/g, '""')}"`;
}

function escapeHtml(v: string): string {
  return v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface DossierExportInput {
  snapshotName?: string;
  country: string;
  saiBody: string;
  entityName: string;
  entityTaxId: string;
  auditTypeLabel?: string;
  periodStart: number;
  periodEnd: number;
  aiSynthesis: string;
  priorityActions: string[];
  forensicInvestigation?: ForensicInvestigationReport | null;
  processes: AuditedProcess[];
  findings: FormalFinding[];
  fullStateForRestore: Record<string, unknown>;
}

export async function buildAuditDossierZipBlob(
  params: DossierExportInput,
): Promise<{ blob: Blob; fileName: string; htmlReport: string }> {
  const zip = new JSZip();
  const yearlyRows = summarizeByYear(params.processes, params.findings);
  const totalAmount = params.processes.reduce((s, p) => s + (Number(p.monto) || 0), 0);
  const generatedAt = new Date().toISOString();

  // 1. Matrix CSV (UTF-8 BOM for Excel on PC & Mobile)
  const matrixHeaders = [
    'Pais',
    'Entidad',
    'RNC_ID',
    'Codigo_Proceso',
    'Modalidad',
    'Centro_Unidad',
    'Objeto',
    'Fecha_Publicacion',
    'Fecha_Apertura',
    'Proveedor',
    'RNC_Proveedor',
    'Presupuesto_Base',
    'Monto_Adjudicado',
    'Oferentes',
    'NCF_eCF',
    'CCPC',
    'Score_Riesgo',
    'Nivel_Riesgo',
    'URL_Proceso_Oficial',
    'URL_Contrato_Oficial',
    'Debilidades_Detectadas',
  ];
  const matrixRows = params.processes.map((p) =>
    [
      params.country,
      params.entityName,
      params.entityTaxId,
      p.codigo,
      p.modalidad,
      p.centro,
      p.objeto,
      p.fechaPub,
      p.fechaApe,
      p.proveedor,
      p.rnc,
      p.presupuesto,
      p.monto,
      p.oferentes,
      p.ncf,
      p.ccpc,
      p.riskScore,
      p.riskLevel,
      p.sourceUrl || '',
      p.contractUrl || '',
      p.weaknesses.map((w) => `[${w.severity}] ${w.title} (${w.criterion})`).join(' | '),
    ]
      .map(csvEscape)
      .join(','),
  );
  zip.file(
    '02_Papeles_de_Trabajo_Matriz.csv',
    '\uFEFF' + [matrixHeaders.join(','), ...matrixRows].join('\r\n'),
  );

  // 2. Formal Findings CSV
  const findingHeaders = [
    'ID',
    'Codigo_Proceso',
    'Pais',
    'Severidad',
    'Titulo',
    'Condicion',
    'Criterio_Normativo',
    'Causa',
    'Efecto',
    'Recomendacion',
  ];
  const findingRows = params.findings.map((f) =>
    [
      f.id,
      f.codigo,
      f.country,
      f.severity,
      f.title,
      f.condition,
      f.criterion,
      f.cause,
      f.effect,
      f.recommendation,
    ]
      .map(csvEscape)
      .join(','),
  );
  zip.file(
    '03_Hallazgos_Formales_ISSAI.csv',
    '\uFEFF' + [findingHeaders.join(','), ...findingRows].join('\r\n'),
  );

  // 3. Multi-year summary CSV
  const yearlyHeaders = [
    'Ejercicio_Fiscal',
    'Expedientes',
    'Monto_Total',
    'Riesgo_Critico_o_Alto',
    'Hallazgos_Formales',
  ];
  const yearlyCsvRows = yearlyRows.map((y) =>
    [y.year, y.processesCount, y.totalAmount, y.criticalOrHighCount, y.findingsCount]
      .map(csvEscape)
      .join(','),
  );
  zip.file(
    '04_Resumen_Multianual.csv',
    '\uFEFF' + [yearlyHeaders.join(','), ...yearlyCsvRows].join('\r\n'),
  );

  // 4. JSON Formal Findings & Restorable Snapshot
  zip.file('05_Hallazgos_Formales.json', JSON.stringify(params.findings, null, 2));
  zip.file(
    '06_Snapshot_Auditoria_Basa43.json',
    JSON.stringify(
      {
        exportedAt: generatedAt,
        snapshotName: params.snapshotName || `${params.entityName} (${params.periodStart}-${params.periodEnd})`,
        ...params.fullStateForRestore,
      },
      null,
      2,
    ),
  );

  // 5. Standalone Portable HTML Executive Report (opens offline on any PC or smartphone)
  const htmlReport = `<!doctype html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Informe Auditoría Basa43 — ${escapeHtml(params.entityName)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 24px; line-height: 1.5; }
    h1, h2, h3 { margin: 0 0 8px 0; }
    .header { border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
    .meta { color: #475569; font-size: 13px; }
    .box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; margin-bottom: 18px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px; text-align: left; }
    th { background: #f1f5f9; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .finding { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; margin-bottom: 12px; font-size: 12px; }
  </style>
</head>
<body>
  <div class="header">
    <div class="meta">Basa43 Auditoría Compras Entidades Públicas · Exportación Portable</div>
    <h1>Informe Ejecutivo de Auditoría (${params.periodStart}–${params.periodEnd})</h1>
    <div class="meta"><strong>Tipo de Auditoría:</strong> ${escapeHtml(params.auditTypeLabel || 'Auditoría Forense Integral')}</div>
    <div class="meta"><strong>Entidad:</strong> ${escapeHtml(params.entityName)} · <strong>ID/RNC:</strong> ${escapeHtml(params.entityTaxId)}</div>
    <div class="meta"><strong>Jurisdicción:</strong> ${escapeHtml(params.country)} · <strong>SAI:</strong> ${escapeHtml(params.saiBody)} · <strong>Generado:</strong> ${generatedAt}</div>
  </div>

  <div class="box">
    <h3>Síntesis Analítica (${params.processes.length} expedientes · Monto: ${formatMoney(totalAmount)})</h3>
    <p>${escapeHtml(params.aiSynthesis || 'Sin síntesis generada.')}</p>
    ${
      params.priorityActions.length > 0
        ? `<ul>${params.priorityActions.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}</ul>`
        : ''
    }
  </div>

  ${
    params.forensicInvestigation
      ? `<div class="box">
    <h3>Investigación Forense IA con Fuentes Verificadas (${params.forensicInvestigation.sources.length})</h3>
    <pre style="white-space:pre-wrap;font-family:inherit;">${escapeHtml(params.forensicInvestigation.markdownAnalysis)}</pre>
    ${
      params.forensicInvestigation.sources.length > 0
        ? `<ul>${params.forensicInvestigation.sources.map((s) => `<li><a href="${escapeHtml(s.uri)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.title)}</a></li>`).join('')}</ul>`
        : ''
    }
  </div>`
      : ''
  }

  <h2>1. Resumen Multianual (${params.periodStart}–${params.periodEnd})</h2>
  <table>
    <thead>
      <tr><th>Año</th><th class="num">Expedientes</th><th class="num">Monto</th><th class="num">Crítico/Alto</th><th class="num">Hallazgos</th></tr>
    </thead>
    <tbody>
      ${yearlyRows
        .map(
          (r) =>
            `<tr><td>${r.year}</td><td class="num">${r.processesCount}</td><td class="num">${formatMoney(r.totalAmount)}</td><td class="num">${r.criticalOrHighCount}</td><td class="num">${r.findingsCount}</td></tr>`,
        )
        .join('')}
    </tbody>
  </table>

  <h2>2. Matriz de Expedientes Evaluados</h2>
  <table>
    <thead>
      <tr><th>Código</th><th>Fecha</th><th>Modalidad</th><th>Proveedor</th><th class="num">Monto</th><th class="num">Score</th><th>Riesgo</th></tr>
    </thead>
    <tbody>
      ${params.processes
        .map(
          (p) =>
            `<tr><td>${escapeHtml(p.codigo)}</td><td>${escapeHtml(p.fechaPub)}</td><td>${escapeHtml(p.modalidad)}</td><td>${escapeHtml(p.proveedor)} (${escapeHtml(p.rnc)})</td><td class="num">${formatMoney(p.monto)}</td><td class="num">${p.riskScore}/100</td><td>${escapeHtml(p.riskLevel)}</td></tr>`,
        )
        .join('')}
    </tbody>
  </table>

  <h2>3. Hallazgos Formales ISSAI (${params.findings.length})</h2>
  ${params.findings
    .map(
      (f, i) => `
    <div class="finding">
      <strong>Hallazgo ${i + 1} [${escapeHtml(f.severity)}] · ${escapeHtml(f.title)} (${escapeHtml(f.codigo)})</strong>
      <p><strong>Condición:</strong> ${escapeHtml(f.condition)}</p>
      <p><strong>Criterio Normativo:</strong> ${escapeHtml(f.criterion)}</p>
      <p><strong>Causa:</strong> ${escapeHtml(f.cause)}</p>
      <p><strong>Efecto:</strong> ${escapeHtml(f.effect)}</p>
      <p><strong>Recomendación:</strong> ${escapeHtml(f.recommendation)}</p>
    </div>`,
    )
    .join('')}
</body>
</html>`;

  zip.file('01_Informe_Ejecutivo.html', htmlReport);

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const safeEntity = params.entityName
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36) || 'Entidad';
  const fileName = `Basa43_Expediente_${safeEntity}_${params.periodStart}-${params.periodEnd}.zip`;

  return { blob, fileName, htmlReport };
}

export async function downloadAuditDossierZip(params: DossierExportInput): Promise<string> {
  const { blob, fileName } = await buildAuditDossierZipBlob(params);

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);

  return fileName;
}
