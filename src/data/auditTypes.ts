import type { AuditTypeDefinition, AuditTypeId } from '../types/audit';

export const AUDIT_TYPES: Record<AuditTypeId, AuditTypeDefinition> = {
  forense_integral: {
    id: 'forense_integral',
    name: 'Auditoría Forense Integral y Antifraude',
    shortName: 'Forense Integral',
    normativeFramework: 'ISSAI 4000 / Ley 340-06 / Ley 18-24',
    description:
      'Investigación profunda de red flags de fraude: fraccionamiento entre procesos, proveedores inactivos o recién constituidos, colusión, oferente único y adjudicaciones sin competencia.',
    focusAreas: [
      'Fraccionamiento por proveedor y centro de costo',
      'Proveedores desactualizados, suspendidos o de reciente creación',
      'Excepciones, oferente único y sobreprecios',
      'Búsqueda IA en Cámara de Cuentas y DGCP',
    ],
  },
  cumplimiento_normativo: {
    id: 'cumplimiento_normativo',
    name: 'Auditoría de Cumplimiento Normativo y Legalidad',
    shortName: 'Cumplimiento Normativo',
    normativeFramework: 'Ley 340-06 / Decreto 416-23 / ISSAI 4000',
    description:
      'Verificación estricta del apego a umbrales legales, plazos hábiles mínimos entre publicación y apertura, difusión dual obligatoria y causales de excepción.',
    focusAreas: [
      'Respeto estricto de umbrales por modalidad',
      'Plazos hábiles reglamentarios de convocatoria',
      'Difusión en Portal Transaccional y transparencia',
      'Soporte de resolución y excepcionalidad',
    ],
  },
  financiera_presupuestaria: {
    id: 'financiera_presupuestaria',
    name: 'Auditoría Financiera, Presupuestaria y de Precios',
    shortName: 'Financiera y PACC',
    normativeFramework: 'ISSAI 2000 / Ley 340-06 Art. 32 / PACC',
    description:
      'Control de desviación entre monto estimado y valor contratado, compras ejecutadas fuera del Plan Anual (PACC), concentración de gasto y disponibilidad presupuestaria.',
    focusAreas: [
      'Desviaciones monto contratado vs presupuesto base',
      'Adquisiciones no planificadas fuera de PACC',
      'Concentración financiera por RNC proveedor',
      'Certificación CCPC y comprobantes fiscales',
    ],
  },
  desempeno_eficiencia: {
    id: 'desempeno_eficiencia',
    name: 'Auditoría de Desempeño, Eficacia y Valor por Dinero',
    shortName: 'Desempeño (ISSAI 3000)',
    normativeFramework: 'ISSAI 3000 / Eficiencia, Eficacia y Economía',
    description:
      'Evaluación de concurrencia efectiva de oferentes, capacidad de ahorro respecto al presupuesto estimado y eficiencia en tiempos del ciclo contractual.',
    focusAreas: [
      'Nivel de competencia y proveedores notificados',
      'Economía obtenida en adjudicaciones',
      'Tiempos de evaluación y apertura',
      'Participación competitiva real',
    ],
  },
  ti_datos_ocds: {
    id: 'ti_datos_ocds',
    name: 'Auditoría de Integridad Digital y Datos Abiertos OCDS',
    shortName: 'Integridad OCDS',
    normativeFramework: 'Estándar OCDS 1.1 / Transparencia Activa',
    description:
      'Auditoría técnica de trazabilidad digital en portales oficiales: consistencia cronológica, vinculación proceso-contrato, NCF/RNC válidos y completitud de metadatos.',
    focusAreas: [
      'Vinculación verificable proceso ↔ contrato',
      'Consistencia de fechas y metadatos OCDS',
      'Validación de identificadores fiscales RNC/RPE',
      'Enlaces públicos de expediente único',
    ],
  },
  control_interno_nobaci: {
    id: 'control_interno_nobaci',
    name: 'Evaluación de Control Interno Gubernamental',
    shortName: 'Control Interno NOBACI',
    normativeFramework: 'Ley 10-07 / NOBACI / Marco COSO',
    description:
      'Diagnóstico del ambiente de control institucional, planificación previa, segregación documental, justificación de excepciones y trazabilidad para fiscalización.',
    focusAreas: [
      'Planificación anual PACC y justificaciones',
      'Ambiente de control y expediente único',
      'Validación de vigencia de proveedores (RPE)',
      'Supervisión de áreas requirentes',
    ],
  },
};

export const AUDIT_TYPE_LIST: AuditTypeDefinition[] = Object.values(AUDIT_TYPES);
