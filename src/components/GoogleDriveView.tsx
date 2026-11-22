import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CloudUpload,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  HardDrive,
  LogOut,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { DriveSyncLogRecord } from '../types/audit';
import {
  deleteDriveFile,
  downloadDriveFileAsText,
  ensureBasa43Folder,
  isSafeDriveUrl,
  listDriveFiles,
  renameDriveFile,
  uploadFileToDrive,
  type DriveFileItem,
} from '../utils/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleDriveViewProps {
  user: User | null;
  accessToken: string | null;
  isAuthenticating: boolean;
  activeEntityName: string;
  activePeriodStart: number;
  activePeriodEnd: number;
  activeProcessesCount: number;
  driveSyncLogs: DriveSyncLogRecord[];
  onSignInGoogle: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onTokenExpired: () => void;
  onBuildCurrentDossier: () => Promise<{ blob: Blob; fileName: string; htmlReport: string; jsonSnapshot: string } | null>;
  onRecordDriveSync: (entry: {
    fileName: string;
    driveFileId: string;
    mimeType: string;
    webViewLink: string;
    entityName: string;
  }) => Promise<void>;
  onImportDriveText: (text: string, fileName: string) => void;
  onNotify: (message: string, tone: 'success' | 'warning' | 'error' | 'info') => void;
}

type PendingConfirmation =
  | { kind: 'delete'; file: DriveFileItem }
  | { kind: 'rename'; file: DriveFileItem; newName: string }
  | { kind: 'overwrite_upload'; mode: 'zip' | 'json' | 'html' };

