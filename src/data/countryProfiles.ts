import type { CountryProfile, WizardStepInfo } from '../types/audit';

export const COUNTRY_PROFILES: Record<string, CountryProfile> = {
  'República Dominicana': {
    country: 'República Dominicana',
    saiBody: 'Cámara de Cuentas / Contraloría General de la República / DGCP',
    defaultEntity: 'Instituto Nacional de formación Técnico Profesional (INFOTEP)',
    defaultTaxId: '401005803',
    currency: 'DOP',
    thresholds: {
      directa: 205000,
      menor: 1640000,
      comparacion: 6560000,
      daysMenor: 2,
      daysComparacion: 5,
      daysLicitacion: 30,
    },
    clauses: [
      {
        code: 'Ley 340-06, Art. 3, Num. 1 y Literal a)',
        title: 'Principio de Eficiencia, Eficacia y Publicidad',
        detail:
          'Difusión obligatoria en el Portal Transaccional DGCP y portales institucionales de la entidad.',
      },
      {
        code: 'Ley 340-06, Art. 16, Num. 1 al 5',
        title: 'Umbrales y Modalidades de Contratación Pública',
        detail:
          'Licitación Pública, Comparación de Precios, Compra Menor y Compra Directa según topes vigentes.',
      },
      {
        code: 'Ley 340-06, Art. 21, Párrafo I',
        title: 'Prohibición de Fraccionamiento de Compras',
        detail:
          'Prohíbe dividir contrataciones para evadir la modalidad competitiva o el umbral correspondiente.',
      },
      {
        code: 'Ley 340-06, Art. 32 y Decreto 416-23, Art. 28',
        title: 'Plan Anual (PACC) y Certificación de Fondos (CCPC)',
        detail:
          'Planificación en el PACC y disponibilidad presupuestaria previa indispensable antes de convocar.',
      },
      {
        code: 'Ley 10-07, Art. 14 y NOBACI / COSO (Num. 10-12)',
        title: 'Control Interno y Expediente Único del Proceso',
        detail:
          'Documentación íntegra, foliada y verificable para fiscalización interna y externa.',
      },
      {
        code: 'Ley 18-24, Art. 6, Literal c) / ISSAI 4000',
        title: 'Fiscalización Superior y Red Flags Forenses',
        detail:
          'Detección de adjudicaciones sin competencia, proveedores desactualizados o recién constituidos y fraccionamiento.',
      },
    ],
  },
  Chile: {
    country: 'Chile',
    saiBody: 'Contraloría General de la República de Chile (CGR) / ChileCompra',
    defaultEntity: 'Servicio Nacional de Capacitación y Empleo (SENCE)',
    defaultTaxId: '60909000-2',
    currency: 'CLP',
    thresholds: {
      directa: 1500000,
      menor: 12000000,
      comparacion: 45000000,
      daysMenor: 3,
      daysComparacion: 7,
      daysLicitacion: 20,
    },
    clauses: [
      {
        code: 'Ley N° 19.886, Art. 7, Inciso 1° y Literal a)',
        title: 'Licitación Pública como Regla General',
        detail: 'Exige licitación pública como procedimiento ordinario de contratación administrativa.',
      },
      {
        code: 'Ley N° 19.886, Art. 8, Literal g) y Reglamento',
        title: 'Trato Directo y Causalidad Acreditada',
        detail: 'Solo procede bajo causales taxativas y debidamente fundadas en resolución.',
      },
      {
        code: 'Ley N° 19.886, Art. 10 y Art. 24 (Certificación)',
        title: 'Principio de Estricta Sujeción a Bases y Disponibilidad',
        detail: 'Imposibilidad de alterar condiciones esenciales o comprometer sin disponibilidad presupuestaria.',
      },
      {
        code: 'Ley N° 10.336 (Orgánica CGR), Art. 25 y ISSAI 4000',
        title: 'Toma de Razón, Control de Legalidad y Red Flags',
        detail: 'Fiscalización de actos administrativos, plazos mínimos y competencia efectiva.',
      },
    ],
  },
  Colombia: {
    country: 'Colombia',
    saiBody: 'Contraloría General de la República (CGR) / Colombia Compra Eficiente (SECOP II)',
    defaultEntity: 'Servicio Nacional de Aprendizaje (SENA)',
    defaultTaxId: '899999034-1',
    currency: 'COP',
    thresholds: {
      directa: 28000000,
      menor: 280000000,
      comparacion: 850000000,
      daysMenor: 3,
      daysComparacion: 5,
      daysLicitacion: 15,
    },
    clauses: [
      {
        code: 'Ley 80 de 1993, Art. 24, Num. 1 y Literal a)',
        title: 'Principio de Transparencia y Licitación Pública',
        detail: 'Selección objetiva y publicidad integral en el sistema electrónico de contratación pública.',
      },
      {
        code: 'Ley 1150 de 2007, Art. 2, Num. 2, Literal b)',
        title: 'Selección Abreviada de Menor Cuantía',
        detail: 'Aplicación sujeta a topes presupuestales anuales de la entidad estatal.',
      },
      {
        code: 'Ley 80 de 1993, Art. 25, Num. 6 y Ley 42 de 1993',
        title: 'Disponibilidad Presupuestal (CDP) y Control Fiscal',
        detail: 'Exigencia de certificado de disponibilidad previo y vigilancia de gestión fiscal.',
      },
    ],
  },
  Perú: {
    country: 'Perú',
    saiBody: 'Contraloría General de la República del Perú (CGR) / SEACE',
    defaultEntity: 'Servicio Nacional de Adiestramiento en Trabajo Industrial (SENATI)',
    defaultTaxId: '20131376503',
    currency: 'PEN',
    thresholds: {
      directa: 41200,
      menor: 400000,
      comparacion: 1800000,
      daysMenor: 3,
      daysComparacion: 5,
      daysLicitacion: 22,
    },
    clauses: [
      {
        code: 'Ley General de Contrataciones Públicas, Art. 4, Literal a)',
        title: 'Principio de Libertad de Concurrencia y Publicidad',
        detail: 'Prohibición de restricciones innecesarias y difusión oportuna en SEACE.',
      },
      {
        code: 'Ley General de Contrataciones Públicas, Art. 19 y Num. 21.1',
        title: 'Certificación de Crédito Presupuestario y Fraccionamiento',
        detail: 'Prohibición de fraccionar contrataciones y obligación de certificación presupuestal previa.',
      },
      {
        code: 'Ley N° 27785 (Ley Orgánica del SNC), Art. 15 e ISSAI 4000',
        title: 'Control Gubernamental y Detección de Riesgos',
        detail: 'Evaluación de integridad, plazos de convocatoria y trazabilidad documental.',
      },
    ],
  },
  México: {
    country: 'México',
    saiBody: 'Auditoría Superior de la Federación (ASF) / CompraNet',
    defaultEntity: 'Secretaría de Educación / Centro de Capacitación Técnica',
    defaultTaxId: 'SEP210901AAA',
    currency: 'MXN',
    thresholds: {
      directa: 300000,
      menor: 1800000,
      comparacion: 6000000,
      daysMenor: 3,
      daysComparacion: 6,
      daysLicitacion: 15,
    },
    clauses: [
      {
        code: 'LAASSP, Art. 26, Párrafo Primero y Fracción I',
        title: 'Licitación Pública como Procedimiento Ordinario',
        detail: 'Garantiza mejores condiciones de precio, calidad, financiamiento y oportunidad.',
      },
      {
        code: 'LAASSP, Art. 41 y Art. 42 (Excepciones y Fraccionamiento)',
        title: 'Prohibición de Fraccionar para Evadir Licitación',
        detail: 'Control estricto sobre adjudicaciones directas e invitaciones a cuando menos tres personas.',
      },
      {
        code: 'Ley de Fiscalización y Rendición de Cuentas, Art. 17',
        title: 'Fiscalización Superior y Control Presupuestario',
        detail: 'Verificación de suficiencia presupuestaria y expediente de contratación.',
      },
    ],
  },
  España: {
    country: 'España',
    saiBody: 'Tribunal de Cuentas / PLACSP',
    defaultEntity: 'Servicio Público de Empleo y Formación Técnica',
    defaultTaxId: 'Q2819001A',
    currency: 'EUR',
    thresholds: {
      directa: 15000,
      menor: 40000,
      comparacion: 143000,
      daysMenor: 2,
      daysComparacion: 5,
      daysLicitacion: 15,
    },
    clauses: [
      {
        code: 'Ley 9/2017 (LCSP), Art. 1, Apartado 1 y Art. 116',
        title: 'Transparencia, Proporcionalidad y Expediente de Contratación',
        detail: 'Justificación de necesidad, presupuesto base de licitación y retención de crédito.',
      },
      {
        code: 'Ley 9/2017 (LCSP), Art. 99, Apartado 2',
        title: 'Prohibición de Fraccionamiento Fraudulento del Objeto',
        detail: 'Impide dividir el contrato para eludir los requisitos de publicidad o procedimiento.',
      },
      {
        code: 'Ley Orgánica 2/1982 del Tribunal de Cuentas, Art. 2 e ISSAI 4000',
        title: 'Fiscalización Externa y Control de Legalidad',
        detail: 'Auditoría de regularidad contable, plazos de licitación y adjudicación.',
      },
    ],
  },
};

