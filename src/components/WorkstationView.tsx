import React, { useState } from 'react';
import {
  Bot,
  CalendarRange,
  ClipboardPaste,
  Compass,
  Database,
  FilePlus2,
  FileSpreadsheet,
  Globe2,
  Scale,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  CountryProfile,
  NormativeClause,
  ProcurementModality,
  ProcurementProcess,
} from '../types/audit';
import { COUNTRY_PROFILES, WIZARD_STEPS } from '../data/countryProfiles';

interface WorkstationViewProps {
  country: string;
  saiBody: string;
  entityName: string;
  entityTaxId: string;
  periodStart: number;
  periodEnd: number;
  clauses: NormativeClause[];
  lawLookupStatus: string;
  isLookingUpLaws: boolean;
  guideVisible: boolean;
  wizardStep: number;
  onToggleGuide: () => void;
  onSetWizardStep: (step: number) => void;
  onSelectCountry: (country: string) => void;
  onUpdateScope: (entityName: string, entityTaxId: string, country: string) => void;
  onLookupCountryLawsAI: (country: string) => void;
  onCreateFullMultiYearAudit: (params: {
    country: string;
    entityInput: string;
    entityRncInput: string;
    startYear: number;
    endYear: number;
    processesPerYear: number;
    autoArchivePrevious: boolean;
  }) => void;
  onLoadRealisticBatch: () => void;
  onIngestProcesses: (items: ProcurementProcess[], sourceLabel: string) => void;
  onExecuteAllAI: () => void;
  onNavigateTab: (tab: 'workstation' | 'matrix' | 'report' | 'history' | 'infrastructure') => void;
  parseFiles: (files: File[]) => void;
  parsePastedText: (raw: string) => void;
}

const INITIAL_MANUAL_FORM = {
  codigo: '',
  modalidad: 'Compra Directa' as ProcurementModality,
  centro: '',
  objeto: '',
  presupuesto: '',
  monto: '',
  oferentes: '1',
  fechaPub: '',
  fechaApe: '',
  ncf: '',
  rnc: '',
  proveedor: '',
  ccpc: '',
  pubDgcp: true,
  pubPortal: true,
  rubroOk: true,
};

const CURRENT_YEAR = new Date().getFullYear();

