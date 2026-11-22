import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type {
  AuditedProcess,
  AuditTypeId,
  CloudAuditRecord,
  CloudAuditStatus,
  CountryThresholds,
  DriveSyncLogRecord,
  ForensicInvestigationReport,
  FormalFinding,
  NormativeClause,
} from './types/audit';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.scripts',
] as const;

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of GOOGLE_DRIVE_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  prompt: 'consent',
  access_type: 'online',
});

// Access token lives strictly in memory (never localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function initAuth(
  onUserChange: (user: User | null, accessToken: string | null) => void,
): Unsubscribe {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onUserChange(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onUserChange(user, null);
      }
    } else {
      cachedAccessToken = null;
      onUserChange(null, null);
    }
  });
}

export async function googleSignIn(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('No se recibió token de acceso OAuth para Google Drive.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function getAccessToken(): Promise<string | null> {
  return cachedAccessToken;
}

export async function logout(): Promise<void> {
  await auth.signOut();
  cachedAccessToken = null;
}

// Sanitize nested objects for Firestore (strip undefined values recursively)
function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function clampStr(raw: unknown, maxLen: number, fallback = ''): string {
  const s = typeof raw === 'string' ? raw.trim() : String(raw ?? fallback).trim();
  return s.slice(0, maxLen);
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export async function upsertUserProfile(user: User): Promise<void> {
  if (!user.uid || !user.email) return;
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    let existsBefore = false;
    try {
      const snap = await getDocFromServer(ref);
      existsBefore = snap.exists();
    } catch {
      existsBefore = false;
    }

    const displayName = clampStr(user.displayName || user.email.split('@')[0], 140) || 'Auditor';
    const email = clampStr(user.email, 254);
    const photoUrl = user.photoURL ? clampStr(user.photoURL, 500) : undefined;

    if (!existsBefore) {
      await setDoc(
        ref,
        stripUndefined({
          uid: user.uid,
          email,
          displayName,
          ...(photoUrl ? { photoUrl } : {}),
          role: 'auditor',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    } else {
      await updateDoc(
        ref,
        stripUndefined({
          email,
          displayName,
          ...(photoUrl ? { photoUrl } : {}),
          updatedAt: serverTimestamp(),
        }),
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveCloudAudit(
  user: User,
  input: {
    name: string;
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
    forensicInvestigation?: ForensicInvestigationReport | null;
    status?: CloudAuditStatus;
  },
): Promise<string> {
  const auditId = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `audits/${auditId}`;
  const periodStart = Math.max(1990, Math.min(2035, Math.trunc(input.periodStart)));
  const periodEnd = Math.max(periodStart, Math.min(2035, Math.trunc(input.periodEnd)));

  const boundedProcesses = input.processes.slice(0, 250).map((p) => stripUndefined(p));
  const boundedFindings = input.findings.slice(0, 250).map((f) => stripUndefined(f));
  const boundedClauses = input.clauses.slice(0, 25).map((c) => stripUndefined(c));
  const boundedActions = input.priorityActions
    .slice(0, 10)
    .map((a) => clampStr(a, 500))
    .filter(Boolean);

  const highRiskCount = boundedProcesses.filter(
    (p) => p.riskLevel === 'Crítico' || p.riskLevel === 'Alto',
  ).length;
  const totalAmount = Math.max(
    0,
    boundedProcesses.reduce((s, p) => s + (Number(p.monto) || 0), 0),
  );

  const payload = stripUndefined({
    ownerId: user.uid,
    name: clampStr(input.name, 180) || 'Auditoría Basa43',
    country: clampStr(input.country, 100) || 'República Dominicana',
    saiBody: clampStr(input.saiBody, 240) || 'DGCP / Cámara de Cuentas',
    entityName: clampStr(input.entityName, 240) || 'Entidad Pública',
    entityTaxId: clampStr(input.entityTaxId, 80),
    ...(typeof input.unitCode === 'number' && input.unitCode >= 0
      ? { unitCode: Math.trunc(input.unitCode) }
      : {}),
    auditType: input.auditType,
    periodStart,
    periodEnd,
    processesCount: boundedProcesses.length,
    findingsCount: boundedFindings.length,
    highRiskCount,
    totalAmount,
    aiSynthesis: clampStr(input.aiSynthesis, 12000),
    priorityActions: boundedActions,
    clauses: boundedClauses,
    thresholds: stripUndefined(input.thresholds),
    processes: boundedProcesses,
    findings: boundedFindings,
    ...(input.forensicInvestigation
      ? { forensicInvestigation: stripUndefined(input.forensicInvestigation) }
      : {}),
    status: input.status || 'draft',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'audits', auditId), payload);
    return auditId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCloudAuditStatus(
  auditId: string,
  status: CloudAuditStatus,
): Promise<void> {
  const path = `audits/${auditId}`;
  try {
    await updateDoc(doc(db, 'audits', auditId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCloudAudit(auditId: string): Promise<void> {
  const path = `audits/${auditId}`;
  try {
    await deleteDoc(doc(db, 'audits', auditId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function subscribeUserAudits(
  uid: string,
  onData: (records: CloudAuditRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'audits';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc'),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: CloudAuditRecord[] = snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: d.id,
          ownerId: String(raw.ownerId || ''),
          name: String(raw.name || ''),
          country: String(raw.country || ''),
          saiBody: String(raw.saiBody || ''),
          entityName: String(raw.entityName || ''),
          entityTaxId: String(raw.entityTaxId || ''),
          unitCode: typeof raw.unitCode === 'number' ? raw.unitCode : undefined,
          auditType: (raw.auditType || 'forense_integral') as AuditTypeId,
          periodStart: Number(raw.periodStart || new Date().getFullYear()),
          periodEnd: Number(raw.periodEnd || new Date().getFullYear()),
          processesCount: Number(raw.processesCount || 0),
          findingsCount: Number(raw.findingsCount || 0),
          highRiskCount: Number(raw.highRiskCount || 0),
          totalAmount: Number(raw.totalAmount || 0),
          aiSynthesis: String(raw.aiSynthesis || ''),
          priorityActions: Array.isArray(raw.priorityActions) ? raw.priorityActions : [],
          clauses: Array.isArray(raw.clauses) ? raw.clauses : [],
          thresholds: raw.thresholds,
          processes: Array.isArray(raw.processes) ? raw.processes : [],
          findings: Array.isArray(raw.findings) ? raw.findings : [],
          forensicInvestigation: raw.forensicInvestigation || null,
          status: (raw.status || 'draft') as CloudAuditStatus,
          createdAtIso: toIsoString(raw.createdAt),
          updatedAtIso: toIsoString(raw.updatedAt),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    },
  );
}

export async function recordDriveSyncLog(
  user: User,
  input: {
    auditId?: string;
    fileName: string;
    driveFileId: string;
    mimeType: string;
    webViewLink: string;
    entityName: string;
  },
): Promise<string> {
  const logId = `drv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `driveSyncLogs/${logId}`;
  const safeLink =
    input.webViewLink && input.webViewLink.startsWith('https://')
      ? clampStr(input.webViewLink, 500)
      : `https://drive.google.com/file/d/${encodeURIComponent(input.driveFileId)}/view`;

  const payload = stripUndefined({
    ownerId: user.uid,
    ...(input.auditId ? { auditId: clampStr(input.auditId, 128) } : {}),
    fileName: clampStr(input.fileName, 240) || 'Expediente_Basa43',
    driveFileId: clampStr(input.driveFileId, 128),
    mimeType: clampStr(input.mimeType, 120) || 'application/octet-stream',
    webViewLink: safeLink,
    entityName: clampStr(input.entityName, 240) || 'Entidad Pública',
    createdAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'driveSyncLogs', logId), payload);
    return logId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export function subscribeDriveSyncLogs(
  uid: string,
  onData: (records: DriveSyncLogRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'driveSyncLogs';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: DriveSyncLogRecord[] = snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: d.id,
          ownerId: String(raw.ownerId || ''),
          auditId: raw.auditId ? String(raw.auditId) : undefined,
          fileName: String(raw.fileName || ''),
          driveFileId: String(raw.driveFileId || ''),
          mimeType: String(raw.mimeType || ''),
          webViewLink: String(raw.webViewLink || ''),
          entityName: String(raw.entityName || ''),
          createdAtIso: toIsoString(raw.createdAt),
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    },
  );
}
