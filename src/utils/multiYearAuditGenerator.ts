import type {
  AuditedProcess,
  FormalFinding,
  ProcurementProcess,
  YearlySummaryRow,
} from '../types/audit';

const KNOWN_ENTITIES_BY_RNC: Record<string, { name: string; unitCode?: number }> = {
  '401005803': {
    name: 'Instituto Nacional de formación Técnico Profesional (INFOTEP)',
    unitCode: 581,
  },
  '401007379': {
    name: 'Ministerio de Salud Pública y Asistencia Social',
    unitCode: 73,
  },
  '401007328': {
    name: 'Ministerio de Educación (MINERD)',
    unitCode: 67,
  },
  '401007417': {
    name: 'Ministerio de Obras Públicas y Comunicaciones (MOPC)',
    unitCode: 70,
  },
  '401505832': {
    name: 'Servicio Nacional de Salud (SNS)',
    unitCode: 760,
  },
  '401036741': {
    name: 'Ayuntamiento del Distrito Nacional',
    unitCode: 718,
  },
};

export function resolveEntityFromInput(
  nameOrRnc: string,
  explicitRnc?: string,
): { entityName: string; entityTaxId: string; unitCode?: number } {
  const raw = nameOrRnc.trim();
  const cleanDigits = raw.replace(/[^0-9]/g, '');
  const looksLikeTaxId =
    cleanDigits.length >= 7 &&
    /^[0-9-\s.A-Za-z]{7,20}$/.test(raw) &&
    !/\s{2,}/.test(raw) &&
    /\d{5,}/.test(cleanDigits);

  let entityName = raw || 'Instituto Nacional de formación Técnico Profesional (INFOTEP)';
  let entityTaxId = (explicitRnc || '').trim();
  let unitCode: number | undefined;

  if (looksLikeTaxId && !entityTaxId) {
    entityTaxId = raw;
    const known = KNOWN_ENTITIES_BY_RNC[cleanDigits];
    entityName = known?.name || `Entidad Pública (ID/RNC ${raw})`;
    unitCode = known?.unitCode;
  } else if (!entityTaxId) {
    const matched = Object.entries(KNOWN_ENTITIES_BY_RNC).find(([, info]) =>
      info.name.toLowerCase().includes(raw.toLowerCase()),
    );
    if (matched) {
      entityTaxId = matched[0];
      unitCode = matched[1].unitCode;
    } else {
      entityTaxId = 'N/A';
    }
  }

  return { entityName, entityTaxId, unitCode };
}

export function extractProcessYear(
  proc: Pick<ProcurementProcess, 'fechaPub' | 'codigo'>,
): number {
  const m = /^(\d{4})/.exec(proc.fechaPub || '');
  if (m) return Number(m[1]);
  const codeMatch = /(19\d{2}|20\d{2})/.exec(proc.codigo || '');
  if (codeMatch) return Number(codeMatch[1]);
  return new Date().getFullYear();
}

export function summarizeByYear(
  processes: AuditedProcess[],
  findings: FormalFinding[],
): YearlySummaryRow[] {
  const byYear = new Map<number, YearlySummaryRow>();

  for (const p of processes) {
    const year = extractProcessYear(p);
    const existing = byYear.get(year) || {
      year,
      processesCount: 0,
      totalAmount: 0,
      criticalOrHighCount: 0,
      findingsCount: 0,
    };
    existing.processesCount += 1;
    existing.totalAmount += Number(p.monto) || 0;
    if (p.riskLevel === 'Crítico' || p.riskLevel === 'Alto') {
      existing.criticalOrHighCount += 1;
    }
    byYear.set(year, existing);
  }

  const procYearMap = new Map<string, number>();
  for (const p of processes) {
    procYearMap.set(p.codigo, extractProcessYear(p));
  }

  for (const f of findings) {
    const year = procYearMap.get(f.codigo) ?? new Date().getFullYear();
    const row = byYear.get(year);
    if (row) {
      row.findingsCount += 1;
    }
  }

  return Array.from(byYear.values()).sort((a, b) => a.year - b.year);
}
