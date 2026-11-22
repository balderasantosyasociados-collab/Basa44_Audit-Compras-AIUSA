import React, { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  FolderArchive,
  GitBranch,
  RefreshCw,
  Server,
} from 'lucide-react';

interface IacFileEntry {
  path: string;
  category: 'Docker' | 'Kubernetes' | 'Terraform' | 'CI/CD' | 'Docs';
  content: string;
}

interface HealthSnapshot {
  status: string;
  uptimeSeconds: number;
  timestamp: string;
  geminiConfigured: boolean;
  readyStatus: string;
  mode: string;
}

export const InfrastructureView: React.FC = () => {
  const [files, setFiles] = useState<IacFileEntry[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('Todos');
  const [activePath, setActivePath] = useState<string>('');
  const [copiedPath, setCopiedPath] = useState<string>('');
  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [downloadingSystemZip, setDownloadingSystemZip] = useState<boolean>(false);
  const [githubRepoSlug, setGithubRepoSlug] = useState<string>('balderasantosyasociados/basa43-auditoria-compras-publicas');
  const [copiedGitCmd, setCopiedGitCmd] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  const loadInfrastructureState = async () => {
    setLoading(true);
    setError('');
    try {
      const [iacRes, healthRes, readyRes] = await Promise.all([
        fetch('/api/iac/catalog'),
        fetch('/api/healthz'),
        fetch('/api/readyz'),
      ]);

      if (!iacRes.ok) throw new Error('No se pudo cargar el catálogo de infraestructura');
      const iacJson = await iacRes.json();
      const catalog: IacFileEntry[] = Array.isArray(iacJson.files) ? iacJson.files : [];
      setFiles(catalog);
      if (catalog.length > 0 && !activePath) {
        setActivePath(catalog[0].path);
      }

      const hData = healthRes.ok ? await healthRes.json() : null;
      const rData = readyRes.ok ? await readyRes.json() : null;
      if (hData && rData) {
        setHealth({
          status: hData.status,
          uptimeSeconds: hData.uptimeSeconds,
          timestamp: hData.timestamp,
          geminiConfigured: Boolean(hData.geminiConfigured),
          readyStatus: rData.status,
          mode: rData.mode,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error consultando infraestructura');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadInfrastructureState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const categories = ['Todos', 'Terraform', 'Kubernetes', 'Docker', 'CI/CD', 'Docs'];
  const visibleFiles = files.filter(
    (f) => selectedCategory === 'Todos' || f.category === selectedCategory,
  );
  const activeFile =
    visibleFiles.find((f) => f.path === activePath) || visibleFiles[0] || null;

  const handleCopy = async (file: IacFileEntry) => {
    try {
      await navigator.clipboard.writeText(file.content);
      setCopiedPath(file.path);
      setTimeout(() => setCopiedPath(''), 2000);
    } catch {
      // Clipboard API fallback ignored if denied
    }
  };

  const handleDownloadSingle = (file: IacFileEntry) => {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.path.split('/').pop() || 'manifest.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  };

  const handleDownloadSystemZip = async () => {
    setDownloadingSystemZip(true);
    setError('');
    try {
      const res = await fetch('/api/export/system-zip');
      if (!res.ok) throw new Error('No se pudo generar el ZIP del sistema completo');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'basa43-sistema-full-produccion.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error descargando ZIP del sistema');
    } finally {
      setDownloadingSystemZip(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Runtime Probes + Full System ZIP Download */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-3">
            <Cloud className="w-5 h-5 text-sky-700 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Infraestructura Cloud, Kubernetes (HPA) y Terraform IaC
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Verificación de sondas en vivo (/api/healthz y /api/readyz) y descarga completa del sistema + IaC para PC o celular.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
            <button
              type="button"
              onClick={() => void handleDownloadSystemZip()}
              disabled={downloadingSystemZip}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white transition-colors whitespace-nowrap"
            >
              <FolderArchive className="w-4 h-4" />
              <span>
                {downloadingSystemZip
                  ? 'Empaquetando ZIP...'
                  : 'Descargar Sistema Full + IaC (.ZIP)'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void loadInfrastructureState()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-300 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualizar Sondas</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="p-4">
            <span className="text-xs font-medium text-slate-500 block">Sonda Liveness (/api/healthz)</span>
            <span className="text-sm font-bold text-slate-900 font-mono mt-1 block">
              {health ? health.status.toUpperCase() : loading ? 'Consultando...' : 'No disponible'}
            </span>
          </div>
          <div className="p-4">
            <span className="text-xs font-medium text-slate-500 block">Sonda Readiness (/api/readyz)</span>
            <span className="text-sm font-bold text-slate-900 font-mono mt-1 block">
              {health ? `${health.readyStatus.toUpperCase()} (${health.mode})` : loading ? 'Consultando...' : 'No disponible'}
            </span>
          </div>
          <div className="p-4">
            <span className="text-xs font-medium text-slate-500 block">Motor Gemini Servidor</span>
            <span className="text-sm font-bold text-slate-900 mt-1 block">
              {health
                ? health.geminiConfigured
                  ? 'Conectado vía process.env'
                  : 'Clave pendiente en Secrets'
                : '—'}
            </span>
          </div>
          <div className="p-4">
            <span className="text-xs font-medium text-slate-500 block">Tiempo Activo (Uptime)</span>
            <span className="text-sm font-bold text-slate-900 font-mono tabular-nums mt-1 block">
              {health ? `${health.uptimeSeconds}s` : '—'}
            </span>
          </div>
        </div>
      </section>

      {/* GitHub Full Publication Guide */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-3">
            <GitBranch className="w-5 h-5 text-sky-700 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Publicación en GitHub Full (Repositorio + CI/CD + IaC)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Descargue el ZIP final y ejecute el script incluido para crear y subir el repositorio completo con GitHub Actions hacia GKE.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleDownloadSystemZip()}
            disabled={downloadingSystemZip}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white transition-colors whitespace-nowrap self-start md:self-auto"
          >
            <FolderArchive className="w-3.5 h-3.5" />
            <span>Descargar ZIP Final (.ZIP)</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-5">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Usuario / Repositorio destino en GitHub
            </label>
            <input
              type="text"
              value={githubRepoSlug}
              onChange={(e) => setGithubRepoSlug(e.target.value)}
              placeholder="usuario/basa43-auditoria-compras-publicas"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-slate-50 text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </div>
          <div className="lg:col-span-7 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-600">
              Incluye <code className="font-mono text-slate-800">scripts/publish-github.sh</code>,{' '}
              <code className="font-mono text-slate-800">scripts/publish-github.ps1</code> y{' '}
              <code className="font-mono text-slate-800">.github/workflows/ci-cd.yml</code>.
            </span>
            <button
              type="button"
              onClick={async () => {
                const slug = githubRepoSlug.trim() || 'usuario/basa43-auditoria-compras-publicas';
                const cmd = `unzip basa43-sistema-full-produccion.zip -d basa43-auditoria && cd basa43-auditoria && bash scripts/publish-github.sh ${slug}`;
                try {
                  await navigator.clipboard.writeText(cmd);
                  setCopiedGitCmd(true);
                  setTimeout(() => setCopiedGitCmd(false), 2000);
                } catch {
                  // Ignore clipboard failure
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-300 transition-colors whitespace-nowrap"
            >
              {copiedGitCmd ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Comando copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar comando GitHub</span>
                </>
              )}
            </button>
          </div>
        </div>

        <pre className="p-3.5 rounded-lg bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
          <code>{`unzip basa43-sistema-full-produccion.zip -d basa43-auditoria && cd basa43-auditoria
bash scripts/publish-github.sh ${githubRepoSlug.trim() || 'usuario/basa43-auditoria-compras-publicas'}`}</code>
        </pre>
      </section>

      {/* Real IaC Files Explorer */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-sky-700 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900">
              Manifiestos de Producción ({files.length} archivos en el repositorio)
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  selectedCategory === cat
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[420px]">
          <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 divide-y divide-slate-200 max-h-[540px] overflow-y-auto">
            {visibleFiles.map((f) => {
              const isSelected = activeFile?.path === f.path;
              return (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setActivePath(f.path)}
                  className={`w-full px-4 py-3 text-left transition-colors flex items-center justify-between gap-2 ${
                    isSelected ? 'bg-sky-50 text-sky-900 font-bold' : 'bg-white hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <span className="font-mono text-xs truncate">{f.path}</span>
                  <span className="text-[11px] text-slate-500 shrink-0">{f.category}</span>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8 flex flex-col bg-slate-950 text-slate-100">
            {activeFile ? (
              <>
                <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-900">
                  <span className="font-mono text-xs font-semibold text-slate-200 truncate">
                    {activeFile.path}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopy(activeFile)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 transition-colors"
                    >
                      {copiedPath === activeFile.path ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadSingle(activeFile)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-sky-700 hover:bg-sky-600 text-white transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Descargar</span>
                    </button>
                  </div>
                </div>
                <pre className="p-4 text-xs font-mono leading-relaxed overflow-auto max-h-[480px] text-slate-200">
                  <code>{activeFile.content}</code>
                </pre>
              </>
            ) : (
              <div className="p-8 text-center text-xs text-slate-400">
                Seleccione un manifiesto para inspeccionar su contenido.
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
