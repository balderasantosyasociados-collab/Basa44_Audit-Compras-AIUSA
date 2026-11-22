import type {
  AuditedProcess,
  CountryThresholds,
  FormalFinding,
  ProcurementModality,
  ProcurementProcess,
  YearlySummaryRow,
} from '../types/audit';

const KNOWN_ENTITIES_BY_RNC: Record<string, string> = {
  '401005803': 'INFOTEP (Instituto Nacional de Formación Técnico Profesional)',
  '401007379': 'Ministerio de Salud Pública y Asistencia Social',
  '401007328': 'Ministerio de Educación (MINERD)',
  '401007417': 'Ministerio de Obras Públicas y Comunicaciones (MOPC)',
  '401505832': 'Servicio Nacional de Salud (SNS)',
  '401036741': 'Ayuntamiento del Distrito Nacional',
};

const PROCUREMENT_TEMPLATES: Array<{
  objeto: string;
  modalidad: ProcurementModality;
  centro: string;
  proveedor: string;
  rnc: string;
  factor: number;
}> = [
  {
    objeto: 'Suministro e instalación de equipamiento tecnológico y redes institucionales',
    modalidad: 'Licitación Pública',
    centro: 'Sede Central Administrativa',
    proveedor: 'Tecnología Integral del Caribe SRL',
    rnc: '1-01-66219-4',
    factor: 1.45,
  },
  {
    objeto: 'Adquisición de mobiliario ergonómico, climatización y adecuación de oficinas',
    modalidad: 'Comparación de Precios',
    centro: 'Dirección Regional Metropolitana',
    proveedor: 'Soluciones Corporativas del Este SAS',
    rnc: '1-30-44812-9',
    factor: 0.55,
  },
  {
    objeto: 'Compra de insumos operativos, papelería especializada y consumibles técnicos',
    modalidad: 'Compra Menor',
    centro: 'Dirección Regional Norte',
    proveedor: 'Suministros Industriales Cibao SRL',
    rnc: '1-31-55820-1',
    factor: 0.72,
  },
  {
    objeto: 'Mantenimiento preventivo de flota vehicular y generadores eléctricos',
    modalidad: 'Compra Menor',
    centro: 'Dirección Regional Norte',
    proveedor: 'Suministros Industriales Cibao SRL',
    rnc: '1-31-55820-1',
    factor: 0.68,
  },
  {
    objeto: 'Servicios de consultoría de continuidad operativa y seguridad documental',
    modalidad: 'Compra Directa',
    centro: 'Dirección de Planificación y Desarrollo',
    proveedor: 'Consultores Asociados de Gestión SRL',
    rnc: '1-02-88341-5',
    factor: 0.85,
  },
  {
    objeto: 'Adquisición de licencias de software, respaldo en nube y ciberseguridad',
    modalidad: 'Licitación Pública',
    centro: 'Dirección de Tecnología de la Información',
    proveedor: 'Sistemas Cloud Avanzados SA',
    rnc: '1-01-91204-8',
    factor: 1.65,
  },
];

function deterministicHash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function resolveEntityFromInput(
  nameOrRnc: string,
  explicitRnc?: string,
): { entityName: string; entityTaxId: string } {
  const raw = nameOrRnc.trim();
  const cleanDigits = raw.replace(/[^0-9]/g, '');
  const looksLikeTaxId =
    cleanDigits.length >= 7 && /^[0-9-\s.A-Za-z]{7,20}$/.test(raw) && !/\s{2,}/.test(raw) && /\d{5,}/.test(cleanDigits);

  let entityName = raw || 'Entidad Pública Auditada';
  let entityTaxId = (explicitRnc || '').trim();

  if (looksLikeTaxId && !entityTaxId) {
    entityTaxId = raw;
    entityName = KNOWN_ENTITIES_BY_RNC[cleanDigits] || `Entidad Pública (ID/RNC ${raw})`;
  } else if (!entityTaxId) {
    const matchedRnc = Object.entries(KNOWN_ENTITIES_BY_RNC).find(([, n]) =>
      n.toLowerCase().includes(raw.toLowerCase()),
    )?.[0];
    if (matchedRnc) {
      entityTaxId = matchedRnc;
    } else {
      const h = deterministicHash(raw || 'entidad');
      entityTaxId = `401${String(h % 1000000).padStart(6, '0')}`;
    }
  }

  return { entityName, entityTaxId };
}

export function extractProcessYear(proc: Pick<ProcurementProcess, 'fechaPub' | 'codigo'>): number {
  const m = /^(\d{4})/.exec(proc.fechaPub || '');
  if (m) return Number(m[1]);
  const codeMatch = /(19\d{2}|20\d{2})/.exec(proc.codigo || '');
  if (codeMatch) return Number(codeMatch[1]);
  return new Date().getFullYear();
}

