import type {
  AuditedProcess,
  AuditTypeId,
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
  const a = new Date(`${dStart.slice(0, 10)}T00:00:00`);
  const b = new Date(`${dEnd.slice(0, 10)}T00:00:00`);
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
  if (s.includes('direct') || s.includes('debajo del umbral') || s.includes('umbral')) {
    return 'Compra Directa';
  }
  if (s.includes('menor')) return 'Compra Menor';
  if (s.includes('compar')) return 'Comparación de Precios';
  if (s.includes('licit') || s.includes('open') || s.includes('pública') || s.includes('publica')) {
    return 'Licitación Pública';
  }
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
    const presupuesto = toNum(getCol(['presupuesto', 'base', 'estimado'], 4)) || monto;

    out.push({
      codigo: getCol(['codigo', 'proceso', 'id'], 0) || `EXP-${i}`,
      modalidad: normalizeModality(getCol(['modalidad', 'tipo'], 1)),
      objeto: getCol(['objeto', 'descripcion', 'titulo'], 2) || 'Contratación pública',
      centro: getCol(['centro', 'regional', 'unidad', 'area'], 3) || fallbackEntity,
      presupuesto,
      monto,
      fechaPub: (getCol(['pub', 'convocatoria'], 6) || '').substring(0, 10),
      fechaApe: (getCol(['ape', 'apertura'], 7) || '').substring(0, 10),
      oferentes: parseInt(getCol(['oferentes', 'participantes'], 8), 10) || 1,
      ncf: getCol(['ncf', 'ecf'], 9),
      ccpc: getCol(['ccpc', 'cert'], 10),
      pubDgcp: toBool(getCol(['dgcp', 'compras'], 11), true),
      pubPortal: toBool(getCol(['portal', 'entidad', 'transparencia'], 12), true),
      rnc: getCol(['rnc', 'nit', 'ruc'], 13) || 'N/A',
      proveedor: getCol(['proveedor', 'razon'], 14) || 'Proveedor',
      rubroOk: toBool(getCol(['rubro', 'afinidad'], 15), true),
      dataOrigin: 'UPLOADED_FILE',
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

  const monto = Number(
    awardVal.amount ?? rawRecord.valor_contratado ?? rawRecord.monto ?? rawRecord.monto_adjudicado ?? 0,
  );
  const presupuesto = Number(
    tenderVal.amount ?? rawRecord.monto_estimado ?? rawRecord.presupuesto ?? rawRecord.presupuesto_base ?? monto,
  );

  return {
    codigo: String(
      rawRecord.codigo_proceso || rawRecord.codigo || rawRecord.ocid || tender.id || `PROC-${idx + 1}`,
    ),
    modalidad: normalizeModality(
      String(rawRecord.modalidad || tender.procurementMethodDetails || tender.procurementMethod || 'Compra Menor'),
    ),
    centro: String(rawRecord.area_requiriente || rawRecord.centro || rawRecord.unidad_compra || fallbackEntity),
    objeto: String(rawRecord.titulo || rawRecord.objeto || rawRecord.descripcion || tender.title || 'Proceso auditado'),
    presupuesto,
    monto,
    oferentes: Number(rawRecord.oferentes ?? tender.numberOfTenderers ?? 1),
    fechaPub: String(rawRecord.fecha_publicacion || rawRecord.fechaPub || '').substring(0, 10),
    fechaApe: String(
      rawRecord.fecha_apertura_ofertas || rawRecord.fecha_apertura || rawRecord.fechaApe || '',
    ).substring(0, 10),
    ncf: String(rawRecord.ncf || ''),
    rnc: String(rawRecord.rnc || supplier.id || 'N/A'),
    proveedor: String(rawRecord.razon_social || rawRecord.proveedor || supplier.name || 'No adjudicado / Pendiente'),
    ccpc: String(rawRecord.ccpc || ''),
    pubDgcp: rawRecord.pubDgcp !== false,
    pubPortal: rawRecord.pubPortal !== false,
    rubroOk: rawRecord.rubroOk !== false,
    sourceUrl: typeof rawRecord.url === 'string' ? rawRecord.url : undefined,
    dataOrigin: 'UPLOADED_FILE',
  };
}

function daysBetweenDates(d1: string, d2: string): number | null {
  const a = new Date(d1);
  const b = new Date(d2);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

function weightFactor(auditType: AuditTypeId, rule: AuditWeakness['ruleKey']): number {
  switch (auditType) {
    case 'cumplimiento_normativo':
      if (rule === 'THRESHOLD' || rule === 'LEADTIME' || rule === 'PUBLICITY') return 1.25;
      return 0.9;
    case 'financiera_presupuestaria':
      if (rule === 'PLANNING_PACC' || rule === 'BUDGET_TAX' || rule === 'SPLITTING') return 1.25;
      return 0.95;
    case 'desempeno_eficiencia':
      if (rule === 'FORENSIC_AI' || rule === 'LEADTIME') return 1.2;
      return 0.85;
    case 'ti_datos_ocds':
      if (rule === 'PUBLICITY' || rule === 'BUDGET_TAX') return 1.25;
      return 0.9;
    case 'control_interno_nobaci':
      if (rule === 'PLANNING_PACC' || rule === 'SUPPLIER_FORENSIC' || rule === 'PUBLICITY') return 1.25;
      return 0.95;
    case 'forense_integral':
    default:
      return 1;
  }
}

export function auditSingleProcess(
  proc: ProcurementProcess,
  allProcs: ProcurementProcess[],
  thresholds: CountryThresholds,
  clauses: NormativeClause[],
  auditType: AuditTypeId = 'forense_integral',
): AuditedProcess {
  const refClause = (idx: number, fallback: string): string =>
    clauses[idx]?.code ? clauses[idx].code : fallback;

  const weaknesses: AuditWeakness[] = [];
  let score = 0;

  const addPoints = (pts: number, rule: AuditWeakness['ruleKey']) => {
    score += Math.round(pts * weightFactor(auditType, rule));
  };

  let maxThreshold = Infinity;
  if (proc.modalidad === 'Compra Directa') maxThreshold = thresholds.directa;
  else if (proc.modalidad === 'Compra Menor') maxThreshold = thresholds.menor;
  else if (proc.modalidad === 'Comparación de Precios') maxThreshold = thresholds.comparacion;

  const evalAmount = Math.max(Number(proc.monto) || 0, Number(proc.presupuesto) || 0);
  if (evalAmount > maxThreshold && maxThreshold < Infinity) {
    addPoints(30, 'THRESHOLD');
    weaknesses.push({
      ruleKey: 'THRESHOLD',
      severity: 'Crítico',
      criterion: refClause(1, 'Ley 340-06, Art. 16, Num. 1 al 5'),
      title: `Exceso de Umbral en ${proc.modalidad}`,
      condition: `El monto (${formatMoney(evalAmount)}) excede el umbral vigente de ${formatMoney(maxThreshold)} para ${proc.modalidad}.`,
      cause: 'Selección de modalidad simplificada por encima del tope legal aplicable.',
      effect: 'Riesgo de nulidad del procedimiento y restricción de la competencia pública.',
      recommendation:
        'Aplicar la modalidad competitiva superior correspondiente al monto presupuestado o contratado.',
    });
  }

  // Real multi-process splitting: check same supplier RNC OR same centro under simplified modalities in same year
  const procYear = (proc.fechaPub || '').slice(0, 4);
  const rncClean = (proc.rnc || '').trim();
  const hasRealSupplier = Boolean(rncClean && rncClean !== 'N/A' && rncClean !== 'Pendiente');
  const peers = allProcs.filter((p) => {
    if (p.codigo === proc.codigo) return false;
    if (procYear && (p.fechaPub || '').slice(0, 4) !== procYear) return false;
    const isSmallMod = p.modalidad === 'Compra Directa' || p.modalidad === 'Compra Menor';
    if (!isSmallMod) return false;
    if (hasRealSupplier && (p.rnc || '').trim() === rncClean) return true;
    return (p.centro || '').toLowerCase() === (proc.centro || '').toLowerCase();
  });

  const peerSum = peers.reduce(
    (s, x) => s + (Number(x.monto) || Number(x.presupuesto) || 0),
    evalAmount,
  );
  if (
    peers.length >= 1 &&
    (proc.modalidad === 'Compra Directa' || proc.modalidad === 'Compra Menor') &&
    peerSum > maxThreshold &&
    maxThreshold < Infinity
  ) {
    addPoints(24, 'SPLITTING');
    weaknesses.push({
      ruleKey: 'SPLITTING',
      severity: 'Crítico',
      criterion: refClause(2, 'Ley 340-06, Art. 21, Párrafo I'),
      title: 'Indicio Real de Fraccionamiento / Concentración Acumulada',
      condition: `Se verifican ${peers.length + 1} procesos en ${procYear || 'el periodo'} (${hasRealSupplier ? `mismo proveedor RNC ${rncClean}` : `área "${proc.centro}"`}) bajo ${proc.modalidad} que acumulan ${formatMoney(peerSum)}, superando ${formatMoney(maxThreshold)}.`,
      cause: 'Fragmentación de contrataciones periódicas o concentración repetitiva en un mismo proveedor/área.',
      effect: 'Elusión del umbral competitivo correspondiente y pérdida de economías de escala.',
      recommendation:
        'Consolidar las necesidades recurrentes en el Plan Anual (PACC) bajo procedimiento competitivo.',
    });
  }

  // Real DGCP Planning (PACC) check
  if (proc.plannedPacc === false) {
    addPoints(18, 'PLANNING_PACC');
    const justif = (proc.noPaccJustification || '').trim();
    const weakJustif = !justif || justif === 'N/A' || justif.length < 10;
    weaknesses.push({
      ruleKey: 'PLANNING_PACC',
      severity: weakJustif ? 'Alto' : 'Moderado',
      criterion: refClause(3, 'Ley 340-06, Art. 32 / Decreto 416-23, Art. 28 (PACC)'),
      title: 'Adquisición Ejecutada Fuera del Plan Anual de Compras (No PACC)',
      condition: `El expediente ${proc.codigo} reporta adquisicion_planeada = "No" en Datos Abiertos DGCP${justif ? ` (Justificación registrada: "${justif}")` : ''}.`,
      cause: 'Requerimiento no programado oportunamente en el Plan Anual de Compras y Contrataciones.',
      effect: 'Debilita el control presupuestario preventivo y favorece compras de urgencia o fraccionadas.',
      recommendation:
        'Exigir justificación técnica documentada de imprevisibilidad e incorporar proyecciones al PACC.',
    });
  }

  // Real Supplier Registry / Incorporation Date Forensic Check
  const supStatus = (proc.supplierStatus || '').trim();
  const isSupplierInactive =
    Boolean(supStatus) &&
    !/^activo$/i.test(supStatus);
  const daysSinceCreation =
    proc.supplierCreatedAt && proc.fechaPub
      ? daysBetweenDates(proc.supplierCreatedAt.slice(0, 10), proc.fechaPub.slice(0, 10))
      : null;
  const isNewCompany = daysSinceCreation !== null && daysSinceCreation >= 0 && daysSinceCreation < 180;

  if (isSupplierInactive || isNewCompany) {
    addPoints(isSupplierInactive ? 26 : 18, 'SUPPLIER_FORENSIC');
    const supFlags: string[] = [];
    if (isSupplierInactive) {
      supFlags.push(`estado RPE oficial "${supStatus}" (no Activo)`);
    }
    if (isNewCompany && daysSinceCreation !== null) {
      supFlags.push(`empresa constituida apenas ${daysSinceCreation} días antes de la convocatoria`);
    }
    weaknesses.push({
      ruleKey: 'SUPPLIER_FORENSIC',
      severity: isSupplierInactive ? 'Crítico' : 'Alto',
      criterion: refClause(5, 'Ley 340-06, Art. 8 / Reglamento RPE / ISSAI 4000'),
      title: 'Alerta Forense en Registro Oficial del Proveedor (RPE / RNC)',
      condition: `El proveedor adjudicado "${proc.proveedor}" (RNC ${proc.rnc}) registra: ${supFlags.join(' y ')}.`,
      cause: 'Adjudicación sin verificación actualizada de vigencia RPE o contratación con proveedor recién constituido.',
      effect: 'Riesgo de inhabilidad legal del contratista, empresa de carpeta o invalidez contractual.',
      recommendation:
        'Verificar vigencia de RPE, beneficiario final, historial tributario y capacidad técnica real antes de adjudicar.',
    });
  }

  // Publicity & Digital Integrity
  if (!proc.pubDgcp || !proc.pubPortal) {
    addPoints(18, 'PUBLICITY');
    weaknesses.push({
      ruleKey: 'PUBLICITY',
      severity: 'Alto',
      criterion: refClause(0, 'Ley 340-06, Art. 3, Num. 1 y Literal a)'),
      title: 'Brecha de Difusión Pública o Trazabilidad Portal',
      condition: `Difusión en Portal Transaccional DGCP: ${proc.pubDgcp ? 'Sí' : 'No'} | Portal / Contrato vinculado: ${proc.pubPortal ? 'Sí' : 'No'}.`,
      cause: 'Publicación incompleta o ausencia de vínculo público de contrato/transparencia.',
      effect: 'Limitación de la trazabilidad ciudadana y auditoría abierta (estándar OCDS).',
      recommendation:
        'Publicar expediente completo, acta de adjudicación y contrato suscrito en el Portal Transaccional y portal institucional.',
    });
  }

  // Statutory Lead Time (Business Days)
  let minDays = 0;
  if (proc.modalidad === 'Compra Menor') minDays = thresholds.daysMenor;
  else if (proc.modalidad === 'Comparación de Precios') minDays = thresholds.daysComparacion;
  else if (proc.modalidad === 'Licitación Pública') minDays = thresholds.daysLicitacion;

  const bDays = calcBusinessDays(proc.fechaPub, proc.fechaApe);
  if (bDays !== null && bDays >= 0 && bDays < minDays) {
    addPoints(16, 'LEADTIME');
    weaknesses.push({
      ruleKey: 'LEADTIME',
      severity: 'Alto',
      criterion: refClause(0, 'Ley 340-06, Art. 3 / Reglamento de Plazos'),
      title: 'Plazo entre Publicación y Apertura Inferior al Mínimo Legal',
      condition: `Entre ${proc.fechaPub} y ${proc.fechaApe} mediaron ${bDays} días hábiles, por debajo del mínimo de ${minDays} días hábiles para ${proc.modalidad}.`,
      cause: 'Cronograma comprimido en el pliego de condiciones o convocatoria.',
      effect: 'Reduce la concurrencia efectiva y limita la preparación de ofertas competitivas.',
      recommendation:
        'Adecuar los plazos de convocatoria a los días hábiles mínimos exigidos por el reglamento.',
    });
  }

  // Price Deviation, Exception, Single Bidder, or Rubro Mismatch
  const ratio = proc.presupuesto > 0 && proc.monto > 0 ? proc.monto / proc.presupuesto : 0;
  const overBudget = ratio > 1.05;
  const exact100 =
    proc.monto > 0 &&
    Math.abs(ratio - 1) < 0.0001 &&
    ['Comparación de Precios', 'Licitación Pública'].includes(proc.modalidad);
  const singleBidder =
    Number(proc.oferentes) === 1 &&
    ['Comparación de Precios', 'Licitación Pública'].includes(proc.modalidad);
  const isException =
    Boolean(proc.exceptionType) &&
    !/proceso ordinario/i.test(proc.exceptionType || '');
  const rubroMismatch = proc.rubroOk === false;

  if (overBudget || exact100 || singleBidder || isException || rubroMismatch) {
    addPoints(
      (overBudget ? 22 : 0) + (exact100 ? 15 : 0) + (singleBidder ? 12 : 0) + (isException ? 14 : 0) + (rubroMismatch ? 18 : 0),
      'FORENSIC_AI',
    );
    const flags: string[] = [];
    if (overBudget) {
      flags.push(`valor contratado (${formatMoney(proc.monto)}) supera en >5% al estimado (${formatMoney(proc.presupuesto)})`);
    }
    if (exact100) flags.push('adjudicación exacta al 100.00% del presupuesto base');
    if (singleBidder) flags.push('oferente/notificación única en modalidad competitiva');
    if (isException) flags.push(`procedimiento tramitado vía excepción ("${proc.exceptionType}")`);
    if (rubroMismatch) flags.push('incompatibilidad de rubro del proveedor');

    weaknesses.push({
      ruleKey: 'FORENSIC_AI',
      severity: overBudget || rubroMismatch || exact100 ? 'Crítico' : 'Moderado',
      criterion: refClause(5, 'Ley 18-24, Art. 6, Literal c) / ISSAI 4000 / NOBACI'),
      title: 'Alerta Forense: Precios, Excepción o Competencia',
      condition: `En el expediente ${proc.codigo} (${proc.proveedor}) se verificó: ${flags.join('; ')}.`,
      cause: 'Desviación económica, uso de causales de excepción o baja participación de oferentes.',
      effect: 'Riesgo de sobreprecio, direccionamiento o pérdida de competencia económica.',
      recommendation:
        'Auditar estudio de mercado previo, resolución motivada de excepción y cuadro comparativo de ofertas.',
    });
  }

  // Budget / NCF check ONLY when manual/uploaded data specifies invalid NCF or explicitly lacks CCPC
  const isLiveOpenData = proc.dataOrigin === 'DGCP_LIVE' || proc.dataOrigin === 'OCDS_LIVE';
  const ncfClean = (proc.ncf || '').trim().toUpperCase();
  const ncfBad = Boolean(ncfClean) && !ncfClean.startsWith('B15') && !ncfClean.startsWith('E45');
  const missingCcpc = !isLiveOpenData && !(proc.ccpc || '').trim();

  if (missingCcpc || ncfBad) {
    addPoints((missingCcpc ? 15 : 0) + (ncfBad ? 12 : 0), 'BUDGET_TAX');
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
        sourceUrl: proc.sourceUrl,
        contractUrl: proc.contractUrl,
      });
    });
  }
  return generated;
}
