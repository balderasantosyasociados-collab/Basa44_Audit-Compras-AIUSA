import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FolderArchive,
  GitBranch,
  LogOut,
  RefreshCw,
  Rocket,
  Server,
} from 'lucide-react';

interface IacFileEntry {
  path: string;
  category: 'Docker' | 'Kubernetes' | 'Terraform' | 'CI/CD' | 'Streamlit' | 'Docs';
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

interface GithubStatusSnapshot {
  serverTokenConfigured: boolean;
  serverOwner: string | null;
  oauthConfigured: boolean;
  oauthConnected: boolean;
  login: string | null;
  avatarUrl: string | null;
  callbackUrl: string;
}

interface GithubPublishResult {
  status: string;
  repoFullName: string;
  repoUrl: string;
  branch: string;
  filesCount: number;
  commitSha: string;
  streamlitAppPath: string;
  streamlitDeployUrl: string;
}

function isSafeHttpsUrl(raw?: string): raw is string {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

export const InfrastructureView: React.FC = () => {
  const [files, setFiles] = useState<IacFileEntry[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('Todos');
  const [activePath, setActivePath] = useState<string>('');
  const [copiedPath, setCopiedPath] = useState<string>('');
  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [ghStatus, setGhStatus] = useState<GithubStatusSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [repoName, setRepoName] = useState<string>('basa43-auditoria-compras-publicas');
  const [repoVisibility, setRepoVisibility] = useState<'private' | 'public'>('public');
  const [isPublishingGh, setIsPublishingGh] = useState<boolean>(false);
  const [publishResult, setPublishResult] = useState<GithubPublishResult | null>(null);
  const [publishError, setPublishError] = useState<string>('');
  const [copiedGitCmd, setCopiedGitCmd] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  const loadInfrastructureState = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [iacRes, healthRes, readyRes, ghRes] = await Promise.all([
        fetch('/api/iac/catalog'),
        fetch('/api/healthz'),
        fetch('/api/readyz'),
        fetch('/api/github/status'),
      ]);

      if (!iacRes.ok) throw new Error('No se pudo cargar el catálogo de infraestructura');
      const iacJson = await iacRes.json();
      const catalog: IacFileEntry[] = Array.isArray(iacJson.files) ? iacJson.files : [];
      setFiles(catalog);
      setActivePath((prev) => prev || (catalog.length > 0 ? catalog[0].path : ''));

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

      if (ghRes.ok) {
        const ghJson = (await ghRes.json()) as GithubStatusSnapshot;
        setGhStatus(ghJson);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error consultando infraestructura');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInfrastructureState();
  }, [loadInfrastructureState]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (
        origin !== window.location.origin &&
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost')
      ) {
        return;
      }
      if (event.data?.type === 'GITHUB_OAUTH_SUCCESS') {
        void loadInfrastructureState();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [loadInfrastructureState]);

  const handleConnectGithubOAuth = async () => {
    setPublishError('');
    try {
      const res = await fetch('/api/auth/github/url');
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setPublishError(
          data.error || 'Configura GITHUB_CLIENT_ID y GITHUB_CLIENT_SECRET en Settings > Secrets.',
        );
        return;
      }
      const popup = window.open(data.url, 'github_oauth_popup', 'width=620,height=720');
      if (!popup) {
        setPublishError('El navegador bloqueó la ventana emergente de GitHub. Permite popups para continuar.');
      }
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Error iniciando OAuth de GitHub.');
    }
  };

  const handleDisconnectGithub = async () => {
    await fetch('/api/github/disconnect', { method: 'POST' });
    await loadInfrastructureState();
  };

  const handleCreateAndPushGithub = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishError('');
    setPublishResult(null);
    setIsPublishingGh(true);
    try {
      const res = await fetch('/api/github/create-and-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoName: repoName.trim(),
          visibility: repoVisibility,
        }),
      });
      const json = (await res.json()) as GithubPublishResult & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'No se pudo publicar en GitHub.');
      }
      setPublishResult(json);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Error creando repositorio en GitHub.');
    } finally {
      setIsPublishingGh(false);
    }
  };

  const categories = ['Todos', 'Streamlit', 'Terraform', 'Kubernetes', 'Docker', 'CI/CD', 'Docs'];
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

  const githubReady = Boolean(ghStatus?.serverTokenConfigured || ghStatus?.oauthConnected);
  const ownerPreview = ghStatus?.login || 'tu-usuario';
  const liveStreamlitUrl = `https://share.streamlit.io/deploy?repository=${encodeURIComponent(
    `${ownerPreview}/${repoName.trim() || 'basa43-auditoria-compras-publicas'}`,
  )}&branch=main&mainModule=${encodeURIComponent('streamlit/app.py')}`;

  return (
    <div className="space-y-6">
      {/* Live Runtime Probes + Full System ZIP Download */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-3">
            <Cloud className="w-5 h-5 text-sky-700 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Infraestructura Cloud, Kubernetes (HPA), Terraform & Streamlit
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Verificación de sondas en vivo (/api/healthz y /api/readyz) y descarga completa del sistema + IaC + Streamlit para PC o celular.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
            <a
              href="/api/export/system-zip"
              download="basa43-sistema-full-produccion.zip"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 text-white transition-colors whitespace-nowrap"
            >
              <FolderArchive className="w-4 h-4" />
              <span>Descargar Sistema Full + Streamlit (.ZIP)</span>
            </a>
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

      {/* Automated GitHub Creation & Streamlit Cloud Full Deployment */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-3">
            <GitBranch className="w-5 h-5 text-sky-700 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Crear Repositorio GitHub y Desplegar Streamlit Automáticamente (Full Producción)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Crea el repositorio vía GitHub API, sube todo el sistema (React, Express, Firebase, Terraform, Kubernetes y <code className="font-mono">streamlit/app.py</code>) y genera el enlace directo de despliegue a Streamlit Community Cloud.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {ghStatus?.oauthConfigured && !ghStatus.oauthConnected && (
              <button
                type="button"
                onClick={() => void handleConnectGithubOAuth()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white whitespace-nowrap"
              >
                <GitBranch className="w-3.5 h-3.5" />
                <span>Conectar GitHub (OAuth)</span>
              </button>
            )}
            {ghStatus?.oauthConnected && (
              <button
                type="button"
                onClick={() => void handleDisconnectGithub()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white hover:bg-red-50 text-red-700 border border-slate-300 whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Desconectar @{ghStatus.login}</span>
              </button>
            )}
          </div>
        </div>

        {/* Auth Status Banner */}
        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="font-semibold text-slate-900">Estado de Publicación Automática GitHub: </span>
            {githubReady ? (
              <span className="text-emerald-700 font-semibold">
                Listo para crear y publicar {ghStatus?.login ? `en cuenta @${ghStatus.login}` : 'vía GITHUB_TOKEN'}
              </span>
            ) : (
              <span className="text-amber-800 font-medium">
                Requiere <code className="font-mono">GITHUB_TOKEN</code> (con permiso <code className="font-mono">repo</code>) o <code className="font-mono">GITHUB_CLIENT_ID</code>/<code className="font-mono">GITHUB_CLIENT_SECRET</code> en Settings &gt; Secrets.
              </span>
            )}
            {ghStatus?.callbackUrl && (
              <p className="text-[11px] text-slate-500 mt-1 font-mono break-all">
                OAuth Callback URL: {ghStatus.callbackUrl}
              </p>
            )}
          </div>
          {isSafeHttpsUrl(liveStreamlitUrl) && (
            <a
              href={liveStreamlitUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 whitespace-nowrap shrink-0"
            >
              <Rocket className="w-3.5 h-3.5 text-sky-700" />
              <span>Abrir Streamlit Deploy</span>
            </a>
          )}
        </div>

        <form onSubmit={(e) => void handleCreateAndPushGithub(e)} className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end text-xs">
          <div className="lg:col-span-6">
            <label className="block font-semibold text-slate-700 mb-1">
              Nombre del Repositorio en GitHub
            </label>
            <input
              type="text"
              required
              pattern="^[a-zA-Z0-9._-]+$"
              value={repoName}
              onChange={(e) => setRepoName(e.target.value)}
              placeholder="basa43-auditoria-compras-publicas"
              className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-slate-50 text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </div>
          <div className="lg:col-span-3">
            <label className="block font-semibold text-slate-700 mb-1">Visibilidad</label>
            <select
              value={repoVisibility}
              onChange={(e) => setRepoVisibility(e.target.value as 'private' | 'public')}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-slate-50 text-slate-900 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
            >
              <option value="public">Público (Requerido Streamlit Cloud Free)</option>
              <option value="private">Privado</option>
            </select>
          </div>
          <div className="lg:col-span-3">
            <button
              type="submit"
              disabled={isPublishingGh}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg font-semibold bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white whitespace-nowrap"
            >
              <Rocket className="w-4 h-4" />
              <span>{isPublishingGh ? 'Creando y Subiendo...' : 'Crear GitHub + Streamlit'}</span>
            </button>
          </div>
        </form>

        {publishError && (
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
            {publishError}
          </div>
        )}

        {publishResult && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 font-bold text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-700" />
              <span>
                Repositorio creado y publicado: {publishResult.repoFullName} ({publishResult.filesCount} archivos en rama {publishResult.branch})
              </span>
            </div>
            <p className="text-emerald-800 font-mono text-[11px]">
              Commit SHA: {publishResult.commitSha} · Módulo Streamlit: {publishResult.streamlitAppPath}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {isSafeHttpsUrl(publishResult.repoUrl) && (
                <a
                  href={publishResult.repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold bg-slate-900 hover:bg-slate-800 text-white whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Abrir Repositorio GitHub</span>
                </a>
              )}
              {isSafeHttpsUrl(publishResult.streamlitDeployUrl) && (
                <a
                  href={publishResult.streamlitDeployUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold bg-sky-700 hover:bg-sky-800 text-white whitespace-nowrap"
                >
                  <Rocket className="w-3.5 h-3.5" />
                  <span>Desplegar en Streamlit Cloud Ahora</span>
                </a>
              )}
            </div>
          </div>
        )}

        {/* Local Script Fallback */}
        <div className="pt-2 border-t border-slate-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-600">
              Alternativa local desde ZIP: incluye <code className="font-mono text-slate-800">scripts/publish-github.sh</code>,{' '}
              <code className="font-mono text-slate-800">streamlit/app.py</code> y <code className="font-mono text-slate-800">.github/workflows/ci-cd.yml</code>.
            </span>
            <button
              type="button"
              onClick={async () => {
                const slug = `${ownerPreview}/${repoName.trim() || 'basa43-auditoria-compras-publicas'}`;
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
                  <span>Copiar comando CLI</span>
                </>
              )}
            </button>
          </div>

          <pre className="p-3.5 rounded-lg bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
            <code>{`unzip basa43-sistema-full-produccion.zip -d basa43-auditoria && cd basa43-auditoria
bash scripts/publish-github.sh ${ownerPreview}/${repoName.trim() || 'basa43-auditoria-compras-publicas'} ${repoVisibility}
# Ejecutar Streamlit local: cd streamlit && pip install -r requirements.txt && streamlit run app.py`}</code>
          </pre>
        </div>
      </section>

      {/* Real IaC & Streamlit Files Explorer */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-sky-700 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900">
              Manifiestos de Producción & Streamlit ({files.length} archivos en el repositorio)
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