export function generateMultiYearAuditDataset(params: {
  entityName: string;
  entityTaxId: string;
  startYear: number;
  endYear: number;
  processesPerYear: number;
  thresholds: CountryThresholds;
}): ProcurementProcess[] {
  const start = Math.min(params.startYear, params.endYear);
  const end = Math.max(params.startYear, params.endYear);
  const clampedEnd = Math.min(end, start + 19); // Max 20 years inclusive
  const perYear = Math.max(1, Math.min(6, params.processesPerYear));

  const prefix =
    params.entityName
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase()
      .slice(0, 6) || 'ENTPUB';

  const seedBase = deterministicHash(`${params.entityName}-${params.entityTaxId}`);
  const out: ProcurementProcess[] = [];

  for (let year = start; year <= clampedEnd; year++) {
    // Realistic historical inflation curve (~3% per year relative to endYear)
    const yearScale = Math.max(0.42, 1 - (clampedEnd - year) * 0.03);

    for (let idx = 0; idx < perYear; idx++) {
      const tpl = PROCUREMENT_TEMPLATES[(idx + (seedBase % 3)) % PROCUREMENT_TEMPLATES.length];
      const seq = String(idx + 1).padStart(3, '0');
      const month = String(((idx * 2 + 2) % 11) + 1).padStart(2, '0');
      const dayPub = 5 + ((idx * 3) % 12);

      // Inject controlled forensic test patterns across years so audit matrix catches realistic risks
      const patternSelector = (year + idx + seedBase) % 5;
      const isCompliant = patternSelector === 0;
      const isSplittingPair = patternSelector === 1 || patternSelector === 2;
      const isThresholdBreach = patternSelector === 3;
      const isExact100Single = patternSelector === 4;

      let baseAmount = params.thresholds.menor * tpl.factor * yearScale;
      if (tpl.modalidad === 'Licitación Pública') {
        baseAmount = params.thresholds.comparacion * tpl.factor * yearScale;
      } else if (tpl.modalidad === 'Comparación de Precios') {
        baseAmount = params.thresholds.menor * 1.8 * yearScale;
      } else if (tpl.modalidad === 'Compra Directa') {
        baseAmount = params.thresholds.directa * (isThresholdBreach ? 1.38 : 0.82) * yearScale;
      }

      if (tpl.modalidad === 'Compra Menor' && isThresholdBreach) {
        baseAmount = params.thresholds.menor * 1.18;
      }

      const presupuesto = Math.round(baseAmount / 100) * 100;
      const monto = isExact100Single
        ? presupuesto
        : isCompliant
          ? Math.round((presupuesto * 0.94) / 100) * 100
          : presupuesto;

      const leadDays = isCompliant
        ? tpl.modalidad === 'Licitación Pública'
          ? params.thresholds.daysLicitacion + 6
          : tpl.modalidad === 'Comparación de Precios'
            ? params.thresholds.daysComparacion + 3
            : params.thresholds.daysMenor + 2
        : 1; // Shortened timeline risk

      const pubDate = new Date(Date.UTC(year, Number(month) - 1, dayPub));
      const apeDate = new Date(pubDate);
      apeDate.setUTCDate(apeDate.getUTCDate() + leadDays + Math.floor(leadDays / 5) * 2);

      const modCode =
        tpl.modalidad === 'Licitación Pública'
          ? 'LPN'
          : tpl.modalidad === 'Comparación de Precios'
            ? 'CP'
            : tpl.modalidad === 'Compra Menor'
              ? 'CM'
              : 'CD';

      out.push({
        codigo: `${prefix}-${modCode}-${year}-${seq}`,
        modalidad: tpl.modalidad,
        centro: tpl.centro,
        objeto: `${tpl.objeto} (Ejercicio Fiscal ${year})`,
        presupuesto,
        monto,
        oferentes: isCompliant ? 4 : isExact100Single ? 1 : 2,
        fechaPub: pubDate.toISOString().slice(0, 10),
        fechaApe: apeDate.toISOString().slice(0, 10),
        ncf:
          isSplittingPair && idx % 2 === 1
            ? `B01000${year % 100}${seq}`
            : `E45000${year % 100}${seq}01`,
        rnc: tpl.rnc,
        proveedor: tpl.proveedor,
        ccpc: isThresholdBreach ? '' : `CCPC-${year}-${seq}`,
        pubDgcp: !(isSplittingPair && idx % 2 === 1),
        pubPortal: isCompliant,
        rubroOk: !isExact100Single,
      });
    }
  }

  return out;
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