function formatBytes(raw?: string): string {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 'Google Doc/Folder';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export const GoogleDriveView: React.FC<GoogleDriveViewProps> = ({
  user,
  accessToken,
  isAuthenticating,
  activeEntityName,
  activePeriodStart,
  activePeriodEnd,
  activeProcessesCount,
  driveSyncLogs,
  onSignInGoogle,
  onSignOut,
  onTokenExpired,
  onBuildCurrentDossier,
  onRecordDriveSync,
  onImportDriveText,
  onNotify,
}) => {
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [mimeFilter, setMimeFilter] = useState<
    'all' | 'spreadsheets' | 'documents' | 'archives' | 'folders'
  >('all');
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [renameTarget, setRenameTarget] = useState<DriveFileItem | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const handleLoadFiles = useCallback(async () => {
    if (!accessToken) return;
    setLoadingFiles(true);
    try {
      const list = await listDriveFiles({
        token: accessToken,
        query: searchQuery,
        mimeFilter,
        pageSize: 40,
      });
      setFiles(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error listando Google Drive';
      if (msg === 'DRIVE_AUTH_EXPIRED') {
        onTokenExpired();
        onNotify('La sesión temporal de Google Drive expiró. Vuelve a conectar con Google.', 'warning');
      } else {
        onNotify(msg, 'error');
      }
    } finally {
      setLoadingFiles(false);
    }
  }, [accessToken, mimeFilter, onNotify, onTokenExpired, searchQuery]);

  useEffect(() => {
    if (accessToken) {
      void handleLoadFiles();
    } else {
      setFiles([]);
    }
  }, [accessToken, mimeFilter]);

  const executeUploadToDrive = async (mode: 'zip' | 'json' | 'html') => {
    if (!accessToken) return;
    setUploading(true);
    try {
      const built = await onBuildCurrentDossier();
      if (!built) {
        onNotify('Carga expedientes reales en la Estación Forense antes de subir a Drive.', 'warning');
        return;
      }

      const folderId = await ensureBasa43Folder(accessToken);
      let fileName = built.fileName;
      let mimeType = 'application/zip';
      let content: Blob | string = built.blob;

      if (mode === 'json') {
        fileName = built.fileName.replace(/\.zip$/i, '.json');
        mimeType = 'application/json';
        content = built.jsonSnapshot;
      } else if (mode === 'html') {
        fileName = built.fileName.replace(/\.zip$/i, '_Informe.html');
        mimeType = 'text/html';
        content = built.htmlReport;
      }

      const uploaded = await uploadFileToDrive({
        token: accessToken,
        fileName,
        mimeType,
        content,
        parentFolderId: folderId,
      });

      const viewLink = isSafeDriveUrl(uploaded.webViewLink)
        ? uploaded.webViewLink
        : `https://drive.google.com/file/d/${encodeURIComponent(uploaded.id)}/view`;

      await onRecordDriveSync({
        fileName: uploaded.name || fileName,
        driveFileId: uploaded.id,
        mimeType: uploaded.mimeType || mimeType,
        webViewLink: viewLink,
        entityName: activeEntityName,
      });

      onNotify(`Subido a Google Drive ("Basa43 Auditorías"): ${uploaded.name}`, 'success');
      await handleLoadFiles();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error subiendo a Google Drive';
      if (msg === 'DRIVE_AUTH_EXPIRED') {
        onTokenExpired();
        onNotify('Vuelve a autorizar Google Drive para subir el expediente.', 'warning');
      } else {
        onNotify(msg, 'error');
      }
    } finally {
      setUploading(false);
    }
  };

  const handleImportFile = async (file: DriveFileItem) => {
    if (!accessToken) return;
    setImportingId(file.id);
    try {
      const { text, suggestedExtension } = await downloadDriveFileAsText({
        token: accessToken,
        file,
      });
      const finalName = file.name.includes('.') ? file.name : `${file.name}${suggestedExtension}`;
      onImportDriveText(text, finalName);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error importando archivo desde Drive';
      if (msg === 'DRIVE_AUTH_EXPIRED') {
        onTokenExpired();
        onNotify('Vuelve a conectar con Google para importar archivos.', 'warning');
      } else {
        onNotify(msg, 'error');
      }
    } finally {
      setImportingId(null);
    }
  };

  const handleConfirmAction = async () => {
    if (!pendingConfirm || !accessToken) {
      setPendingConfirm(null);
      return;
    }

    try {
      if (pendingConfirm.kind === 'delete') {
        await deleteDriveFile({
          token: accessToken,
          fileId: pendingConfirm.file.id,
        });
        onNotify(`Archivo eliminado de Google Drive: ${pendingConfirm.file.name}`, 'info');
        await handleLoadFiles();
      } else if (pendingConfirm.kind === 'rename') {
        await renameDriveFile({
          token: accessToken,
          fileId: pendingConfirm.file.id,
          newName: pendingConfirm.newName,
        });
        onNotify(`Archivo renombrado a "${pendingConfirm.newName}".`, 'success');
        setRenameTarget(null);
        await handleLoadFiles();
      } else if (pendingConfirm.kind === 'overwrite_upload') {
        await executeUploadToDrive(pendingConfirm.mode);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error ejecutando operación en Drive';
      if (msg === 'DRIVE_AUTH_EXPIRED') {
        onTokenExpired();
        onNotify('Token de Google Drive expirado. Vuelve a iniciar sesión.', 'warning');
      } else {
        onNotify(msg, 'error');
      }
    } finally {
      setPendingConfirm(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Connection & Account Status */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <HardDrive className="w-5 h-5 text-sky-700 mt-0.5 shrink-0" />
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Integración con Google Drive & Respaldo Documental
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Conecta tu cuenta Google para respaldar expedientes ZIP/JSON/HTML en tu carpeta{' '}
              <span className="font-semibold">Basa43 Auditorías</span> e importar matrices CSV, JSON (OCDS) o Google Sheets reales hacia la estación forense.
            </p>
            {user && (
              <p className="text-xs text-slate-700 mt-1.5 font-medium">
                Sesión Firebase: <span className="font-semibold text-slate-900">{user.displayName || user.email}</span>{' '}
                <span className="text-slate-500">({user.email})</span> ·{' '}
                <span className={accessToken ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                  {accessToken ? 'Google Drive conectado en memoria' : 'Token de Drive requerido para esta pestaña'}
                </span>
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!accessToken ? (
            <GoogleSignInButton
              onClick={() => void onSignInGoogle()}
              disabled={isAuthenticating}
              label={user ? 'Conectar Google Drive' : 'Sign in with Google'}
            />
          ) : (
            <button
              type="button"
              onClick={() => void handleLoadFiles()}
              disabled={loadingFiles}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
              <span>Actualizar Drive</span>
            </button>
          )}
          {user && (
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white hover:bg-red-50 text-red-700 border border-slate-300 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Cerrar Sesión</span>
            </button>
          )}
        </div>
      </section>

      {/* Upload Active Audit to Google Drive */}
      {accessToken && (
        <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Guardar Auditoría Activa en Google Drive ({activeProcessesCount} expedientes)
              </h3>
              <p className="text-xs text-slate-600">
                {activeEntityName} · Periodo {activePeriodStart}–{activePeriodEnd}
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500">Carpeta destino: /Basa43 Auditorías</span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={uploading || activeProcessesCount === 0}
              onClick={() => setPendingConfirm({ kind: 'overwrite_upload', mode: 'zip' })}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white whitespace-nowrap"
            >
              <CloudUpload className="w-4 h-4" />
              <span>{uploading ? 'Subiendo...' : 'Subir Expediente Completo (.ZIP)'}</span>
            </button>
            <button
              type="button"
              disabled={uploading || activeProcessesCount === 0}
              onClick={() => setPendingConfirm({ kind: 'overwrite_upload', mode: 'html' })}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              <span>Subir Informe Ejecutivo (.HTML)</span>
            </button>
            <button
              type="button"
              disabled={uploading || activeProcessesCount === 0}
              onClick={() => setPendingConfirm({ kind: 'overwrite_upload', mode: 'json' })}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-800 border border-slate-300 whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              <span>Subir Snapshot (.JSON)</span>
            </button>
          </div>
        </section>
      )}

      {/* Drive File Explorer */}
      {accessToken && (
        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-sky-700" />
              <h3 className="text-sm font-bold text-slate-900">
                Explorador de Archivos en Google Drive ({files.length})
              </h3>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleLoadFiles();
              }}
              className="flex flex-wrap items-center gap-2 text-xs"
            >
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar archivo en Drive..."
                  className="pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-900 w-56 focus:ring-2 focus:ring-sky-600 focus:outline-none"
                />
              </div>
              <select
                value={mimeFilter}
                onChange={(e) =>
                  setMimeFilter(
                    e.target.value as 'all' | 'spreadsheets' | 'documents' | 'archives' | 'folders',
                  )
                }
                className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-800 font-medium"
              >
                <option value="all">Todos los archivos</option>
                <option value="spreadsheets">Hojas de cálculo / CSV</option>
                <option value="archives">JSON / ZIP</option>
                <option value="documents">Documentos / PDF</option>
                <option value="folders">Carpetas</option>
              </select>
              <button
                type="submit"
                disabled={loadingFiles}
                className="px-3.5 py-1.5 rounded-lg font-semibold bg-sky-700 hover:bg-sky-800 text-white whitespace-nowrap"
              >
                Buscar
              </button>
            </form>
          </div>

          {loadingFiles ? (
            <div className="p-8 text-center text-xs text-slate-600">
              Consultando archivos reales en Google Drive...
            </div>
          ) : files.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-600">
              No se encontraron archivos con el filtro actual en tu Google Drive.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-4 font-semibold">Nombre</th>
                    <th className="py-2.5 px-4 font-semibold">Tipo</th>
                    <th className="py-2.5 px-4 font-semibold">Tamaño</th>
                    <th className="py-2.5 px-4 font-semibold">Modificado</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {files.map((file) => {
                    const isImportable =
                      file.mimeType === 'application/vnd.google-apps.spreadsheet' ||
                      file.mimeType === 'text/csv' ||
                      file.mimeType === 'application/json' ||
                      /\.(csv|tsv|json|txt)$/i.test(file.name);

                    return (
                      <tr key={file.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 font-semibold text-slate-900 max-w-xs truncate">
                          {file.name}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 font-mono text-[11px]">
                          {file.mimeType.replace('application/vnd.google-apps.', 'g-apps/')}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 font-mono tabular-nums">
                          {formatBytes(file.size)}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 font-mono tabular-nums">
                          {file.modifiedTime ? file.modifiedTime.slice(0, 10) : '-'}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            {isImportable && (
                              <button
                                type="button"
                                disabled={importingId === file.id}
                                onClick={() => void handleImportFile(file)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold bg-sky-700 hover:bg-sky-800 text-white whitespace-nowrap"
                              >
                                <FileSpreadsheet className="w-3 h-3" />
                                <span>{importingId === file.id ? 'Importando...' : 'Auditar'}</span>
                              </button>
                            )}
                            {isSafeDriveUrl(file.webViewLink) && (
                              <a
                                href={file.webViewLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 whitespace-nowrap"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Abrir</span>
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setRenameTarget(file);
                                setRenameDraft(file.name);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300"
                              title="Renombrar en Drive"
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingConfirm({ kind: 'delete', file })}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-white hover:bg-red-50 text-red-700 border border-slate-300"
                              title="Eliminar de Drive"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Firestore History of Files Synced to Google Drive */}
      {user && (
        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
            <h3 className="text-sm font-bold text-slate-900">
              Bitácora en Nube (Firestore) de Expedientes Enviados a Drive ({driveSyncLogs.length})
            </h3>
          </div>
          {driveSyncLogs.length === 0 ? (
            <div className="p-6 text-xs text-slate-600 text-center">
              Aún no hay envíos registrados en Firestore para esta cuenta.
            </div>
          ) : (
            <ul className="divide-y divide-slate-200 text-xs">
              {driveSyncLogs.map((log) => (
                <li key={log.id} className="px-5 py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">{log.fileName}</p>
                    <p className="text-slate-600 mt-0.5">
                      {log.entityName} · <span className="font-mono">{log.createdAtIso.slice(0, 16).replace('T', ' ')}</span>
                    </p>
                  </div>
                  {isSafeDriveUrl(log.webViewLink) && (
                    <a
                      href={log.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold bg-slate-100 hover:bg-slate-200 text-slate-900 shrink-0 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Ver en Drive</span>
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Rename Draft Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full border border-slate-200 shadow-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Renombrar archivo en Google Drive</h3>
            <p className="text-xs text-slate-600">
              Archivo actual: <span className="font-semibold">{renameTarget.name}</span>
            </p>
            <input
              type="text"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-900"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 text-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!renameDraft.trim()) return;
                  setPendingConfirm({
                    kind: 'rename',
                    file: renameTarget,
                    newName: renameDraft.trim(),
                  });
                }}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-sky-700 text-white"
              >
                Continuar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Explicit Confirmation Dialog for Drive Mutations / Deletions */}
      {pendingConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {pendingConfirm.kind === 'delete'
                    ? 'Confirmar eliminación permanente en Google Drive'
                    : pendingConfirm.kind === 'rename'
                      ? 'Confirmar cambio de nombre en Google Drive'
                      : 'Confirmar escritura en Google Drive'}
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  {pendingConfirm.kind === 'delete' &&
                    `¿Deseas eliminar "${pendingConfirm.file.name}" (ID: ${pendingConfirm.file.id}) de Google Drive? Esta acción no se puede deshacer desde Basa43.`}
                  {pendingConfirm.kind === 'rename' &&
                    `¿Deseas renombrar "${pendingConfirm.file.name}" a "${pendingConfirm.newName}" en tu Google Drive?`}
                  {pendingConfirm.kind === 'overwrite_upload' &&
                    `Se creará/subirá el archivo de auditoría (${pendingConfirm.mode.toUpperCase()}) de "${activeEntityName}" dentro de la carpeta "Basa43 Auditorías" en tu Google Drive.`}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmAction()}
                className={`px-4 py-2 rounded-lg text-xs font-semibold text-white ${
                  pendingConfirm.kind === 'delete'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-sky-700 hover:bg-sky-800'
                }`}
              >
                {pendingConfirm.kind === 'delete' ? 'Eliminar de Drive' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
