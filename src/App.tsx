import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  Cloud,
  Compass,
  FileCheck2,
  FolderArchive,
  HardDrive,
  History,
  Layers,
  Menu,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Table2,
  X,
} from 'lucide-react';
import type {
  AuditedProcess,
  AuditSnapshot,
  AuditTypeId,
  CloudAuditRecord,
  CloudAuditStatus,
  CountryThresholds,
  DriveSyncLogRecord,
  ForensicInvestigationReport,
  FormalFinding,
  MainViewTab,
  NormativeClause,
  ProcurementProcess,
} from './types/audit';
import { AUDIT_TYPES } from './data/auditTypes';
import { COUNTRY_PROFILES } from './data/countryProfiles';
import {
  auditSingleProcess,
  buildFormalFindings,
  formatMoney,
  mapGenericRecordToProcess,
  parseDelimitedRecords,
} from './utils/auditEngine';
import { buildAuditDossierZipBlob, downloadAuditDossierZip } from './utils/zipExporter';
import {
  deleteCloudAudit,
  googleSignIn,
  initAuth,
  logout,
  recordDriveSyncLog,
  saveCloudAudit,
  subscribeDriveSyncLogs,
  subscribeUserAudits,
  updateCloudAuditStatus,
  upsertUserProfile,
} from './firebase';
import { WorkstationView } from './components/WorkstationView';
import { MatrixFindingsView } from './components/MatrixFindingsView';
import { ExecutiveReportView } from './components/ExecutiveReportView';
import { HistoryView } from './components/HistoryView';
import { GoogleDriveView } from './components/GoogleDriveView';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { InfrastructureView } from './components/InfrastructureView';

const STORAGE_KEY = 'BASA43_PUBLIC_AUDIT_PROD_V1';
const HISTORY_STORAGE_KEY = 'BASA43_AUDIT_HISTORY_V1';
const CURRENT_YEAR = new Date().getFullYear();

interface ToastItem {
  id: number;
  message: string;
  tone: 'success' | 'warning' | 'error' | 'info';
}

interface PersistedAuditState {
  country: string;
  saiBody: string;
  entityName: string;
  entityTaxId: string;
  unitCode?: number;
  auditType: AuditTypeId;
  periodStart: number;
  periodEnd: number;
  clauses: NormativeClause[];
  thresholds: CountryThresholds;
  processes: AuditedProcess[];
  findings: FormalFinding[];
  aiSynthesis: string;
  priorityActions: string[];
  forensicInvestigation: ForensicInvestigationReport | null;
  wizardStep: number;
  guideVisible: boolean;
}

const DEFAULT_PROFILE = COUNTRY_PROFILES['República Dominicana'];

function createInitialState(): PersistedAuditState {
  return {
    country: DEFAULT_PROFILE.country,
    saiBody: DEFAULT_PROFILE.saiBody,
    entityName: DEFAULT_PROFILE.defaultEntity,
    entityTaxId: DEFAULT_PROFILE.defaultTaxId,
    unitCode: 581,
    auditType: 'forense_integral',
    periodStart: CURRENT_YEAR,
    periodEnd: CURRENT_YEAR,
    clauses: [...DEFAULT_PROFILE.clauses],
    thresholds: { ...DEFAULT_PROFILE.thresholds },
    processes: [],
    findings: [],
    aiSynthesis: '',
    priorityActions: [],
    forensicInvestigation: null,
    wizardStep: 1,
    guideVisible: true,
  };
}

function buildSnapshotObject(
  name: string,
  stateToSave: PersistedAuditState,
): AuditSnapshot {
  const highRiskCount = stateToSave.processes.filter(
    (p) => p.riskLevel === 'Crítico' || p.riskLevel === 'Alto',
  ).length;
  const totalAmount = stateToSave.processes.reduce(
    (s, p) => s + (Number(p.monto) || 0),
    0,
  );
  return {
    id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    savedAt: new Date().toISOString(),
    country: stateToSave.country,
    saiBody: stateToSave.saiBody,
    entityName: stateToSave.entityName,
    entityTaxId: stateToSave.entityTaxId,
    unitCode: stateToSave.unitCode,
    auditType: stateToSave.auditType,
    periodStart: stateToSave.periodStart,
    periodEnd: stateToSave.periodEnd,
    processesCount: stateToSave.processes.length,
    findingsCount: stateToSave.findings.length,
    highRiskCount,
    totalAmount,
    clauses: [...stateToSave.clauses],
    thresholds: { ...stateToSave.thresholds },
    processes: [...stateToSave.processes],
    findings: [...stateToSave.findings],
    aiSynthesis: stateToSave.aiSynthesis,
    priorityActions: [...stateToSave.priorityActions],
    forensicInvestigation: stateToSave.forensicInvestigation || null,
  };
}