export const WIZARD_STEPS: WizardStepInfo[] = [
  {
    step: 1,
    shortLabel: 'Entidad Oficial',
    title: 'Paso 1: Seleccione la Entidad Pública Real (Iniciando con INFOTEP)',
    desc: 'Busque y elija INFOTEP u otra de las instituciones públicas oficiales registradas en Datos Abiertos DGCP, o configure una jurisdicción internacional.',
    actionLabel: 'Investigar INFOTEP en Vivo',
  },
  {
    step: 2,
    shortLabel: 'Tipo de Auditoría',
    title: 'Paso 2: Seleccione el Tipo de Auditoría Full a Ejecutar',
    desc: 'Elija entre Auditoría Forense Integral, Cumplimiento Normativo, Financiera/PACC, Desempeño (ISSAI 3000), Integridad OCDS o Control Interno NOBACI.',
    actionLabel: 'Consultar Leyes con IA',
  },
  {
    step: 3,
    shortLabel: 'Extracción Real + IA',
    title: 'Paso 3: Descarga Oficial DGCP + Investigación Forense IA',
    desc: 'Extraiga expedientes, contratos y RNC de proveedores reales desde Datos Abiertos DGCP y ejecute la investigación forense con Google Search Grounding.',
    actionLabel: 'Ejecutar Todo con IA',
  },
  {
    step: 4,
    shortLabel: 'Matriz y Fuentes',
    title: 'Paso 4: Inspeccione la Matriz Real y Enlaces Oficiales',
    desc: 'Revise cada expediente real con su puntaje de riesgo, estado RPE del proveedor y enlace directo al Portal Transaccional DGCP.',
    actionLabel: 'Ir a Matriz en Línea',
  },
  {
    step: 5,
    shortLabel: 'Hallazgos Formales',
    title: 'Paso 5: Valide los Hallazgos Formales ISSAI',
    desc: 'Analice cada hallazgo real (Condición, Criterio, Causa, Efecto y Recomendación) respaldado por datos oficiales y fuentes web verificadas.',
    actionLabel: 'Ver Hallazgos Formales',
  },
  {
    step: 6,
    shortLabel: 'Informe y ZIP',
    title: 'Paso 6: Emita el Informe Ejecutivo y Descargue el Expediente .ZIP',
    desc: 'Exporte el informe consolidado con citas oficiales, CSV/JSON o el paquete completo de producción.',
    actionLabel: 'Abrir Informe Final',
  },
];
