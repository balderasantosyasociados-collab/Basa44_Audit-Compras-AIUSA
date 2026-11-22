export type RiskLevel = 'Crítico' | 'Alto' | 'Moderado' | 'Bajo';

export type ProcurementModality =
  | 'Compra Directa'
  | 'Compra Menor'
  | 'Comparación de Precios'
  | 'Licitación Pública';

export type MainViewTab =
  | 'workstation'
  | 'matrix'
  | 'report'
  | 'history'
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
}

export interface AuditWeakness {
  ruleKey:
    | 'THRESHOLD'
    | 'SPLITTING'
    | 'PUBLICITY'
    | 'LEADTIME'
    | 'FORENSIC_AI'
    | 'BUDGET_TAX';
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
}

export interface AuditSnapshot {
  id: string;
  name: string;
  savedAt: string;
  country: string;
  saiBody: string;
  entityName: string;
  entityTaxId: string;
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