export default function App() {
  const [auditState, setAuditState] = useState<PersistedAuditState>(() => {
    const base = createInitialState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw) as Partial<PersistedAuditState>;
      return {
        ...base,
        ...parsed,
        periodStart: typeof parsed.periodStart === 'number' ? parsed.periodStart : base.periodStart,
        periodEnd: typeof parsed.periodEnd === 'number' ? parsed.periodEnd : base.periodEnd,
        clauses:
          Array.isArray(parsed.clauses) && parsed.clauses.length > 0
            ? parsed.clauses
            : base.clauses,
        thresholds: { ...base.thresholds, ...(parsed.thresholds || {}) },
        processes: Array.isArray(parsed.processes) ? parsed.processes : [],
        findings: Array.isArray(parsed.findings) ? parsed.findings : [],
        priorityActions: Array.isArray(parsed.priorityActions) ? parsed.priorityActions : [],
      };
    } catch {
      return base;
    }
  });

  const [history, setHistory] = useState<AuditSnapshot[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as AuditSnapshot[]) : [];
    } catch {
      return [];
    }
  });

  const [activeTab, setActiveTab] = useState<MainViewTab>('workstation');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [lawLookupStatus, setLawLookupStatus] = useState('');
  const [isLookingUpLaws, setIsLookingUpLaws] = useState(false);
  const [isRunningAI, setIsRunningAI] = useState(false);
  const [investigationStatus, setInvestigationStatus] = useState('');
  const [pipelineStepLabel, setPipelineStepLabel] = useState('');
  const [pipelinePct, setPipelinePct] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Firebase Auth + Firestore Cloud State + In-Memory Drive Access Token
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [cloudAudits, setCloudAudits] = useState<CloudAuditRecord[]>([]);
  const [driveSyncLogs, setDriveSyncLogs] = useState<DriveSyncLogRecord[]>([]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(auditState));
    } catch {
      // Storage quota ignored cleanly
    }
  }, [auditState]);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // Storage quota ignored cleanly
    }
  }, [history]);

  const notify = useCallback(
    (message: string, tone: ToastItem['tone'] = 'info') => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev, { id, message, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    [],
  );

  // Initialize Firebase Authentication listener
  useEffect(() => {
    const unsubscribe = initAuth((u, token) => {
      setFirebaseUser(u);
      setDriveAccessToken(token);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  // Attach Firestore real-time listeners strictly when auth is ready and user is authenticated
  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setCloudAudits([]);
      setDriveSyncLogs([]);
      return;
    }

    const unsubAudits = subscribeUserAudits(
      firebaseUser.uid,
      (records) => setCloudAudits(records),
      (err) => notify(`Firestore auditorías: ${err.message}`, 'warning'),
    );
    const unsubLogs = subscribeDriveSyncLogs(
      firebaseUser.uid,
      (logs) => setDriveSyncLogs(logs),
      (err) => notify(`Firestore Drive bitácora: ${err.message}`, 'warning'),
    );

    return () => {
      unsubAudits();
      unsubLogs();
    };
  }, [authReady, firebaseUser, notify]);

  const handleGoogleSignIn = async () => {
    setIsAuthenticating(true);
    try {
      const { user, accessToken } = await googleSignIn();
      setFirebaseUser(user);
      setDriveAccessToken(accessToken);
      await upsertUserProfile(user);
      notify(`Conectado con Google: ${user.email}`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo completar el acceso con Google.';
      notify(msg, 'error');
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await logout();
    setFirebaseUser(null);
    setDriveAccessToken(null);
    notify('Sesión Google cerrada y token en memoria limpiado.', 'info');
  };

  const handleSelectCountry = (countryName: string) => {
    const profile = COUNTRY_PROFILES[countryName];
    if (!profile) return;
    setAuditState((prev) => ({
      ...prev,
      country: profile.country,
      saiBody: profile.saiBody,
      thresholds: { ...profile.thresholds },
      clauses: [...profile.clauses],
      entityName:
        countryName === 'República Dominicana' ? profile.defaultEntity : prev.entityName,
      entityTaxId:
        countryName === 'República Dominicana' ? profile.defaultTaxId : prev.entityTaxId,
    }));
    setLawLookupStatus(`Marco normativo base cargado para ${countryName}.`);
  };

  const handleUpdateScope = (
    entityName: string,
    entityTaxId: string,
    country: string,
    unitCode?: number,
  ) => {
    setAuditState((prev) => ({
      ...prev,
      country: country || prev.country,
      entityName: entityName.trim() || 'Entidad Pública Auditada',
      entityTaxId: entityTaxId.trim() || 'N/A',
      unitCode: typeof unitCode === 'number' ? unitCode : prev.unitCode,
    }));
    notify(`Alcance actualizado para ${country} · ${entityName}.`, 'success');
  };

  const handleLookupCountryLawsAI = async (targetCountry: string) => {
    const countryClean = targetCountry.trim();
    if (countryClean.length < 2) {
      notify('Indique un país válido para consultar sus leyes.', 'warning');
      return;
    }

    setIsLookingUpLaws(true);
    setLawLookupStatus(`Consultando leyes vigentes para ${countryClean} vía Gemini AI...`);

    try {
      const res = await fetch('/api/ai/laws', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ country: countryClean }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (COUNTRY_PROFILES[countryClean]) {
          const profile = COUNTRY_PROFILES[countryClean];
          setAuditState((prev) => ({
            ...prev,
            country: profile.country,
            saiBody: profile.saiBody,
            thresholds: { ...profile.thresholds },
            clauses: [...profile.clauses],
          }));
          setLawLookupStatus(
            `Perfil normativo oficial cargado (${profile.clauses.length} normas). ${data.error || ''}`,
          );
          notify(`Perfil normativo de ${countryClean} cargado.`, 'info');
          return;
        }
        throw new Error(data.error || 'Error consultando el servicio de leyes IA.');
      }

      const nextClauses: NormativeClause[] = Array.isArray(data.clauses) ? data.clauses : [];
      const nextThresholds: CountryThresholds = data.thresholds || DEFAULT_PROFILE.thresholds;

      setAuditState((prev) => ({
        ...prev,
        country: countryClean,
        saiBody: data.saiBody || `Entidad Fiscalizadora Superior de ${countryClean}`,
        thresholds: nextThresholds,
        clauses: nextClauses.length > 0 ? nextClauses : prev.clauses,
      }));
      setLawLookupStatus(
        `Normas actualizadas con IA (${nextClauses.length} cláusulas · ${data.source || 'Gemini'}).`,
      );
      notify(`Marco legal de ${countryClean} cargado con Gemini AI.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al consultar leyes';
      setLawLookupStatus(msg);
      notify(msg, 'error');
    } finally {
      setIsLookingUpLaws(false);
    }
  };

  const reAuditBatch = useCallback(
    (
      rawProcs: ProcurementProcess[],
      thresholds: CountryThresholds,
      clauses: NormativeClause[],
      country: string,
      entityName: string,
      saiBody: string,
      auditType: AuditTypeId = 'forense_integral',
    ) => {
      const audited = rawProcs.map((p) =>
        auditSingleProcess(p, rawProcs, thresholds, clauses, auditType),
      );
      const findings = buildFormalFindings(audited, country);
      const critCount = audited.filter((p) => p.riskLevel === 'Crítico').length;
      const highCount = audited.filter((p) => p.riskLevel === 'Alto').length;
      const totalWeaknesses = audited.reduce((s, p) => s + p.weaknesses.length, 0);
      const auditLabel = (AUDIT_TYPES[auditType] || AUDIT_TYPES.forense_integral).name;

      const summary =
        audited.length === 0
          ? 'Sin expedientes evaluados.'
          : `[${auditLabel}] En ${country} (${entityName}), se evaluaron ${audited.length} expediente(s) reales bajo ${saiBody}. Se detectaron ${totalWeaknesses} debilidad(es) normativa/forense (${critCount} Crítico y ${highCount} Alto).`;

      return { audited, findings, summary };
    },
    [],
  );

  const handleSelectAuditType = (nextType: AuditTypeId) => {
    setAuditState((prev) => {
      if (prev.processes.length === 0) {
        return { ...prev, auditType: nextType };
      }
      const rawProcs = prev.processes.map(
        ({ riskScore: _rs, riskLevel: _rl, weaknesses: _w, ...base }) => base,
      );
      const { audited, findings, summary } = reAuditBatch(
        rawProcs,
        prev.thresholds,
        prev.clauses,
        prev.country,
        prev.entityName,
        prev.saiBody,
        nextType,
      );
      return {
        ...prev,
        auditType: nextType,
        processes: audited,
        findings,
        aiSynthesis: summary,
      };
    });
    notify(`Tipo de auditoría cambiado a: ${AUDIT_TYPES[nextType].name}.`, 'info');
  };

  const handleIngestProcesses = (items: ProcurementProcess[], sourceLabel: string) => {
    setAuditState((prev) => {
      const combinedRaw: ProcurementProcess[] = [
        ...prev.processes.map(({ riskScore: _rs, riskLevel: _rl, weaknesses: _w, ...base }) => base),
        ...items,
      ];
      const { audited, findings, summary } = reAuditBatch(
        combinedRaw,
        prev.thresholds,
        prev.clauses,
        prev.country,
        prev.entityName,
        prev.saiBody,
        prev.auditType,
      );
      return {
        ...prev,
        processes: audited,
        findings,
        aiSynthesis: summary,
      };
    });
    notify(`${items.length} expediente(s) reales incorporados (${sourceLabel}).`, 'success');
  };

  const handleParseFiles = (files: File[]) => {
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const content = String(ev.target?.result || '');
        try {
          let items: ProcurementProcess[] = [];
          if (file.name.toLowerCase().endsWith('.json')) {
            const parsed = JSON.parse(content) as
              | Record<string, unknown>[]
              | {
                  releases?: Record<string, unknown>[];
                  data?: Record<string, unknown>[];
                  procesos?: Record<string, unknown>[];
                };
            const arr = Array.isArray(parsed)
              ? parsed
              : parsed.releases || parsed.data || parsed.procesos || [];
            items = arr.map((r, idx) =>
              mapGenericRecordToProcess(r, idx, auditState.entityName),
            );
          } else {
            items = parseDelimitedRecords(content, auditState.entityName);
          }

          if (items.length > 0) {
            handleIngestProcesses(items, file.name);
          } else {
            notify(`No se encontraron registros válidos en ${file.name}.`, 'warning');
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Formato inválido';
          notify(`Error leyendo ${file.name}: ${msg}`, 'error');
        }
      };
      reader.readAsText(file, 'UTF-8');
    });
  };

  const handleParsePastedText = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      notify('Pegue filas antes de incorporar.', 'warning');
      return;
    }
    const items = parseDelimitedRecords(trimmed, auditState.entityName);
    if (items.length === 0) {
      notify('No se pudieron interpretar filas válidas.', 'warning');
      return;
    }
    handleIngestProcesses(items, 'Pegado Rápido');
  };

  const runGeminiSynthesisSafe = async (params: {
    country: string;
    saiBody: string;
    entityName: string;
    entityTaxId: string;
    auditTypeLabel: string;
    audited: AuditedProcess[];
    findings: FormalFinding[];
    fallbackSummary: string;
  }): Promise<{ synthesis: string; priorityActions: string[] }> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const res = await fetch('/api/ai/audit-synthesis', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          country: params.country,
          saiBody: params.saiBody,
          entityName: params.entityName,
          entityTaxId: params.entityTaxId,
          auditTypeLabel: params.auditTypeLabel,
          processes: params.audited.slice(0, 80).map((p) => ({
            codigo: p.codigo,
            modalidad: p.modalidad,
            monto: p.monto,
            presupuesto: p.presupuesto,
            riskScore: p.riskScore,
            riskLevel: p.riskLevel,
            weaknessesCount: p.weaknesses.length,
          })),
          findings: params.findings.slice(0, 80).map((f) => ({
            codigo: f.codigo,
            severity: f.severity,
            title: f.title,
            criterion: f.criterion,
            condition: f.condition,
          })),
        }),
      });
      clearTimeout(timer);

      if (res.ok) {
        const aiData = await res.json();
        return {
          synthesis: aiData.synthesis || params.fallbackSummary,
          priorityActions: Array.isArray(aiData.priorityActions) ? aiData.priorityActions : [],
        };
      }
    } catch {
      // Fall back cleanly to deterministic synthesis
    }
    return { synthesis: params.fallbackSummary, priorityActions: [] };
  };

  const runForensicSearchGroundingSafe = async (params: {
    country: string;
    saiBody: string;
    entityName: string;
    entityTaxId: string;
    auditType: AuditTypeId;
    periodStart: number;
    periodEnd: number;
    audited: AuditedProcess[];
    findings: FormalFinding[];
  }): Promise<{ report: ForensicInvestigationReport | null; error?: string }> => {
    const auditDef = AUDIT_TYPES[params.auditType] || AUDIT_TYPES.forense_integral;
    const totalAmt = params.audited.reduce((s, p) => s + (Number(p.monto) || 0), 0);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 22000);
      const res = await fetch('/api/ai/forensic-investigate', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          country: params.country,
          saiBody: params.saiBody,
          entityName: params.entityName,
          entityTaxId: params.entityTaxId,
          auditType: params.auditType,
          auditTypeLabel: auditDef.name,
          periodStart: params.periodStart,
          periodEnd: params.periodEnd,
          processesCount: params.audited.length,
          totalAmount: totalAmt,
          sampleProcesses: params.audited.slice(0, 25).map((p) => ({
            codigo: p.codigo,
            modalidad: p.modalidad,
            monto: p.monto,
            presupuesto: p.presupuesto,
            proveedor: p.proveedor,
            rnc: p.rnc,
            riskLevel: p.riskLevel,
            fechaPub: p.fechaPub,
            plannedPacc: p.plannedPacc,
            supplierStatus: p.supplierStatus,
          })),
          realFindingsSummary: params.findings.slice(0, 30).map((f) => ({
            codigo: f.codigo,
            severity: f.severity,
            title: f.title,
            condition: f.condition,
          })),
        }),
      });
      clearTimeout(timer);

      const data = await res.json();
      if (!res.ok) {
        return { report: null, error: data.error || 'Investigación web IA no disponible.' };
      }
      return { report: data as ForensicInvestigationReport };
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Tiempo de espera excedido consultando fuentes web IA.'
          : 'No se pudo completar la consulta web IA.';
      return { report: null, error: msg };
    }
  };

  const handleRunRealDgcpInvestigation = async (params: {
    unitCode: number;
    entityName: string;
    entityTaxId: string;
    startYear: number;
    endYear: number;
    maxRecords: number;
    auditType: AuditTypeId;
    autoArchivePrevious: boolean;
  }) => {
    const start = Math.min(params.startYear, params.endYear);
    const end = Math.min(Math.max(params.startYear, params.endYear), start + 19);
    const auditDef = AUDIT_TYPES[params.auditType] || AUDIT_TYPES.forense_integral;

    setIsRunningAI(true);
    setInvestigationStatus(`Consultando Datos Abiertos DGCP para UC-${params.unitCode}...`);
    setPipelineStepLabel(`Paso 1/4: Extrayendo expedientes y contratos reales DGCP (${params.entityName})...`);
    setPipelinePct(22);

    if (params.autoArchivePrevious && auditState.processes.length > 0) {
      const archiveName = `${auditState.entityName.slice(0, 28)} (${auditState.periodStart}–${auditState.periodEnd}) [Auto]`;
      const prevSnap = buildSnapshotObject(archiveName, auditState);
      setHistory((prev) => [prevSnap, ...prev]);
    }

    try {
      const dgcpRes = await fetch('/api/dgcp/investigate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          unitCode: params.unitCode,
          startYear: start,
          endYear: end,
          maxRecords: params.maxRecords,
        }),
      });
      const dgcpJson = await dgcpRes.json();
      if (!dgcpRes.ok) {
        throw new Error(dgcpJson.error || 'Error consultando Datos Abiertos DGCP.');
      }

      const rawProcs: ProcurementProcess[] = Array.isArray(dgcpJson.processes)
        ? dgcpJson.processes
        : [];
      const resolvedName = dgcpJson.entityInfo?.name
        ? `${dgcpJson.entityInfo.name}${dgcpJson.entityInfo.acronym ? ` (${dgcpJson.entityInfo.acronym})` : ''}`
        : params.entityName;

      setPipelineStepLabel(
        `Paso 2/4: Auditando ${rawProcs.length} expedientes reales bajo ${auditDef.shortName}...`,
      );
      setPipelinePct(52);

      const profile = COUNTRY_PROFILES['República Dominicana'];
      const { audited, findings, summary } = reAuditBatch(
        rawProcs,
        profile.thresholds,
        profile.clauses,
        'República Dominicana',
        resolvedName,
        profile.saiBody,
        params.auditType,
      );

      setPipelineStepLabel(
        'Paso 3/4: Ejecutando investigación forense IA con Google Search Grounding...',
      );
      setPipelinePct(78);

      const [{ synthesis, priorityActions }, forensicRes] = await Promise.all([
        runGeminiSynthesisSafe({
          country: 'República Dominicana',
          saiBody: profile.saiBody,
          entityName: resolvedName,
          entityTaxId: params.entityTaxId,
          auditTypeLabel: auditDef.name,
          audited,
          findings,
          fallbackSummary: summary,
        }),
        runForensicSearchGroundingSafe({
          country: 'República Dominicana',
          saiBody: profile.saiBody,
          entityName: resolvedName,
          entityTaxId: params.entityTaxId,
          auditType: params.auditType,
          periodStart: start,
          periodEnd: end,
          audited,
          findings,
        }),
      ]);

      setPipelineStepLabel('Paso 4/4: Guardando evidencia y snapshot real en historial...');
      setPipelinePct(95);

      const nextState: PersistedAuditState = {
        ...auditState,
        country: 'República Dominicana',
        saiBody: profile.saiBody,
        entityName: resolvedName,
        entityTaxId: params.entityTaxId,
        unitCode: params.unitCode,
        auditType: params.auditType,
        periodStart: start,
        periodEnd: end,
        clauses: profile.clauses,
        thresholds: profile.thresholds,
        processes: audited,
        findings,
        aiSynthesis: synthesis,
        priorityActions,
        forensicInvestigation: forensicRes.report,
      };

      setAuditState(nextState);
      if (audited.length > 0 || forensicRes.report) {
        const snap = buildSnapshotObject(
          `${resolvedName.slice(0, 28)} · ${auditDef.shortName} · ${start}–${end}`,
          nextState,
        );
        setHistory((prev) => [snap, ...prev]);
      }

      const yearsNote =
        Array.isArray(dgcpJson.yearsFound) && dgcpJson.yearsFound.length > 0
          ? `Años reales DGCP hallados: ${dgcpJson.yearsFound.join(', ')}`
          : 'Sin años previos en la muestra DGCP';
      const statusMsg = `${rawProcs.length} expedientes reales DGCP (${dgcpJson.matchedContractsCount || 0} contratos, ${dgcpJson.enrichedSuppliersCount || 0} RNC enriquecidos). ${yearsNote}.`;
      setInvestigationStatus(statusMsg);
      setActiveTab('matrix');
      notify(
        forensicRes.error
          ? `${statusMsg} Aviso IA: ${forensicRes.error}`
          : `Investigación real completada: ${audited.length} expedientes y ${findings.length} hallazgos.`,
        forensicRes.error ? 'warning' : 'success',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error en extracción DGCP';
      setInvestigationStatus(msg);
      notify(msg, 'error');
    } finally {
      setPipelinePct(100);
      setTimeout(() => {
        setIsRunningAI(false);
        setPipelinePct(0);
      }, 300);
    }
  };

  const handleRunForensicAiOnly = async (params: {
    entityName: string;
    entityTaxId: string;
    startYear: number;
    endYear: number;
    auditType: AuditTypeId;
  }) => {
    setIsRunningAI(true);
    setPipelineStepLabel(`Investigando fuentes oficiales en web con Google Search (${params.entityName})...`);
    setPipelinePct(60);

    const res = await runForensicSearchGroundingSafe({
      country: auditState.country,
      saiBody: auditState.saiBody,
      entityName: params.entityName,
      entityTaxId: params.entityTaxId,
      auditType: params.auditType,
      periodStart: params.startYear,
      periodEnd: params.endYear,
      audited: auditState.processes,
      findings: auditState.findings,
    });

    if (res.report) {
      setAuditState((prev) => ({
        ...prev,
        entityName: params.entityName,
        entityTaxId: params.entityTaxId,
        auditType: params.auditType,
        periodStart: params.startYear,
        periodEnd: params.endYear,
        forensicInvestigation: res.report,
      }));
      setInvestigationStatus(
        `Investigación IA completada con ${res.report.sources.length} fuente(s) verificada(s).`,
      );
      setActiveTab('matrix');
      notify(
        `Investigación forense IA completada (${res.report.sources.length} fuentes reales).`,
        'success',
      );
    } else {
      notify(res.error || 'No se pudo completar la investigación IA.', 'warning');
    }

    setPipelinePct(100);
    setTimeout(() => {
      setIsRunningAI(false);
      setPipelinePct(0);
    }, 300);
  };

  const handleExecuteAllAI = async () => {
    if (auditState.processes.length === 0) {
      await handleRunRealDgcpInvestigation({
        unitCode: auditState.unitCode || 581,
        entityName: auditState.entityName,
        entityTaxId: auditState.entityTaxId,
        startYear: auditState.periodStart,
        endYear: auditState.periodEnd,
        maxRecords: 120,
        auditType: auditState.auditType,
        autoArchivePrevious: false,
      });
      return;
    }

    const auditDef = AUDIT_TYPES[auditState.auditType] || AUDIT_TYPES.forense_integral;
    setIsRunningAI(true);
    setPipelineStepLabel(`Paso 1/3: Re-evaluando ${auditState.processes.length} expedientes reales (${auditDef.shortName})...`);
    setPipelinePct(35);

    const baseRaw: ProcurementProcess[] = auditState.processes.map(
      ({ riskScore: _rs, riskLevel: _rl, weaknesses: _w, ...base }) => base,
    );

    const { audited, findings, summary } = reAuditBatch(
      baseRaw,
      auditState.thresholds,
      auditState.clauses,
      auditState.country,
      auditState.entityName,
      auditState.saiBody,
      auditState.auditType,
    );

    setPipelineStepLabel('Paso 2/3: Consultando síntesis y Google Search Grounding con Gemini AI...');
    setPipelinePct(75);

    const [{ synthesis, priorityActions }, forensicRes] = await Promise.all([
      runGeminiSynthesisSafe({
        country: auditState.country,
        saiBody: auditState.saiBody,
        entityName: auditState.entityName,
        entityTaxId: auditState.entityTaxId,
        auditTypeLabel: auditDef.name,
        audited,
        findings,
        fallbackSummary: summary,
      }),
      runForensicSearchGroundingSafe({
        country: auditState.country,
        saiBody: auditState.saiBody,
        entityName: auditState.entityName,
        entityTaxId: auditState.entityTaxId,
        auditType: auditState.auditType,
        periodStart: auditState.periodStart,
        periodEnd: auditState.periodEnd,
        audited,
        findings,
      }),
    ]);

    setAuditState((prev) => ({
      ...prev,
      processes: audited,
      findings,
      aiSynthesis: synthesis,
      priorityActions,
      forensicInvestigation: forensicRes.report || prev.forensicInvestigation,
    }));

    setPipelinePct(100);
    setPipelineStepLabel('Auditoría completada.');
    setActiveTab('matrix');

    setTimeout(() => {
      setIsRunningAI(false);
      setPipelinePct(0);
    }, 350);

    notify(
      `Auditoría completada: ${audited.length} expediente(s) reales y ${findings.length} hallazgo(s).`,
      'success',
    );
  };

  // --- SNAPSHOT HISTORY HANDLERS ---
  const handleSaveCurrentSnapshot = (customName?: string) => {
    const finalName =
      (customName || '').trim() ||
      `${auditState.entityName.slice(0, 32)} · ${auditState.periodStart}–${auditState.periodEnd}`;
    const snap = buildSnapshotObject(finalName, auditState);
    setHistory((prev) => [snap, ...prev]);
    notify(`Snapshot "${finalName}" guardado en historial.`, 'success');
  };

  const handleRestoreSnapshot = (id: string, saveCurrentFirst: boolean) => {
    const target = history.find((s) => s.id === id);
    if (!target) return;

    if (saveCurrentFirst && auditState.processes.length > 0) {
      const currentSnap = buildSnapshotObject(
        `${auditState.entityName.slice(0, 28)} · ${auditState.periodStart}–${auditState.periodEnd} [Respaldo]`,
        auditState,
      );
      setHistory((prev) => [currentSnap, ...prev]);
    }

    setAuditState((prev) => ({
      ...prev,
      country: target.country,
      saiBody: target.saiBody,
      entityName: target.entityName,
      entityTaxId: target.entityTaxId,
      unitCode: target.unitCode ?? prev.unitCode,
      auditType: target.auditType || prev.auditType,
      periodStart: target.periodStart,
      periodEnd: target.periodEnd,
      clauses: target.clauses?.length ? target.clauses : prev.clauses,
      thresholds: target.thresholds || prev.thresholds,
      processes: target.processes || [],
      findings: target.findings || [],
      aiSynthesis: target.aiSynthesis || '',
      priorityActions: target.priorityActions || [],
      forensicInvestigation: target.forensicInvestigation || null,
    }));
    setActiveTab('matrix');
    notify(`Sesión "${target.name}" recuperada.`, 'success');
  };

  const handleRenameSnapshot = (id: string, newName: string) => {
    setHistory((prev) =>
      prev.map((s) => (s.id === id ? { ...s, name: newName } : s)),
    );
    notify('Snapshot renombrado.', 'success');
  };

  const handleDeleteSnapshot = (id: string) => {
    setHistory((prev) => prev.filter((s) => s.id !== id));
    notify('Snapshot eliminado del historial.', 'info');
  };

  const handleImportSnapshotJson = (file: File) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || '{}')) as Partial<AuditSnapshot> &
          Partial<PersistedAuditState>;
        if (!Array.isArray(parsed.processes)) {
          throw new Error('El JSON no contiene una lista válida de expedientes.');
        }
        const importedState: PersistedAuditState = {
          ...createInitialState(),
          country: parsed.country || auditState.country,
          saiBody: parsed.saiBody || auditState.saiBody,
          entityName: parsed.entityName || 'Entidad Importada',
          entityTaxId: parsed.entityTaxId || 'N/A',
          unitCode: parsed.unitCode ?? auditState.unitCode,
          auditType: parsed.auditType || auditState.auditType,
          periodStart: parsed.periodStart || CURRENT_YEAR,
          periodEnd: parsed.periodEnd || CURRENT_YEAR,
          clauses: parsed.clauses?.length ? parsed.clauses : auditState.clauses,
          thresholds: parsed.thresholds || auditState.thresholds,
          processes: parsed.processes,
          findings: Array.isArray(parsed.findings) ? parsed.findings : [],
          aiSynthesis: parsed.aiSynthesis || '',
          priorityActions: Array.isArray(parsed.priorityActions) ? parsed.priorityActions : [],
          forensicInvestigation: parsed.forensicInvestigation || null,
        };
        const snap = buildSnapshotObject(
          parsed.name || `Importado · ${importedState.entityName.slice(0, 28)}`,
          importedState,
        );
        setHistory((prev) => [snap, ...prev]);
        setAuditState(importedState);
        setActiveTab('matrix');
        notify(`Snapshot "${snap.name}" importado y cargado.`, 'success');
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Archivo JSON inválido.',
          'error',
        );
      }
    };
    reader.readAsText(file, 'UTF-8');
  };

  // --- EXPORT HANDLERS (ZIP, CSV, JSON) ---
  const handleExportDossierZip = async (snap?: AuditSnapshot) => {
    const source = snap || auditState;
    if (source.processes.length === 0) {
      notify('No hay expedientes en la auditoría para empaquetar en ZIP.', 'warning');
      return;
    }
    try {
      const auditDef = AUDIT_TYPES[auditState.auditType] || AUDIT_TYPES.forense_integral;
      const fileName = await downloadAuditDossierZip({
        snapshotName: snap?.name,
        country: source.country,
        saiBody: source.saiBody,
        entityName: source.entityName,
        entityTaxId: source.entityTaxId,
        auditTypeLabel:
          snap?.auditType && AUDIT_TYPES[snap.auditType]
            ? AUDIT_TYPES[snap.auditType].name
            : auditDef.name,
        periodStart: source.periodStart,
        periodEnd: source.periodEnd,
        aiSynthesis: source.aiSynthesis,
        priorityActions: source.priorityActions,
        forensicInvestigation: snap?.forensicInvestigation ?? auditState.forensicInvestigation,
        processes: source.processes,
        findings: source.findings,
        fullStateForRestore: {
          country: source.country,
          saiBody: source.saiBody,
          entityName: source.entityName,
          entityTaxId: source.entityTaxId,
          auditType: snap?.auditType ?? auditState.auditType,
          periodStart: source.periodStart,
          periodEnd: source.periodEnd,
          clauses: source.clauses,
          thresholds: source.thresholds,
          processes: source.processes,
          findings: source.findings,
          aiSynthesis: source.aiSynthesis,
          priorityActions: source.priorityActions,
          forensicInvestigation: snap?.forensicInvestigation ?? auditState.forensicInvestigation,
        },
      });
      notify(`ZIP descargado: ${fileName}`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error generando archivo ZIP.', 'error');
    }
  };

  const handleRefreshFindings = () => {
    setAuditState((prev) => {
      const findings = buildFormalFindings(prev.processes, prev.country);
      return { ...prev, findings };
    });
    notify('Hallazgos formales actualizados.', 'success');
  };

  const handleRemoveProcess = (codigo: string) => {
    setAuditState((prev) => {
      const remainingRaw = prev.processes
        .filter((p) => p.codigo !== codigo)
        .map(({ riskScore: _rs, riskLevel: _rl, weaknesses: _w, ...base }) => base);
      const { audited, findings, summary } = reAuditBatch(
        remainingRaw,
        prev.thresholds,
        prev.clauses,
        prev.country,
        prev.entityName,
        prev.saiBody,
        prev.auditType,
      );
      return {
        ...prev,
        processes: audited,
        findings,
        aiSynthesis: summary,
      };
    });
    notify(`Expediente ${codigo} eliminado.`, 'info');
  };

  const handleExportCSV = () => {
    if (auditState.processes.length === 0) {
      notify('No hay expedientes para exportar.', 'warning');
      return;
    }
    const headers = [
      'Pais',
      'Entidad',
      'Codigo',
      'Fecha',
      'Modalidad',
      'Proveedor',
      'RNC_ID',
      'Presupuesto',
      'Monto',
      'Score_Riesgo',
      'Nivel_Riesgo',
      'Debilidades',
    ];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = auditState.processes.map((p) =>
      [
        auditState.country,
        auditState.entityName,
        p.codigo,
        p.fechaPub,
        p.modalidad,
        p.proveedor,
        p.rnc,
        p.presupuesto,
        p.monto,
        p.riskScore,
        p.riskLevel,
        p.weaknesses.map((w) => `${w.title} [${w.criterion}]`).join(' | '),
      ]
        .map(esc)
        .join(','),
    );

    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Basa43_Auditoria_${auditState.country.replace(/\s+/g, '_')}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    notify('Papeles de trabajo CSV exportados.', 'success');
  };

  const handleExportJSON = () => {
    const blob = new Blob([JSON.stringify(auditState, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Basa43_Snapshot_${auditState.country.replace(/\s+/g, '_')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    notify('Snapshot JSON exportado.', 'success');
  };

  const handleConfirmReset = () => {
    const fresh = createInitialState();
    setAuditState(fresh);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    setResetModalOpen(false);
    setLawLookupStatus('');
    setActiveTab('workstation');
    notify('Sesión activa reiniciada (el historial guardado se conserva).', 'info');
  };

  const handleSaveCurrentToCloud = async (customName?: string) => {
    if (!firebaseUser) {
      notify('Conecta tu cuenta Google para guardar auditorías en Firebase Firestore.', 'warning');
      return;
    }
    const finalName =
      (customName || '').trim() ||
      `${auditState.entityName.slice(0, 32)} · ${auditState.periodStart}–${auditState.periodEnd}`;
    try {
      await saveCloudAudit(firebaseUser, {
        name: finalName,
        country: auditState.country,
        saiBody: auditState.saiBody,
        entityName: auditState.entityName,
        entityTaxId: auditState.entityTaxId,
        unitCode: auditState.unitCode,
        auditType: auditState.auditType,
        periodStart: auditState.periodStart,
        periodEnd: auditState.periodEnd,
        clauses: auditState.clauses,
        thresholds: auditState.thresholds,
        processes: auditState.processes,
        findings: auditState.findings,
        aiSynthesis: auditState.aiSynthesis,
        priorityActions: auditState.priorityActions,
        forensicInvestigation: auditState.forensicInvestigation,
        status: 'draft',
      });
      notify(`Auditoría "${finalName}" guardada en Firebase Firestore.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error guardando en Firestore.', 'error');
    }
  };

  const handleRestoreCloudAudit = (rec: CloudAuditRecord, saveCurrentFirst: boolean) => {
    if (saveCurrentFirst && auditState.processes.length > 0) {
      const currentSnap = buildSnapshotObject(
        `${auditState.entityName.slice(0, 28)} · ${auditState.periodStart}–${auditState.periodEnd} [Respaldo]`,
        auditState,
      );
      setHistory((prev) => [currentSnap, ...prev]);
    }
    setAuditState((prev) => ({
      ...prev,
      country: rec.country,
      saiBody: rec.saiBody,
      entityName: rec.entityName,
      entityTaxId: rec.entityTaxId,
      unitCode: rec.unitCode ?? prev.unitCode,
      auditType: rec.auditType || prev.auditType,
      periodStart: rec.periodStart,
      periodEnd: rec.periodEnd,
      clauses: rec.clauses?.length ? rec.clauses : prev.clauses,
      thresholds: rec.thresholds || prev.thresholds,
      processes: rec.processes || [],
      findings: rec.findings || [],
      aiSynthesis: rec.aiSynthesis || '',
      priorityActions: rec.priorityActions || [],
      forensicInvestigation: rec.forensicInvestigation || null,
    }));
    setActiveTab('matrix');
    notify(`Auditoría "${rec.name}" restaurada desde Firebase Firestore.`, 'success');
  };

  const handleUpdateCloudStatus = async (auditId: string, status: CloudAuditStatus) => {
    try {
      await updateCloudAuditStatus(auditId, status);
      notify(`Estado actualizado a "${status}" en Firestore.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'No se pudo actualizar el estado.', 'error');
    }
  };

  const handleDeleteCloud = async (auditId: string) => {
    try {
      await deleteCloudAudit(auditId);
      notify('Auditoría eliminada de Firebase Firestore.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'No se pudo eliminar de Firestore.', 'error');
    }
  };

  const handleBuildCurrentDossierForDrive = async () => {
    if (auditState.processes.length === 0) return null;
    const auditDef = AUDIT_TYPES[auditState.auditType] || AUDIT_TYPES.forense_integral;
    const built = await buildAuditDossierZipBlob({
      country: auditState.country,
      saiBody: auditState.saiBody,
      entityName: auditState.entityName,
      entityTaxId: auditState.entityTaxId,
      auditTypeLabel: auditDef.name,
      periodStart: auditState.periodStart,
      periodEnd: auditState.periodEnd,
      aiSynthesis: auditState.aiSynthesis,
      priorityActions: auditState.priorityActions,
      forensicInvestigation: auditState.forensicInvestigation,
      processes: auditState.processes,
      findings: auditState.findings,
      fullStateForRestore: {
        country: auditState.country,
        saiBody: auditState.saiBody,
        entityName: auditState.entityName,
        entityTaxId: auditState.entityTaxId,
        unitCode: auditState.unitCode,
        auditType: auditState.auditType,
        periodStart: auditState.periodStart,
        periodEnd: auditState.periodEnd,
        clauses: auditState.clauses,
        thresholds: auditState.thresholds,
        processes: auditState.processes,
        findings: auditState.findings,
        aiSynthesis: auditState.aiSynthesis,
        priorityActions: auditState.priorityActions,
        forensicInvestigation: auditState.forensicInvestigation,
      },
    });
    return {
      ...built,
      jsonSnapshot: JSON.stringify(auditState, null, 2),
    };
  };

  const handleImportDriveText = (content: string, fileName: string) => {
    try {
      if (fileName.toLowerCase().endsWith('.json')) {
        const parsed = JSON.parse(content) as
          | Record<string, unknown>[]
          | {
              processes?: unknown[];
              releases?: Record<string, unknown>[];
              data?: Record<string, unknown>[];
              procesos?: Record<string, unknown>[];
            };
        if (!Array.isArray(parsed) && Array.isArray(parsed.processes)) {
          const snapParsed = parsed as Partial<AuditSnapshot> & Partial<PersistedAuditState>;
          setAuditState((prev) => ({
            ...prev,
            entityName: snapParsed.entityName || prev.entityName,
            entityTaxId: snapParsed.entityTaxId || prev.entityTaxId,
            unitCode: snapParsed.unitCode ?? prev.unitCode,
            auditType: snapParsed.auditType || prev.auditType,
            periodStart: snapParsed.periodStart || prev.periodStart,
            periodEnd: snapParsed.periodEnd || prev.periodEnd,
            processes: snapParsed.processes as AuditedProcess[],
            findings: Array.isArray(snapParsed.findings) ? snapParsed.findings : prev.findings,
            aiSynthesis: snapParsed.aiSynthesis || prev.aiSynthesis,
            priorityActions: Array.isArray(snapParsed.priorityActions)
              ? snapParsed.priorityActions
              : prev.priorityActions,
            forensicInvestigation: snapParsed.forensicInvestigation || prev.forensicInvestigation,
          }));
          setActiveTab('matrix');
          notify(`Snapshot "${fileName}" importado desde Google Drive.`, 'success');
          return;
        }
        const arr = Array.isArray(parsed)
          ? parsed
          : parsed.releases || parsed.data || parsed.procesos || [];
        const items = arr.map((r, idx) =>
          mapGenericRecordToProcess(r, idx, auditState.entityName),
        );
        if (items.length > 0) {
          handleIngestProcesses(items, `Drive: ${fileName}`);
          setActiveTab('matrix');
          return;
        }
      } else {
        const items = parseDelimitedRecords(content, auditState.entityName);
        if (items.length > 0) {
          handleIngestProcesses(items, `Drive: ${fileName}`);
          setActiveTab('matrix');
          return;
        }
      }
      notify(`No se encontraron filas de contratación válidas en "${fileName}".`, 'warning');
    } catch (err) {
      notify(
        err instanceof Error ? `Error leyendo ${fileName}: ${err.message}` : 'Archivo inválido.',
        'error',
      );
    }
  };

  const totalAmount = auditState.processes.reduce((s, p) => s + (Number(p.monto) || 0), 0);
  const highRiskCount = auditState.processes.filter(
    (p) => p.riskLevel === 'Crítico' || p.riskLevel === 'Alto',
  ).length;

  const navItems: Array<{
    id: MainViewTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'workstation', label: 'Estación Forense', icon: Layers },
    {
      id: 'matrix',
      label: 'Matriz y Hallazgos',
      icon: Table2,
      count: auditState.findings.length,
    },
    { id: 'report', label: 'Informe Ejecutivo', icon: FileCheck2 },
    {
      id: 'history',
      label: 'Historial y Nube',
      icon: History,
      count: history.length + cloudAudits.length,
    },
    {
      id: 'drive',
      label: 'Google Drive',
      icon: HardDrive,
      count: driveSyncLogs.length,
    },
    { id: 'infrastructure', label: 'Nube, K8s y Terraform', icon: Cloud },
  ];

  const activeNavTitle =
    navItems.find((item) => item.id === activeTab)?.label || 'Estación Forense';

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Toast Notifications */}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-md w-full pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto bg-white text-slate-900 border border-slate-200 px-4 py-3 rounded-xl shadow-lg text-xs font-medium flex items-center gap-2.5"
          >
            <CheckCircle2
              className={`w-4 h-4 shrink-0 ${
                t.tone === 'error'
                  ? 'text-red-600'
                  : t.tone === 'warning'
                    ? 'text-amber-600'
                    : t.tone === 'success'
                      ? 'text-emerald-600'
                      : 'text-sky-700'
              }`}
            />
            <span>{t.message}</span>
          </div>
        ))}
      </div>

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 no-print">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200">
          <div className="w-8 h-8 rounded-lg bg-sky-700 flex items-center justify-center text-white shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <span className="font-bold text-sm tracking-tight text-slate-900 whitespace-nowrap">
            Basa43 Auditoría
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-sky-50 text-sky-800'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-700' : 'text-slate-500'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span className="font-mono tabular-nums text-[11px] font-bold text-slate-700">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-1">
          <button
            type="button"
            onClick={() => handleSaveCurrentSnapshot()}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-sky-800 hover:bg-sky-50 transition-colors whitespace-nowrap"
          >
            <BookmarkPlus className="w-4 h-4 shrink-0" />
            <span>Guardar Snapshot Rápido</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportDossierZip()}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap"
          >
            <FolderArchive className="w-4 h-4 text-slate-600 shrink-0" />
            <span>Descargar Expediente (.ZIP)</span>
          </button>
          <a
            href="/api/export/system-zip"
            download="basa43-sistema-full-produccion.zip"
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap"
          >
            <Cloud className="w-4 h-4 text-sky-700 shrink-0" />
            <span>Descargar Sistema Full (.ZIP)</span>
          </a>
          <button
            type="button"
            onClick={() => {
              setAuditState((prev) => ({ ...prev, guideVisible: !prev.guideVisible }));
              setActiveTab('workstation');
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap"
          >
            <Compass className="w-4 h-4 text-slate-500 shrink-0" />
            <span>{auditState.guideVisible ? 'Ocultar Guía' : 'Mostrar Guía Paso a Paso'}</span>
          </button>
          <button
            type="button"
            onClick={() => setResetModalOpen(true)}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>Reiniciar Sesión Activa</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-full bg-white h-full border-r border-slate-200 flex flex-col z-50">
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200">
              <span className="font-bold text-sm text-slate-900">Basa43 Auditoría</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-semibold ${
                      active ? 'bg-sky-50 text-sky-800' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span className="font-mono tabular-nums text-[11px]">{item.count}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200 space-y-1.5">
              {!firebaseUser && (
                <div className="pb-1">
                  <GoogleSignInButton
                    onClick={() => {
                      setMobileNavOpen(false);
                      void handleGoogleSignIn();
                    }}
                    disabled={isAuthenticating}
                  />
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  handleSaveCurrentSnapshot();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-sky-800 hover:bg-sky-50"
              >
                <BookmarkPlus className="w-4 h-4" />
                <span>Guardar Snapshot</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  void handleExportDossierZip();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <FolderArchive className="w-4 h-4" />
                <span>Descargar Expediente (.ZIP)</span>
              </button>
              <a
                href="/api/export/system-zip"
                download="basa43-sistema-full-produccion.zip"
                onClick={() => setMobileNavOpen(false)}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-sky-800 hover:bg-sky-50"
              >
                <Cloud className="w-4 h-4" />
                <span>Descargar Sistema Full (.ZIP)</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setResetModalOpen(true);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Reiniciar Sesión</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-Zone Top Header */}
        <header className="h-16 bg-white border-b border-slate-200 sticky top-0 z-30 px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Abrir navegación"
              className="lg:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-600 truncate">
              <span className="font-bold text-slate-900 whitespace-nowrap">
                Basa43 Compras Públicas
              </span>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-slate-800 whitespace-nowrap">
                {activeNavTitle}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <span className="hidden sm:inline truncate">
                {auditState.country} · {auditState.periodStart}–{auditState.periodEnd}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!firebaseUser ? (
              <div className="hidden md:block">
                <GoogleSignInButton
                  onClick={() => void handleGoogleSignIn()}
                  disabled={isAuthenticating}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('drive')}
                className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-900 border border-emerald-200 whitespace-nowrap"
                title={`Conectado: ${firebaseUser.email || ''}`}
              >
                <HardDrive className="w-3.5 h-3.5 text-emerald-700" />
                <span>{firebaseUser.displayName?.split(' ')[0] || 'Google'} · Drive</span>
              </button>
            )}
            <a
              href="/api/export/system-zip"
              download="basa43-sistema-full-produccion.zip"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-300 transition-colors whitespace-nowrap shrink-0"
            >
              <FolderArchive className="w-4 h-4 text-sky-700" />
              <span className="hidden sm:inline">Descargar ZIP Full</span>
              <span className="sm:hidden">ZIP Full</span>
            </a>
            <button
              type="button"
              onClick={() => void handleExecuteAllAI()}
              disabled={isRunningAI}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              <span>{isRunningAI ? 'Ejecutando IA...' : 'Ejecutar Todo con IA'}</span>
            </button>
          </div>
        </header>

        {/* Live AI Pipeline Progress */}
        {isRunningAI && (
          <div className="bg-sky-50 border-b border-sky-200 px-4 sm:px-6 py-2.5 no-print">
            <div className="max-w-7xl mx-auto space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-sky-950">
                <span>{pipelineStepLabel}</span>
                <span className="font-mono tabular-nums">{pipelinePct}%</span>
              </div>
              <div className="w-full bg-sky-200 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-sky-700 h-1.5 transition-all duration-200"
                  style={{ width: `${pipelinePct}%` }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Workspace Canvas */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
          {/* Unified KPI Strip */}
          <section className="bg-white rounded-xl border border-slate-200 grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 no-print">
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 block">Expedientes Auditados</span>
              <p className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                {auditState.processes.length}
              </p>
            </div>
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 block">Monto Evaluado</span>
              <p className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-1 truncate">
                {formatMoney(totalAmount)}
              </p>
            </div>
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 block">Riesgo Crítico / Alto</span>
              <p className="text-xl font-bold text-red-700 font-mono tabular-nums mt-1">
                {highRiskCount}
              </p>
            </div>
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 block">Hallazgos Formales</span>
              <p className="text-xl font-bold text-amber-700 font-mono tabular-nums mt-1">
                {auditState.findings.length}
              </p>
            </div>
            <div className="col-span-2 lg:col-span-1 p-4">
              <span className="text-xs font-medium text-slate-500 block">
                Periodo · Snapshots
              </span>
              <p className="text-sm font-bold text-sky-700 font-mono tabular-nums mt-2">
                {auditState.periodStart}–{auditState.periodEnd} · {history.length}
              </p>
            </div>
          </section>

          {activeTab === 'workstation' && (
            <WorkstationView
              country={auditState.country}
              saiBody={auditState.saiBody}
              entityName={auditState.entityName}
              entityTaxId={auditState.entityTaxId}
              unitCode={auditState.unitCode}
              auditType={auditState.auditType}
              periodStart={auditState.periodStart}
              periodEnd={auditState.periodEnd}
              clauses={auditState.clauses}
              lawLookupStatus={lawLookupStatus}
              isLookingUpLaws={isLookingUpLaws}
              isInvestigating={isRunningAI}
              investigationStatus={investigationStatus}
              guideVisible={auditState.guideVisible}
              wizardStep={auditState.wizardStep}
              onToggleGuide={() =>
                setAuditState((prev) => ({ ...prev, guideVisible: !prev.guideVisible }))
              }
              onSetWizardStep={(step) =>
                setAuditState((prev) => ({ ...prev, wizardStep: step }))
              }
              onSelectCountry={handleSelectCountry}
              onSelectAuditType={handleSelectAuditType}
              onUpdateScope={handleUpdateScope}
              onLookupCountryLawsAI={(c) => void handleLookupCountryLawsAI(c)}
              onRunRealDgcpInvestigation={(p) => void handleRunRealDgcpInvestigation(p)}
              onRunForensicAiOnly={(p) => void handleRunForensicAiOnly(p)}
              onIngestProcesses={handleIngestProcesses}
              onExecuteAllAI={() => void handleExecuteAllAI()}
              onNavigateTab={setActiveTab}
              parseFiles={handleParseFiles}
              parsePastedText={handleParsePastedText}
            />
          )}

          {activeTab === 'matrix' && (
            <MatrixFindingsView
              processes={auditState.processes}
              findings={auditState.findings}
              auditTypeLabel={(AUDIT_TYPES[auditState.auditType] || AUDIT_TYPES.forense_integral).name}
              aiSynthesis={auditState.aiSynthesis}
              priorityActions={auditState.priorityActions}
              forensicInvestigation={auditState.forensicInvestigation}
              isSynthesizing={isRunningAI}
              onReRunAI={() => void handleExecuteAllAI()}
              onRefreshFindings={handleRefreshFindings}
              onRemoveProcess={handleRemoveProcess}
              onGoToInvestigate={() => setActiveTab('workstation')}
            />
          )}

          {activeTab === 'report' && (
            <ExecutiveReportView
              country={auditState.country}
              saiBody={auditState.saiBody}
              entityName={auditState.entityName}
              entityTaxId={auditState.entityTaxId}
              auditTypeLabel={(AUDIT_TYPES[auditState.auditType] || AUDIT_TYPES.forense_integral).name}
              periodStart={auditState.periodStart}
              periodEnd={auditState.periodEnd}
              aiSynthesis={auditState.aiSynthesis}
              priorityActions={auditState.priorityActions}
              forensicInvestigation={auditState.forensicInvestigation}
              processes={auditState.processes}
              findings={auditState.findings}
              onExportCSV={handleExportCSV}
              onExportJSON={handleExportJSON}
              onExportDossierZip={() => void handleExportDossierZip()}
            />
          )}

          {activeTab === 'history' && (
            <HistoryView
              snapshots={history}
              cloudAudits={cloudAudits}
              user={firebaseUser}
              isAuthenticating={isAuthenticating}
              activeEntityName={auditState.entityName}
              activePeriodStart={auditState.periodStart}
              activePeriodEnd={auditState.periodEnd}
              activeProcessesCount={auditState.processes.length}
              onSignInGoogle={handleGoogleSignIn}
              onSaveCurrentSnapshot={handleSaveCurrentSnapshot}
              onSaveCurrentToCloud={handleSaveCurrentToCloud}
              onRestoreSnapshot={handleRestoreSnapshot}
              onRestoreCloudAudit={handleRestoreCloudAudit}
              onUpdateCloudAuditStatus={handleUpdateCloudStatus}
              onDeleteCloudAudit={handleDeleteCloud}
              onRenameSnapshot={handleRenameSnapshot}
              onDeleteSnapshot={handleDeleteSnapshot}
              onDownloadSnapshotZip={(snap) => void handleExportDossierZip(snap)}
              onImportSnapshotJson={handleImportSnapshotJson}
            />
          )}

          {activeTab === 'drive' && (
            <GoogleDriveView
              user={firebaseUser}
              accessToken={driveAccessToken}
              isAuthenticating={isAuthenticating}
              activeEntityName={auditState.entityName}
              activePeriodStart={auditState.periodStart}
              activePeriodEnd={auditState.periodEnd}
              activeProcessesCount={auditState.processes.length}
              driveSyncLogs={driveSyncLogs}
              onSignInGoogle={handleGoogleSignIn}
              onSignOut={handleGoogleSignOut}
              onTokenExpired={() => setDriveAccessToken(null)}
              onBuildCurrentDossier={handleBuildCurrentDossierForDrive}
              onRecordDriveSync={async (entry) => {
                if (!firebaseUser) return;
                await recordDriveSyncLog(firebaseUser, entry);
              }}
              onImportDriveText={handleImportDriveText}
              onNotify={notify}
            />
          )}

          {activeTab === 'infrastructure' && <InfrastructureView />}
        </main>
      </div>

      {/* Reset Confirmation Modal */}
      {resetModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-xl max-w-md w-full border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-600 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Reiniciar Sesión Activa
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Se limpiará el área de trabajo actual. Los snapshots guardados en el Historial de Sesiones se mantienen intactos.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-700 text-white"
              >
                Confirmar Reinicio
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
