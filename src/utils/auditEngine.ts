import type {
  AuditedProcess,
  AuditWeakness,
  CountryThresholds,
  FormalFinding,
  NormativeClause,
  ProcurementModality,
  ProcurementProcess,
  RiskLevel,
} from '../types/audit';

export function formatMoney(val: number): string {
  return Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function calcBusinessDays(dStart: string, dEnd: string): number | null {
  if (!dStart || !dEnd) return null;
  const a = new Date(`${dStart}T00:00:00`);
  const b = new Date(`${dEnd}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  if (b < a) return -1;
  let count = 0;
  const cur = new Date(a);
  while (cur < b) {
    cur.setDate(cur.getDate() + 1);
    const day = cur.getDay();
    if (day !== 0 && day !== 6) count++;
  }
  return count;
}

export function normalizeModality(val: string): ProcurementModality {
  const s = String(val || '').toLowerCase();
  if (s.includes('direct')) return 'Compra Directa';
  if (s.includes('menor')) return 'Compra Menor';
  if (s.includes('compar')) return 'Comparación de Precios';
  if (s.includes('licit') || s.includes('open')) return 'Licitación Pública';
  return 'Compra Menor';
}

export function parseDelimitedRecords(text: string, fallbackEntity: string): ProcurementProcess[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];

  const first = lines[0];
  const delim = first.includes('\t')
    ? '\t'
    : first.includes(';')
      ? ';'
      : first.includes('|')
        ? '|'
        : ',';

  const splitRow = (line: string): string[] => {
    if (delim === '\t' || delim === '|') {
      return line.split(delim).map((s) => s.trim().replace(/^"|"$/g, ''));
    }
    const re =
      delim === ';'
        ? /;(?=(?:(?:[^"]*"){2})*[^"]*$)/
        : /,(?=(?:(?:[^"]*"){2})*[^"]*$)/;
    return line.split(re).map((s) => s.trim().replace(/^"|"$/g, ''));
  };

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase());
  const hasHeader = headers.some(
    (h) =>
      h.includes('cod') ||
      h.includes('proc') ||
      h.includes('monto') ||
      h.includes('prov') ||
      h.includes('rnc'),
  );
  const start = hasHeader ? 1 : 0;

  const out: ProcurementProcess[] = [];
  for (let i = start; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    if (cols.length < 2) continue;

    const getCol = (keys: string[], fb: number): string => {
      if (hasHeader) {
        const idx = headers.findIndex((h) => keys.some((k) => h.includes(k)));
        if (idx !== -1 && cols[idx] !== undefined && cols[idx] !== '') return cols[idx];
      }
      return cols[fb] || '';
    };

    const toNum = (v: string): number =>
      parseFloat(String(v || '0').replace(/[^0-9.-]/g, '')) || 0;
    const toBool = (v: string, def = true): boolean => {
      if (!v) return def;
      const s = String(v).toLowerCase().trim();
      if (['no', 'false', '0', 'sin'].includes(s)) return false;
      return true;
    };

    const monto = toNum(getCol(['monto', 'adjudicado', 'valor'], 5));
    const presupuesto = toNum(getCol(['presupuesto', 'base'], 4)) || monto;

    out.push({
      codigo: getCol(['codigo', 'proceso', 'id'], 0) || `EXP-${i}`,
      modalidad: normalizeModality(getCol(['modalidad', 'tipo'], 1)),
      objeto: getCol(['objeto', 'descripcion'], 2) || 'Contratación pública',
      centro: getCol(['centro', 'regional', 'unidad'], 3) || fallbackEntity,
      presupuesto,
      monto,
      fechaPub: (getCol(['pub', 'convocatoria'], 6) || '2026-09-01').substring(0, 10),
      fechaApe: (getCol(['ape', 'apertura'], 7) || '2026-09-08').substring(0, 10),
      oferentes: parseInt(getCol(['oferentes', 'participantes'], 8), 10) || 1,
      ncf: getCol(['ncf', 'ecf'], 9),
      ccpc: getCol(['ccpc', 'cert'], 10),
      pubDgcp: toBool(getCol(['dgcp', 'compras'], 11), true),
      pubPortal: toBool(getCol(['portal', 'entidad', 'infotep'], 12), true),
      rnc: getCol(['rnc', 'nit', 'ruc'], 13) || 'N/A',
      proveedor: getCol(['proveedor', 'razon'], 14) || 'Proveedor',
      rubroOk: toBool(getCol(['rubro', 'afinidad'], 15), true),
    });
  }
  return out;
}

export function mapGenericRecordToProcess(
  rawRecord: Record<string, unknown>,
  idx: number,
  fallbackEntity: string,
): ProcurementProcess {
  const tender = (rawRecord.tender as Record<string, unknown>) || {};
  const awards = Array.isArray(rawRecord.awards) ? rawRecord.awards : [];
  const award = (awards[0] as Record<string, unknown>) || {};
  const suppliers = Array.isArray(award.suppliers) ? award.suppliers : [];
  const supplier = (suppliers[0] as Record<string, unknown>) || {};

  const awardVal = (award.value as Record<string, unknown>) || {};
  const tenderVal = (tender.value as Record<string, unknown>) || {};

  const monto = Number(awardVal.amount ?? rawRecord.monto ?? rawRecord.monto_adjudicado ?? 0);
  const presupuesto = Number(
    tenderVal.amount ?? rawRecord.presupuesto ?? rawRecord.presupuesto_base ?? monto,
  );

  return {
    codigo: String(rawRecord.codigo || rawRecord.ocid || tender.id || `PROC-${idx + 1}`),
    modalidad: normalizeModality(
      String(rawRecord.modalidad || tender.procurementMethod || 'Compra Menor'),
    ),
    centro: String(rawRecord.centro || fallbackEntity),
    objeto: String(rawRecord.objeto || tender.title || 'Proceso auditado'),
    presupuesto,
    monto,
    oferentes: Number(rawRecord.oferentes ?? tender.numberOfTenderers ?? 1),
    fechaPub: String(rawRecord.fecha_publicacion || rawRecord.fechaPub || '2026-09-01').substring(
      0,
      10,
    ),
    fechaApe: String(rawRecord.fecha_apertura || rawRecord.fechaApe || '2026-09-10').substring(
      0,
      10,
    ),
    ncf: String(rawRecord.ncf || ''),
    rnc: String(rawRecord.rnc || supplier.id || 'N/A'),
    proveedor: String(rawRecord.proveedor || supplier.name || 'Proveedor'),
    ccpc: String(rawRecord.ccpc || ''),
    pubDgcp: rawRecord.pubDgcp !== false,
    pubPortal: rawRecord.pubPortal !== false,
    rubroOk: rawRecord.rubroOk !== false,
  };
}

export function auditSingleProcess(
  proc: ProcurementProcess,
  allProcs: ProcurementProcess[],
  thresholds: CountryThresholds,
  clauses: NormativeClause[],
): AuditedProcess {
  const refClause = (idx: number, fallback: string): string =>
    clauses[idx]?.code ? clauses[idx].code : fallback;

  const weaknesses: AuditWeakness[] = [];
  let score = 0;

  let maxThreshold = Infinity;
  if (proc.modalidad === 'Compra Directa') maxThreshold = thresholds.directa;
  else if (proc.modalidad === 'Compra Menor') maxThreshold = thresholds.menor;
  else if (proc.modalidad === 'Comparación de Precios') maxThreshold = thresholds.comparacion;

  if (proc.monto > maxThreshold) {
    score += 30;
    weaknesses.push({
      ruleKey: 'THRESHOLD',
      severity: 'Crítico',
      criterion: refClause(1, 'Ley 340-06, Art. 16, Num. 1 al 5'),
      title: `Exceso de Umbral en ${proc.modalidad}`,
      condition: `El monto adjudicado (${formatMoney(proc.monto)}) excede el umbral configurado de ${formatMoney(maxThreshold)} para ${proc.modalidad}.`,
      cause: 'Selección de modalidad de menor cuantía o directa por encima del tope normativo.',
      effect: 'Riesgo de nulidad del procedimiento y menor concurrencia competitiva.',
      recommendation:
        'Aplicar la modalidad competitiva correspondiente al monto o actualizar el tope oficial vigente.',
    });
  }

  const peers = allProcs.filter(
    (p) =>
      p.codigo !== proc.codigo &&
      (p.centro || '').toLowerCase() === (proc.centro || '').toLowerCase() &&
      (p.modalidad === 'Compra Directa' || p.modalidad === 'Compra Menor'),
  );
  const peerSum = peers.reduce((s, x) => s + (Number(x.monto) || 0), Number(proc.monto) || 0);
  if (
    peers.length >= 1 &&
    (proc.modalidad === 'Compra Directa' || proc.modalidad === 'Compra Menor') &&
    peerSum > maxThreshold
  ) {
    score += 25;
    weaknesses.push({
      ruleKey: 'SPLITTING',
      severity: 'Crítico',
      criterion: refClause(2, 'Ley 340-06, Art. 21, Párrafo I'),
      title: 'Indicio de Fraccionamiento de Contratación',
      condition: `Existen ${peers.length + 1} procesos en "${proc.centro}" bajo ${proc.modalidad} que acumulan ${formatMoney(peerSum)}, superando ${formatMoney(maxThreshold)}.`,
      cause: 'Segmentación de compras recurrentes sin consolidación en el plan anual.',
      effect: 'Elusión de controles y procedimientos competitivos de mayor rigor.',
      recommendation:
        'Consolidar requerimientos homogéneos y auditar trazabilidad de órdenes vinculadas.',
    });
  }

  if (!proc.pubDgcp || !proc.pubPortal) {
    score += 20;
    weaknesses.push({
      ruleKey: 'PUBLICITY',
      severity: 'Alto',
      criterion: refClause(0, 'Ley 340-06, Art. 3, Num. 1 y Literal a)'),
      title: 'Deficiencia de Difusión Pública Obligatoria',
      condition: `Difusión en Portal de Compras: ${proc.pubDgcp ? 'Sí' : 'No'} | Difusión en Portal de la Entidad: ${proc.pubPortal ? 'Sí' : 'No'}.`,
      cause: 'Omisión o retraso en la publicación en uno de los canales oficiales exigidos.',
      effect: 'Restricción de publicidad abierta y trazabilidad ciudadana.',
      recommendation:
        'Publicar íntegramente el expediente en el portal transaccional y en el portal de transparencia de la entidad.',
    });
  }

  let minDays = 0;
  if (proc.modalidad === 'Compra Menor') minDays = thresholds.daysMenor;
  else if (proc.modalidad === 'Comparación de Precios') minDays = thresholds.daysComparacion;
  else if (proc.modalidad === 'Licitación Pública') minDays = thresholds.daysLicitacion;

  const bDays = calcBusinessDays(proc.fechaPub, proc.fechaApe);
  if (bDays !== null && bDays < minDays) {
    score += 15;
    weaknesses.push({
      ruleKey: 'LEADTIME',
      severity: 'Alto',
      criterion: refClause(0, 'Ley 340-06, Art. 3, Num. 1 y Literal a) / Reglamento'),
      title: 'Plazo entre Publicación y Apertura Inferior al Mínimo',
      condition: `Entre ${proc.fechaPub} y ${proc.fechaApe} transcurrieron ${bDays} días hábiles, por debajo del mínimo de ${minDays} días hábiles para ${proc.modalidad}.`,
      cause: 'Programación acelerada del cronograma sin sustento de urgencia legal.',
      effect: 'Reducción del tiempo útil de preparación de propuestas por potenciales oferentes.',
      recommendation:
        'Ajustar los cronogramas de convocatoria a los días hábiles mínimos reglamentarios.',
    });
  }

  const ratio = proc.presupuesto > 0 ? proc.monto / proc.presupuesto : 0;
  const exact100 =
    Math.abs(ratio - 1) < 0.0001 &&
    ['Comparación de Precios', 'Licitación Pública'].includes(proc.modalidad);
  const singleBidder =
    Number(proc.oferentes) === 1 &&
    ['Comparación de Precios', 'Licitación Pública'].includes(proc.modalidad);
  const rubroMismatch = proc.rubroOk === false;

  if (exact100 || singleBidder || rubroMismatch) {
    score += (exact100 ? 15 : 0) + (singleBidder ? 12 : 0) + (rubroMismatch ? 18 : 0);
    const flags: string[] = [];
    if (exact100) flags.push('adjudicación exacta al 100.00% del presupuesto base');
    if (singleBidder) flags.push('oferente único (1) en modalidad competitiva');
    if (rubroMismatch) flags.push('incompatibilidad de rubro/actividad económica del proveedor');

    weaknesses.push({
      ruleKey: 'FORENSIC_AI',
      severity: rubroMismatch || exact100 ? 'Crítico' : 'Moderado',
      criterion: refClause(5, 'Ley 18-24, Art. 6, Literal c) / ISSAI 4000 / NOBACI'),
      title: 'Alerta Forense IA: Competencia, Precios o Compatibilidad de Rubro',
      condition: `En el proceso ${proc.codigo} (${proc.proveedor}, RNC ${proc.rnc}) se identificó: ${flags.join('; ')}.`,
      cause:
        'Posible rigidez en especificaciones técnicas, escasa convocatoria de proveedores o validación insuficiente del rubro.',
      effect: 'Elevado riesgo de sobreprecio, ausencia de competencia real o contratación fuera de objeto.',
      recommendation:
        'Practicar auditoría forense de estudio de mercado, cotizaciones comparables y registro del proveedor.',
    });
  }

  const ncfClean = (proc.ncf || '').trim().toUpperCase();
  const ncfBad = Boolean(ncfClean) && !ncfClean.startsWith('B15') && !ncfClean.startsWith('E45');
  const missingCcpc = !(proc.ccpc || '').trim();

  if (missingCcpc || ncfBad) {
    score += (missingCcpc ? 15 : 0) + (ncfBad ? 12 : 0);
    weaknesses.push({
      ruleKey: 'BUDGET_TAX',
      severity: missingCcpc ? 'Crítico' : 'Alto',
      criterion: refClause(3, 'Ley 340-06, Art. 32 / Control Presupuestario y Fiscal'),
      title: 'Debilidad de Certificación Presupuestaria o Comprobante Gubernamental',
      condition: `Certificación presupuestaria (CCPC): "${proc.ccpc || 'No registrada'}"; Comprobante NCF/e-CF: "${ncfClean || 'No registrado'}".`,
      cause:
        'Ausencia de validación previa de disponibilidad presupuestaria o comprobante fiscal no gubernamental.',
      effect:
        'Riesgo de compromiso sin crédito disponible o inconsistencia fiscal ante la administración tributaria.',
      recommendation:
        'Exigir certificación presupuestaria previa y comprobante gubernamental válido (B15 o e-CF E45).',
    });
  }

  const riskScore = Math.min(100, score);
  let riskLevel: RiskLevel = 'Bajo';
  if (riskScore >= 55 || weaknesses.some((w) => w.severity === 'Crítico')) riskLevel = 'Crítico';
  else if (riskScore >= 28 || weaknesses.some((w) => w.severity === 'Alto')) riskLevel = 'Alto';
  else if (riskScore > 0) riskLevel = 'Moderado';

  return {
    ...proc,
    riskScore,
    riskLevel,
    weaknesses,
  };
}

export function buildFormalFindings(
  auditedProcesses: AuditedProcess[],
  country: string,
): FormalFinding[] {
  const generated: FormalFinding[] = [];
  for (const proc of auditedProcesses) {
    proc.weaknesses.forEach((w, idx) => {
      generated.push({
        id: `${proc.codigo}-${w.ruleKey}-${idx}`,
        codigo: proc.codigo,
        proveedor: proc.proveedor,
        rnc: proc.rnc,
        country,
        severity: w.severity,
        title: w.title,
        condition: w.condition,
        criterion: w.criterion,
        cause: w.cause,
        effect: w.effect,
        recommendation: w.recommendation,
      });
    });
  }
  return generated;
}
