import React, { useState } from 'react';
import {
  ArchiveRestore,
  Check,
  Edit3,
  FolderArchive,
  History,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AuditSnapshot } from '../types/audit';
import { formatMoney } from '../utils/auditEngine';

interface HistoryViewProps {
  snapshots: AuditSnapshot[];
  activeEntityName: string;
  activePeriodStart: number;
  activePeriodEnd: number;
  activeProcessesCount: number;
  onSaveCurrentSnapshot: (name: string) => void;
  onRestoreSnapshot: (id: string, saveCurrentFirst: boolean) => void;
  onRenameSnapshot: (id: string, newName: string) => void;
  onDeleteSnapshot: (id: string) => void;
  onDownloadSnapshotZip: (snapshot: AuditSnapshot) => void;
  onImportSnapshotJson: (file: File) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  snapshots,
  activeEntityName,
  activePeriodStart,
  activePeriodEnd,
  activeProcessesCount,
  onSaveCurrentSnapshot,
  onRestoreSnapshot,
  onRenameSnapshot,
  onDeleteSnapshot,
  onDownloadSnapshotZip,
  onImportSnapshotJson,
}) => {
  const defaultSuggestedName = `${activeEntityName.slice(0, 32)} · ${activePeriodStart}–${activePeriodEnd}`;
  const [snapshotName, setSnapshotName] = useState(defaultSuggestedName);
  const [saveBeforeSwitch, setSaveBeforeSwitch] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  React.useEffect(() => {
    setSnapshotName(`${activeEntityName.slice(0, 32)} · ${activePeriodStart}–${activePeriodEnd}`);
  }, [activeEntityName, activePeriodStart, activePeriodEnd]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = snapshotName.trim() || defaultSuggestedName;
    onSaveCurrentSnapshot(finalName);
  };

  const handleImportChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onImportSnapshotJson(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      {/* Save Current Session Snapshot */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-3">
            <History className="w-5 h-5 text-sky-700 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Guardar Snapshot de Auditoría Actual
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Almacena el estado completo de expedientes, normas, hallazgos y dictamen en el navegador para recuperarlo o alternar sesiones.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-300 cursor-pointer transition-colors whitespace-nowrap self-start sm:self-auto">
            <Upload className="w-4 h-4" />
            <span>Importar Snapshot (.JSON)</span>
            <input
              type="file"
              accept=".json"
              onChange={handleImportChange}
              className="hidden"
            />
          </label>
        </div>

        <form onSubmit={handleSave} className="flex flex-col md:flex-row gap-3 items-stretch md:items-end text-xs">
          <div className="flex-1">
            <label htmlFor="snapshot-name-input" className="block font-semibold text-slate-800 mb-1">
              Nombre del Snapshot ({activeProcessesCount} expedientes en sesión activa)
            </label>
            <input
              id="snapshot-name-input"
              type="text"
              required
              value={snapshotName}
              onChange={(e) => setSnapshotName(e.target.value)}
              placeholder="Ej. Auditoría INFOTEP 2016-2026 Cierre"
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Guardar en Historial</span>
          </button>
        </form>
      </section>

      {/* Saved Snapshots List */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Historial de Sesiones Guardadas ({snapshots.length})
            </h3>
            <p className="text-xs text-slate-600">
              Alterne entre auditorías previas, renómbrelas o descargue su expediente completo en ZIP.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={saveBeforeSwitch}
              onChange={(e) => setSaveBeforeSwitch(e.target.checked)}
              className="w-4 h-4 rounded text-sky-700"
            />
            <span>Auto-guardar sesión actual al alternar</span>
          </label>
        </div>

        {snapshots.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-600 space-y-2">
            <p className="font-semibold">Aún no hay snapshots guardados en el historial del navegador.</p>
            <p>
              Guarde la sesión actual arriba o cree una nueva auditoría multianual desde la Estación Forense.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-200">
            {snapshots.map((snap) => {
              const isEditing = editingId === snap.id;
              const dateLabel = new Date(snap.savedAt).toLocaleString('es-DO', {
                year: 'numeric',
                month: 'short',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <li
                  key={snap.id}
                  className="p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    {isEditing ? (
                      <div className="flex items-center gap-2 max-w-lg">
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          className="flex-1 px-3 py-1.5 bg-white border border-sky-500 rounded-lg text-xs font-semibold text-slate-900 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (editingName.trim()) {
                              onRenameSnapshot(snap.id, editingName.trim());
                            }
                            setEditingId(null);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-700 text-white"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Guardar</span>
                        </button>
                      </div>
                    ) : (
                      <h4 className="text-sm font-bold text-slate-900 truncate">{snap.name}</h4>
                    )}

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                      <span className="font-semibold text-slate-800">{snap.entityName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">ID: {snap.entityTaxId}</span>
                      <span aria-hidden="true">·</span>
                      <span>{snap.country}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Periodo {snap.periodStart}–{snap.periodEnd}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{dateLabel}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700 font-mono tabular-nums pt-0.5">
                      <span>{snap.processesCount} expedientes</span>
                      <span aria-hidden="true">·</span>
                      <span>{snap.findingsCount} hallazgos</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-red-700 font-semibold">
                        {snap.highRiskCount} crítico/alto
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-900">
                        Monto: {formatMoney(snap.totalAmount)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRestoreSnapshot(snap.id, saveBeforeSwitch)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 text-white transition-colors whitespace-nowrap"
                    >
                      <ArchiveRestore className="w-3.5 h-3.5" />
                      <span>Recuperar Sesión</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDownloadSnapshotZip(snap)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors whitespace-nowrap"
                    >
                      <FolderArchive className="w-3.5 h-3.5" />
                      <span>ZIP</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(snap.id);
                        setEditingName(snap.name);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 transition-colors whitespace-nowrap"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Renombrar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteSnapshot(snap.id)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold bg-white hover:bg-red-50 text-red-700 border border-slate-300 transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Eliminar</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