export const WorkstationView: React.FC<WorkstationViewProps> = ({
  country,
  saiBody,
  entityName,
  entityTaxId,
  periodStart,
  periodEnd,
  clauses,
  lawLookupStatus,
  isLookingUpLaws,
  guideVisible,
  wizardStep,
  onToggleGuide,
  onSetWizardStep,
  onSelectCountry,
  onUpdateScope,
  onLookupCountryLawsAI,
  onCreateFullMultiYearAudit,
  onLoadRealisticBatch,
  onIngestProcesses,
  onExecuteAllAI,
  onNavigateTab,
  parseFiles,
  parsePastedText,
}) => {
  const isBuiltIn = Boolean(COUNTRY_PROFILES[country]);
  const [selectVal, setSelectVal] = useState<string>(isBuiltIn ? country : 'CUSTOM');
  const [customCountry, setCustomCountry] = useState<string>(isBuiltIn ? '' : country);
  const [localEntity, setLocalEntity] = useState<string>(entityName);
  const [localTaxId, setLocalTaxId] = useState<string>(entityTaxId);

  // Multi-year generator state (1 to 20 years)
  const [genEntityInput, setGenEntityInput] = useState<string>(entityName);
  const [genRncInput, setGenRncInput] = useState<string>(entityTaxId);
  const [genStartYear, setGenStartYear] = useState<number>(periodStart);
  const [genEndYear, setGenEndYear] = useState<number>(periodEnd);
  const [genPerYear, setGenPerYear] = useState<number>(4);
  const [autoArchivePrev, setAutoArchivePrev] = useState<boolean>(true);

  const [pasteText, setPasteText] = useState<string>('');
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [manual, setManual] = useState(INITIAL_MANUAL_FORM);

  React.useEffect(() => {
    setLocalEntity(entityName);
    setLocalTaxId(entityTaxId);
    setGenEntityInput(entityName);
    setGenRncInput(entityTaxId);
  }, [entityName, entityTaxId]);

  React.useEffect(() => {
    setGenStartYear(periodStart);
    setGenEndYear(periodEnd);
  }, [periodStart, periodEnd]);

  React.useEffect(() => {
    if (COUNTRY_PROFILES[country]) {
      setSelectVal(country);
    } else {
      setSelectVal('CUSTOM');
      setCustomCountry(country);
    }
  }, [country]);

  const effectiveCountry =
    selectVal === 'CUSTOM' ? customCountry.trim() || 'País Seleccionado' : selectVal;
  const activeStep = WIZARD_STEPS[wizardStep - 1] || WIZARD_STEPS[0];

  const spanYears = Math.max(1, genEndYear - genStartYear + 1);
  const isPeriodValid = genEndYear >= genStartYear && spanYears <= 20;

  const applyYearPreset = (years: number) => {
    setGenEndYear(CURRENT_YEAR);
    setGenStartYear(CURRENT_YEAR - years + 1);
  };

  const handleWizardAction = () => {
    switch (wizardStep) {
      case 1:
        onLookupCountryLawsAI(effectiveCountry);
        break;
      case 2:
        onLoadRealisticBatch();
        break;
      case 3:
        onExecuteAllAI();
        break;
      case 4:
      case 5:
        onNavigateTab('matrix');
        break;
      case 6:
        onNavigateTab('report');
        break;
      default:
        break;
    }
  };

  const buildManualProcess = (): ProcurementProcess => ({
    codigo: manual.codigo.trim(),
    modalidad: manual.modalidad,
    centro: manual.centro.trim(),
    objeto: manual.objeto.trim(),
    presupuesto: parseFloat(manual.presupuesto) || 0,
    monto: parseFloat(manual.monto) || 0,
    oferentes: parseInt(manual.oferentes, 10) || 1,
    fechaPub: manual.fechaPub,
    fechaApe: manual.fechaApe,
    ncf: manual.ncf.trim(),
    rnc: manual.rnc.trim(),
    proveedor: manual.proveedor.trim(),
    ccpc: manual.ccpc.trim(),
    pubDgcp: manual.pubDgcp,
    pubPortal: manual.pubPortal,
    rubroOk: manual.rubroOk,
  });

  const handleManualSubmit = (e: React.FormEvent, runAiAfter: boolean) => {
    e.preventDefault();
    const item = buildManualProcess();
    if (!item.codigo || !item.centro || !item.objeto || !item.rnc || !item.proveedor) return;
    onIngestProcesses([item], `Expediente ${item.codigo}`);
    setManual(INITIAL_MANUAL_FORM);
    if (runAiAfter) {
      setTimeout(() => onExecuteAllAI(), 50);
    }
  };

  const handleFileDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length) parseFiles(files);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length) parseFiles(files);
    e.target.value = '';
  };

  const countryList: CountryProfile[] = Object.values(COUNTRY_PROFILES);

  return (
    <div className="space-y-6">
      {/* Create Complete Audit from Scratch (1 to 20 Years by Entity Name or RNC) */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-3">
            <CalendarRange className="w-5 h-5 text-sky-700 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Crear Auditoría Completa desde Cero (Periodo de 1 hasta 20 Años)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Indique el nombre o RNC/NIT de la entidad y el rango de años. El sistema genera, audita, redacta hallazgos y guarda snapshot automático.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start lg:self-auto">
            {[1, 5, 10, 15, 20].map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => applyYearPreset(yr)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  spanYears === yr && genEndYear === CURRENT_YEAR
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {yr} {yr === 1 ? 'año' : 'años'}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isPeriodValid) return;
            onCreateFullMultiYearAudit({
              country: effectiveCountry,
              entityInput: genEntityInput,
              entityRncInput: genRncInput,
              startYear: genStartYear,
              endYear: genEndYear,
              processesPerYear: genPerYear,
              autoArchivePrevious: autoArchivePrev,
            });
          }}
          className="space-y-4 text-xs"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-5">
              <label htmlFor="gen-entity-input" className="block font-semibold text-slate-800 mb-1">
                Nombre o RNC de la Entidad Pública *
              </label>
              <input
                id="gen-entity-input"
                type="text"
                required
                value={genEntityInput}
                onChange={(e) => setGenEntityInput(e.target.value)}
                placeholder="Ej. INFOTEP, Ministerio de Salud o 401005803"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <label htmlFor="gen-rnc-input" className="block font-semibold text-slate-800 mb-1">
                RNC / NIT / RUC (Opcional)
              </label>
              <input
                id="gen-rnc-input"
                type="text"
                value={genRncInput}
                onChange={(e) => setGenRncInput(e.target.value)}
                placeholder="Ej. 401005803"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-semibold text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="gen-start-year" className="block font-semibold text-slate-800 mb-1">
                Año Inicio *
              </label>
              <input
                id="gen-start-year"
                type="number"
                required
                min={1990}
                max={CURRENT_YEAR}
                value={genStartYear}
                onChange={(e) => setGenStartYear(Number(e.target.value) || CURRENT_YEAR)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="gen-end-year" className="block font-semibold text-slate-800 mb-1">
                Año Fin *
              </label>
              <input
                id="gen-end-year"
                type="number"
                required
                min={1990}
                max={CURRENT_YEAR + 1}
                value={genEndYear}
                onChange={(e) => setGenEndYear(Number(e.target.value) || CURRENT_YEAR)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
              <label className="flex items-center gap-2 font-medium">
                <span>Expedientes por año:</span>
                <select
                  value={genPerYear}
                  onChange={(e) => setGenPerYear(Number(e.target.value))}
                  className="px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg font-mono font-semibold text-slate-900"
                >
                  <option value={2}>2 / año</option>
                  <option value={3}>3 / año</option>
                  <option value={4}>4 / año</option>
                  <option value={5}>5 / año</option>
                  <option value={6}>6 / año</option>
                </select>
              </label>

              <label className="flex items-center gap-2 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoArchivePrev}
                  onChange={(e) => setAutoArchivePrev(e.target.checked)}
                  className="w-4 h-4 rounded text-sky-700"
                />
                <span>Guardar sesión previa en historial</span>
              </label>

              <span className={`font-mono tabular-nums font-semibold ${isPeriodValid ? 'text-slate-700' : 'text-red-700'}`}>
                {isPeriodValid
                  ? `Alcance: ${spanYears} año(s) · ${spanYears * genPerYear} expedientes`
                  : 'El periodo debe ser entre 1 y 20 años'}
              </span>
            </div>

            <button
              type="submit"
              disabled={!isPeriodValid}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              <span>Crear y Ejecutar Auditoría Full ({spanYears} {spanYears === 1 ? 'Año' : 'Años'})</span>
            </button>
          </div>
        </form>
      </section>

      {/* Guided Step-by-Step Wizard */}
      {guideVisible && (
        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/70">
            <div className="flex items-start gap-3">
              <Compass className="w-5 h-5 text-sky-700 mt-0.5 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Guía Paso a Paso desde Cero — Flujo Guiado de Auditoría Pública
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Avance por cada etapa o ejecute el ciclo completo de auditoría forense en un solo clic.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onSetWizardStep(Math.max(1, wizardStep - 1))}
                disabled={wizardStep <= 1}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-800 border border-slate-300 transition-colors whitespace-nowrap"
              >
                Anterior
              </button>
              <button
                type="button"
                onClick={() => onSetWizardStep(Math.min(6, wizardStep + 1))}
                disabled={wizardStep >= 6}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white transition-colors whitespace-nowrap"
              >
                Siguiente
              </button>
              <button
                type="button"
                onClick={onToggleGuide}
                aria-label="Ocultar guía"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border-b border-slate-200 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 text-xs">
            {WIZARD_STEPS.map((s) => {
              const active = s.step === wizardStep;
              return (
                <button
                  key={s.step}
                  type="button"
                  onClick={() => onSetWizardStep(s.step)}
                  className={`p-3 text-left transition-colors ${
                    active
                      ? 'bg-sky-700 text-white font-semibold'
                      : 'bg-white text-slate-700 hover:bg-slate-50 font-medium'
                  }`}
                >
                  <span className={`block text-[11px] tabular-nums ${active ? 'text-sky-100' : 'text-slate-500'}`}>
                    Paso {s.step}
                  </span>
                  <span className="block truncate mt-0.5">{s.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-900">{activeStep.title}</h3>
              <p className="text-xs text-slate-600 max-w-3xl leading-relaxed">{activeStep.desc}</p>
            </div>
            <button
              type="button"
              onClick={handleWizardAction}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 text-white shrink-0 whitespace-nowrap transition-colors"
            >
              {activeStep.actionLabel}
            </button>
          </div>
        </section>
      )}

      {/* Jurisdiction & Statutory Law Engine */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-3">
            <Scale className="w-5 h-5 text-sky-700 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Jurisdicción y Marco Normativo de Contratación Pública
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {country} · {saiBody}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Globe2 className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                aria-label="Seleccionar país"
                value={selectVal}
                onChange={(e) => {
                  const v = e.target.value;
                  setSelectVal(v);
                  if (v !== 'CUSTOM') {
                    onSelectCountry(v);
                  }
                }}
                className="pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-sky-600 focus:outline-none"
              >
                {countryList.map((p) => (
                  <option key={p.country} value={p.country}>
                    {p.country} ({p.currency})
                  </option>
                ))}
                <option value="CUSTOM">Otro País (Consulta con IA Gemini)...</option>
              </select>
            </div>

            {selectVal === 'CUSTOM' && (
              <input
                type="text"
                value={customCountry}
                onChange={(e) => setCustomCountry(e.target.value)}
                placeholder="Ej. Panamá, Costa Rica, Brasil..."
                className="px-3 py-2 bg-white border border-sky-500 rounded-lg text-xs font-medium text-slate-900 focus:ring-2 focus:ring-sky-600 focus:outline-none"
              />
            )}

            <button
              type="button"
              onClick={() => onLookupCountryLawsAI(effectiveCountry)}
              disabled={isLookingUpLaws}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Bot className="w-4 h-4" />
              <span>{isLookingUpLaws ? 'Consultando IA...' : 'Consultar Leyes con IA'}</span>
            </button>

            <button
              type="button"
              onClick={onLoadRealisticBatch}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-300 transition-colors whitespace-nowrap shrink-0"
            >
              <Database className="w-4 h-4 text-slate-700" />
              <span>Cargar Lote de Prueba</span>
            </button>
          </div>
        </div>

        {/* Entity Scope Bar */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pb-4 border-b border-slate-200 text-xs">
          <div className="md:col-span-6">
            <label htmlFor="entity-name-input" className="block font-semibold text-slate-800 mb-1">
              Entidad Pública / Órgano Auditado
            </label>
            <input
              id="entity-name-input"
              type="text"
              value={localEntity}
              onChange={(e) => setLocalEntity(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
            />
          </div>
          <div className="md:col-span-4">
            <label htmlFor="entity-taxid-input" className="block font-semibold text-slate-800 mb-1">
              Identificador Fiscal (RNC / NIT / RUC)
            </label>
            <input
              id="entity-taxid-input"
              type="text"
              value={localTaxId}
              onChange={(e) => setLocalTaxId(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-semibold text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
            />
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="button"
              onClick={() => onUpdateScope(localEntity, localTaxId, effectiveCountry)}
              className="w-full py-2 px-4 rounded-lg font-semibold bg-white hover:bg-slate-100 text-slate-900 border border-slate-300 transition-colors whitespace-nowrap"
            >
              Aplicar Alcance
            </button>
          </div>
        </div>

        {/* Statutory Clauses Hairline Grid */}
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <h3 className="text-xs font-bold text-slate-800">
              Cláusulas Normativas Activas ({clauses.length})
            </h3>
            {lawLookupStatus && <span className="text-xs font-medium text-sky-800">{lawLookupStatus}</span>}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 border border-slate-200 rounded-lg divide-y md:divide-y-0 md:divide-x divide-slate-200 bg-slate-50/40">
            {clauses.map((c, i) => (
              <div key={`${c.code}-${i}`} className="p-4 space-y-1 border-b border-slate-200 last:border-b-0">
                <span className="font-mono text-[11px] font-bold text-sky-800 block">{c.code}</span>
                <h4 className="text-xs font-bold text-slate-900">{c.title}</h4>
                <p className="text-xs text-slate-600 leading-relaxed">{c.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Ingestion Grid: File Upload + Bulk Paste + Manual Registration */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-200">
              <FileSpreadsheet className="w-5 h-5 text-sky-700 shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">Carga de Archivos (.CSV, .JSON, .TSV, .TXT)</h3>
                <p className="text-xs text-slate-600">
                  Normalización de procesos, montos, RNC, fechas y comprobantes
                </p>
              </div>
            </div>

            <label
              htmlFor="file-upload-input"
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleFileDrop}
              className={`block border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-sky-600 bg-sky-50'
                  : 'border-slate-300 hover:border-sky-600 bg-slate-50 hover:bg-sky-50/40'
              }`}
            >
              <UploadCloud className="w-7 h-7 text-sky-700 mx-auto mb-2" />
              <span className="block text-xs font-bold text-slate-900">
                Arrastre archivos aquí o pulse para seleccionar
              </span>
              <span className="block text-xs text-slate-600 mt-1">
                Soporta CSV, JSON (OCDS / arrays), TSV y TXT
              </span>
              <input
                id="file-upload-input"
                type="file"
                multiple
                accept=".csv,.json,.tsv,.txt"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-200">
              <ClipboardPaste className="w-5 h-5 text-sky-700 shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">Pegado Rápido desde Portal o Excel</h3>
                <p className="text-xs text-slate-600">
                  Filas separadas por tabulador, coma, punto y coma o barra vertical
                </p>
              </div>
            </div>

            <textarea
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="COD-2026-01 | Licitación Pública | Adquisición Equipos | Regional Norte | 5000000 | 4980000 | 2026-08-01 | 2026-08-10 | 2 | E4500000001 | CCPC-01 | SI | SI | 1-01-55555-5 | Proveedor SRL | SI"
              className="w-full p-3 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono text-slate-900 placeholder-slate-400 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
            />

            <button
              type="button"
              onClick={() => {
                parsePastedText(pasteText);
                setPasteText('');
              }}
              className="w-full py-2.5 px-4 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors"
            >
              Incorporar Filas Pegadas
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center gap-3 pb-3 border-b border-slate-200 mb-4">
            <FilePlus2 className="w-5 h-5 text-sky-700 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Registro Manual de Expediente</h3>
              <p className="text-xs text-slate-600">
                Agregue procesos individuales y ejecute la evaluación normativa y forense
              </p>
            </div>
          </div>

          <form onSubmit={(e) => handleManualSubmit(e, false)} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-800 mb-1">Código de Proceso *</label>
                <input
                  type="text"
                  required
                  value={manual.codigo}
                  onChange={(e) => setManual({ ...manual, codigo: e.target.value })}
                  placeholder="INFOTEP-CCC-CP-2026-009"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-800 mb-1">Modalidad *</label>
                <select
                  value={manual.modalidad}
                  onChange={(e) =>
                    setManual({ ...manual, modalidad: e.target.value as ProcurementModality })
                  }
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-semibold text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
                >
                  <option value="Compra Directa">Compra Directa</option>
                  <option value="Compra Menor">Compra Menor</option>
                  <option value="Comparación de Precios">Comparación de Precios</option>
                  <option value="Licitación Pública">Licitación Pública</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-800 mb-1">Unidad / Regional *</label>
                <input
                  type="text"
                  required
                  value={manual.centro}
                  onChange={(e) => setManual({ ...manual, centro: e.target.value })}
                  placeholder="Gerencia Regional Metropolitana"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Objeto de Contratación *</label>
              <input
                type="text"
                required
                value={manual.objeto}
                onChange={(e) => setManual({ ...manual, objeto: e.target.value })}
                placeholder="Descripción del bien, obra o servicio"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-800 mb-1">Presupuesto Base *</label>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  value={manual.presupuesto}
                  onChange={(e) => setManual({ ...manual, presupuesto: e.target.value })}
                  placeholder="3200000"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-800 mb-1">Monto Adjudicado *</label>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  value={manual.monto}
                  onChange={(e) => setManual({ ...manual, monto: e.target.value })}
                  placeholder="3200000"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-800 mb-1">Oferentes *</label>
                <input
                  type="number"
                  required
                  min="1"
                  value={manual.oferentes}
                  onChange={(e) => setManual({ ...manual, oferentes: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-800 mb-1">Fecha Publicación *</label>
                <input
                  type="date"
                  required
                  value={manual.fechaPub}
                  onChange={(e) => setManual({ ...manual, fechaPub: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-800 mb-1">Fecha Apertura *</label>
                <input
                  type="date"
                  required
                  value={manual.fechaApe}
                  onChange={(e) => setManual({ ...manual, fechaApe: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-800 mb-1">NCF / e-CF Gubernamental</label>
                <input
                  type="text"
                  value={manual.ncf}
                  onChange={(e) => setManual({ ...manual, ncf: e.target.value })}
                  placeholder="E450000000500 / B15..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-800 mb-1">RNC / NIT Proveedor *</label>
                <input
                  type="text"
                  required
                  value={manual.rnc}
                  onChange={(e) => setManual({ ...manual, rnc: e.target.value })}
                  placeholder="1-30-44556-7"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-800 mb-1">Proveedor Adjudicado *</label>
                <input
                  type="text"
                  required
                  value={manual.proveedor}
                  onChange={(e) => setManual({ ...manual, proveedor: e.target.value })}
                  placeholder="Razón Social"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-800 mb-1">Cert. Presupuestaria (CCPC)</label>
                <input
                  type="text"
                  value={manual.ccpc}
                  onChange={(e) => setManual({ ...manual, ccpc: e.target.value })}
                  placeholder="CCPC-2026-088"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 py-3 px-4 bg-slate-50 rounded-lg border border-slate-200">
              <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={manual.pubDgcp}
                  onChange={(e) => setManual({ ...manual, pubDgcp: e.target.checked })}
                  className="w-4 h-4 rounded text-sky-700"
                />
                <span>Difusión Portal Compras</span>
              </label>
              <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={manual.pubPortal}
                  onChange={(e) => setManual({ ...manual, pubPortal: e.target.checked })}
                  className="w-4 h-4 rounded text-sky-700"
                />
                <span>Difusión Portal Entidad</span>
              </label>
              <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={manual.rubroOk}
                  onChange={(e) => setManual({ ...manual, rubroOk: e.target.checked })}
                  className="w-4 h-4 rounded text-sky-700"
                />
                <span>Rubro / Objeto Compatible</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors whitespace-nowrap"
              >
                Guardar Expediente
              </button>
              <button
                type="button"
                onClick={(e) => {
                  const form = e.currentTarget.closest('form');
                  if (form && !form.reportValidity()) return;
                  handleManualSubmit(e, true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 text-white transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Guardar y Ejecutar Todo con IA</span>
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
};
