export type RiskLevel = 'Crítico' | 'Alto' | 'Moderado' | 'Bajo';

export type ProcurementModality =
  | 'Compra Directa'
  | 'Compra Menor'
  | 'Comparación de Precios'
  | 'Licitación Pública';

export type AuditTypeId =
  | 'forense_integral'
  | 'cumplimiento_normativo'
  | 'financiera_presupuestaria'
  | 'desempeno_eficiencia'
  | 'ti_datos_ocds'
  | 'control_interno_nobaci';

export interface AuditTypeDefinition {
  id: AuditTypeId;
  name: string;
  shortName: string;
  normativeFramework: string;
  description: string;
  focusAreas: string[];
}

export type MainViewTab =
  | 'workstation'
  | 'matrix'
  | 'report'
  | 'history'
  | 'drive'
  | 'infrastructure';

export interface NormativeClause {
  code: string;
  title: string;
  detail: string;
}

export interface CountryThresholds {
  directa: number;
  menor: number;
  comparacion: number;
  daysMenor: number;
  daysComparacion: number;
  daysLicitacion: number;
}

export interface CountryProfile {
  country: string;
  saiBody: string;
  defaultEntity: string;
  defaultTaxId: string;
  currency: string;
  thresholds: CountryThresholds;
  clauses: NormativeClause[];
}

export type ProcessDataOrigin =
  | 'DGCP_LIVE'
  | 'OCDS_LIVE'
  | 'UPLOADED_FILE'
  | 'MANUAL_ENTRY';

export interface ProcurementProcess {
  codigo: string;
  modalidad: ProcurementModality;
  centro: string;
  objeto: string;
  presupuesto: number;
  monto: number;
  oferentes: number;
  fechaPub: string;
  fechaApe: string;
  ncf: string;
  rnc: string;
  proveedor: string;
  ccpc: string;
  pubDgcp: boolean;
  pubPortal: boolean;
  rubroOk: boolean;
  sourceUrl?: string;
  contractUrl?: string;
  contractCode?: string;
  supplierStatus?: string;
  supplierCreatedAt?: string;
  plannedPacc?: boolean;
  noPaccJustification?: string;
  exceptionType?: string;
  processStatus?: string;
  dataOrigin?: ProcessDataOrigin;
}

export interface AuditWeakness {
  ruleKey:
    | 'THRESHOLD'
    | 'SPLITTING'
    | 'PUBLICITY'
    | 'LEADTIME'
    | 'FORENSIC_AI'
    | 'BUDGET_TAX'
    | 'PLANNING_PACC'
    | 'SUPPLIER_FORENSIC';
  severity: RiskLevel;
  criterion: string;
  title: string;
  condition: string;
  cause: string;
  effect: string;
  recommendation: string;
}

export interface AuditedProcess extends ProcurementProcess {
  riskScore: number;
  riskLevel: RiskLevel;
  weaknesses: AuditWeakness[];
}

export interface FormalFinding {
  id: string;
  codigo: string;
  proveedor: string;
  rnc: string;
  country: string;
  severity: RiskLevel;
  title: string;
  condition: string;
  criterion: string;
  cause: string;
  effect: string;
  recommendation: string;
  sourceUrl?: string;
  contractUrl?: string;
}

export interface GroundedSource {
  title: string;
  uri: string;
}

export interface ForensicInvestigationReport {
  auditType: AuditTypeId;
  auditTypeLabel: string;
  entityName: string;
  entityTaxId: string;
  country: string;
  periodStart: number;
  periodEnd: number;
  markdownAnalysis: string;
  sources: GroundedSource[];
  investigatedAt: string;
  model: string;
}

export interface DgcpEntityOption {
  unitCode: number;
  name: string;
  acronym: string;
  type: string;
  status: string;
  chapterCode?: string;
}

export interface AuditSnapshot {
  id: string;
  name: string;
  savedAt: string;
  country: string;
  saiBody: string;
  entityName: string;
  entityTaxId: string;
  unitCode?: number;
  auditType?: AuditTypeId;
  periodStart: number;
  periodEnd: number;
  processesCount: number;
  findingsCount: number;
  highRiskCount: number;
  totalAmount: number;
  clauses: NormativeClause[];
  thresholds: CountryThresholds;
  processes: AuditedProcess[];
  findings: FormalFinding[];
  aiSynthesis: string;
  priorityActions: string[];
  forensicInvestigation?: ForensicInvestigationReport | null;
}

export interface YearlySummaryRow {
  year: number;
  processesCount: number;
  totalAmount: number;
  criticalOrHighCount: number;
  findingsCount: number;
}

export interface WizardStepInfo {
  step: number;
  shortLabel: string;
  title: string;
  desc: string;
  actionLabel: string;
}

export type CloudAuditStatus = 'draft' | 'published' | 'archived';

export interface CloudAuditRecord {
  id: string;
  ownerId: string;
  name: string;
  country: string;
  saiBody: string;
  entityName: string;
  entityTaxId: string;
  unitCode?: number;
  auditType: AuditTypeId;
  periodStart: number;
  periodEnd: number;
  processesCount: number;
  findingsCount: number;
  highRiskCount: number;
  totalAmount: number;
  aiSynthesis: string;
  priorityActions: string[];
  clauses: NormativeClause[];
  thresholds: CountryThresholds;
  processes: AuditedProcess[];
  findings: FormalFinding[];
  forensicInvestigation?: ForensicInvestigationReport | null;
  status: CloudAuditStatus;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface DriveSyncLogRecord {
  id: string;
  ownerId: string;
  auditId?: string;
  fileName: string;
  driveFileId: string;
  mimeType: string;
  webViewLink: string;
  entityName: string;
  createdAtIso: string;
}

