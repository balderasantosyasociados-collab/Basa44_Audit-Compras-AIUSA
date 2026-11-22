import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Server } from 'node:http';
import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import JSZip from 'jszip';
import { z } from 'zod';

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const WORKSPACE_ROOT = path.resolve(process.cwd());

const ALLOWED_IAC_DIRS = ['k8s', 'terraform', '.github/workflows', 'scripts', 'streamlit', 'streamlit/.streamlit'] as const;
const ALLOWED_IAC_ROOT_FILES = ['Dockerfile', '.dockerignore', 'docker-compose.yml', 'DEPLOYMENT.md', 'README.md'] as const;

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown, fallbackMessage: string): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : fallbackMessage;
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED') || raw.toLowerCase().includes('quota')) {
    return {
      status: 429,
      message:
        'Cuota o límite de solicitudes de Gemini API excedido temporalmente. Los datos reales oficiales de DGCP se mantienen cargados; verifique el plan/cuota en Settings > Secrets o reintente más tarde.',
    };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('401') || raw.includes('403')) {
    return {
      status: 401,
      message: 'GEMINI_API_KEY inválida o sin permisos. Verifique la clave en Settings > Secrets.',
    };
  }
  return { status: 502, message: raw || fallbackMessage };
}

const DGCP_API_BASE = 'https://datosabiertos.dgcp.gob.do/api-dgcp/v1';

const LawsRequestSchema = z.object({
  country: z.string().trim().min(2, 'País inválido').max(120, 'Nombre de país demasiado largo'),
});

const DgcpInvestigateSchema = z.object({
  unitCode: z.number().int().min(1).max(999999),
  startYear: z.number().int().min(2000).max(2030),
  endYear: z.number().int().min(2000).max(2030),
  maxRecords: z.number().int().min(10).max(400).optional(),
});

const ForensicInvestigateSchema = z.object({
  country: z.string().trim().min(2).max(120),
  saiBody: z.string().trim().min(2).max(240),
  entityName: z.string().trim().min(2).max(240),
  entityTaxId: z.string().trim().max(80),
  auditType: z.enum([
    'forense_integral',
    'cumplimiento_normativo',
    'financiera_presupuestaria',
    'desempeno_eficiencia',
    'ti_datos_ocds',
    'control_interno_nobaci',
  ]),
  auditTypeLabel: z.string().trim().min(2).max(140),
  periodStart: z.number().int().min(1990).max(2030),
  periodEnd: z.number().int().min(1990).max(2030),
  processesCount: z.number().int().min(0).max(5000),
  totalAmount: z.number().min(0),
  sampleProcesses: z
    .array(
      z.object({
        codigo: z.string(),
        modalidad: z.string(),
        monto: z.number(),
        presupuesto: z.number(),
        proveedor: z.string(),
        rnc: z.string(),
        riskLevel: z.string(),
        fechaPub: z.string(),
        plannedPacc: z.boolean().optional(),
        supplierStatus: z.string().optional(),
      }),
    )
    .max(40),
  realFindingsSummary: z
    .array(
      z.object({
        codigo: z.string(),
        severity: z.string(),
        title: z.string(),
        condition: z.string(),
      }),
    )
    .max(60),
});

const AuditSynthesisSchema = z.object({
  country: z.string().trim().min(2).max(120),
  saiBody: z.string().trim().min(2).max(240),
  entityName: z.string().trim().min(2).max(240),
  entityTaxId: z.string().trim().max(80),
  auditTypeLabel: z.string().trim().max(140).optional(),
  processes: z
    .array(
      z.object({
        codigo: z.string(),
        modalidad: z.string(),
        monto: z.number(),
        presupuesto: z.number(),
        riskScore: z.number(),
        riskLevel: z.string(),
        weaknessesCount: z.number(),
      }),
    )
    .max(500),
  findings: z
    .array(
      z.object({
        codigo: z.string(),
        severity: z.string(),
        title: z.string(),
        criterion: z.string(),
        condition: z.string(),
      }),
    )
    .max(500),
});

interface DgcpEntityRecord {
  unitCode: number;
  name: string;
  acronym: string;
  type: string;
  status: string;
  chapterCode?: string;
}

interface DgcpSupplierInfo {
  rnc: string;
  razonSocial: string;
  estado: string;
  fechaCreacion?: string;
  provee?: string;
}

let cachedEntities: { expiresAt: number; data: DgcpEntityRecord[] } | null = null;
const supplierCache = new Map<string, { expiresAt: number; data: DgcpSupplierInfo }>();

function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function mapDgcpModality(rawModality: unknown): 'Compra Directa' | 'Compra Menor' | 'Comparación de Precios' | 'Licitación Pública' {
  const s = String(rawModality || '').toLowerCase();
  if (s.includes('umbral') || s.includes('direct')) return 'Compra Directa';
  if (s.includes('menor')) return 'Compra Menor';
  if (s.includes('compar')) return 'Comparación de Precios';
  if (s.includes('licit')) return 'Licitación Pública';
  return 'Compra Menor';
}

async function fetchDgcpEntities(): Promise<DgcpEntityRecord[]> {
  if (cachedEntities && cachedEntities.expiresAt > Date.now()) {
    return cachedEntities.data;
  }
  const resp = await fetch(`${DGCP_API_BASE}/unidades_compra?limit=1500`, {
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) {
    throw new Error(`DGCP unidades_compra respondió HTTP ${resp.status}`);
  }
  const json = (await resp.json()) as {
    payload?: { content?: Array<Record<string, unknown>> };
  };
  const rawList = json?.payload?.content || [];
  const mapped: DgcpEntityRecord[] = rawList
    .map((u) => ({
      unitCode: Number(u.codigo_unidad_compra),
      name: String(u.unidad_compra || '').trim(),
      acronym: String(u.acronimo || '').trim(),
      type: String(u.tipo || 'Institución').trim(),
      status: String(u.estado || '').trim(),
      chapterCode: u.codigo_capitulo ? String(u.codigo_capitulo) : undefined,
    }))
    .filter((e) => Number.isFinite(e.unitCode) && e.unitCode > 0 && Boolean(e.name));

  // Prioritize INFOTEP (581) and active institutions first
  mapped.sort((a, b) => {
    if (a.unitCode === 581) return -1;
    if (b.unitCode === 581) return 1;
    const aActive = a.status.toUpperCase() === 'ACTIVA' ? 0 : 1;
    const bActive = b.status.toUpperCase() === 'ACTIVA' ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    return a.name.localeCompare(b.name, 'es');
  });

  cachedEntities = {
    expiresAt: Date.now() + 30 * 60 * 1000,
    data: mapped,
  };
  return mapped;
}

async function fetchDgcpSupplierByRpe(rpe: string): Promise<DgcpSupplierInfo | null> {
  const cleanRpe = rpe.replace(/[^0-9]/g, '');
  if (!cleanRpe) return null;

  const cached = supplierCache.get(cleanRpe);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const resp = await fetch(`${DGCP_API_BASE}/proveedores?rpe=${encodeURIComponent(cleanRpe)}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      payload?: { content?: Array<Record<string, unknown>> };
    };
    const item = json?.payload?.content?.[0];
    if (!item) return null;
    const info: DgcpSupplierInfo = {
      rnc: String(item.numero_documento || cleanRpe),
      razonSocial: String(item.razon_social || ''),
      estado: String(item.estado || 'Desconocido'),
      fechaCreacion: item.fecha_creacion_empresa ? String(item.fecha_creacion_empresa).slice(0, 10) : undefined,
      provee: item.provee ? String(item.provee) : undefined,
    };
    supplierCache.set(cleanRpe, {
      expiresAt: Date.now() + 60 * 60 * 1000,
      data: info,
    });
    return info;
  } catch {
    return null;
  }
}

interface IacFileEntry {
  path: string;
  category: 'Docker' | 'Kubernetes' | 'Terraform' | 'CI/CD' | 'Streamlit' | 'Docs';
  content: string;
}

function resolveSafeWorkspaceFile(relativePath: string): string | null {
  const normalized = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, '');
  const resolved = path.resolve(WORKSPACE_ROOT, normalized);
  if (resolved !== WORKSPACE_ROOT && !resolved.startsWith(WORKSPACE_ROOT + path.sep)) {
    return null;
  }
  return resolved;
}

function collectIacCatalog(): IacFileEntry[] {
  const entries: IacFileEntry[] = [];

  for (const rootFile of ALLOWED_IAC_ROOT_FILES) {
    const abs = resolveSafeWorkspaceFile(rootFile);
    if (abs && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      const category = rootFile.endsWith('.md') ? 'Docs' : 'Docker';
      entries.push({
        path: rootFile,
        category,
        content: fs.readFileSync(abs, 'utf-8'),
      });
    }
  }

  for (const dirRel of ALLOWED_IAC_DIRS) {
    const absDir = resolveSafeWorkspaceFile(dirRel);
    if (!absDir || !fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) continue;

    const files = fs.readdirSync(absDir).sort();
    for (const fileName of files) {
      if (fileName.startsWith('.') || fileName === '__pycache__') continue;
      const rel = `${dirRel}/${fileName}`;
      const absFile = resolveSafeWorkspaceFile(rel);
      if (!absFile || !fs.existsSync(absFile) || !fs.statSync(absFile).isFile()) continue;

      let category: IacFileEntry['category'] = 'Docs';
      if (dirRel === 'k8s') category = 'Kubernetes';
      else if (dirRel === 'terraform') category = 'Terraform';
      else if (dirRel.startsWith('.github')) category = 'CI/CD';
      else if (dirRel.startsWith('streamlit')) category = 'Streamlit';

      entries.push({
        path: rel,
        category,
        content: fs.readFileSync(absFile, 'utf-8'),
      });
    }
  }

  return entries;
}

function collectProductionWorkspaceFiles(): Array<{ path: string; content: Buffer }> {
  const rootAllowlist = [
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'vite.config.ts',
    'index.html',
    'metadata.json',
    'server.ts',
    '.env.example',
    '.gitignore',
    'Dockerfile',
    '.dockerignore',
    'docker-compose.yml',
    'DEPLOYMENT.md',
    'README.md',
    'firebase-blueprint.json',
    'firestore.rules',
    'eslint.config.mjs',
    'security_spec.md',
  ];
  const dirAllowlist = ['src', 'k8s', 'terraform', '.github', 'scripts', 'streamlit'];
  const collected: Array<{ path: string; content: Buffer }> = [];

  const addDirRecursive = (relDir: string) => {
    const absDir = resolveSafeWorkspaceFile(relDir);
    if (!absDir || !fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) return;
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (
        entry.name === 'node_modules' ||
        entry.name === 'dist' ||
        entry.name === '.terraform' ||
        entry.name === '.git' ||
        entry.name === '__pycache__'
      ) {
        continue;
      }
      const relPath = `${relDir}/${entry.name}`;
      const absPath = resolveSafeWorkspaceFile(relPath);
      if (!absPath) continue;
      if (entry.isDirectory()) {
        addDirRecursive(relPath);
      } else if (entry.isFile()) {
        collected.push({ path: relPath, content: fs.readFileSync(absPath) });
      }
    }
  };

  for (const fileRel of rootAllowlist) {
    const abs = resolveSafeWorkspaceFile(fileRel);
    if (abs && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      collected.push({ path: fileRel, content: fs.readFileSync(abs) });
    }
  }
  for (const dirRel of dirAllowlist) {
    addDirRecursive(dirRel);
  }

  return collected;
}

const GithubCreatePushSchema = z.object({
  repoName: z
    .string()
    .trim()
    .min(1, 'Nombre de repositorio requerido')
    .max(100)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Solo letras, números, puntos, guiones y guiones bajos.'),
  visibility: z.enum(['private', 'public']).default('private'),
  description: z.string().trim().max(300).optional(),
});

interface GithubSession {
  token: string;
  login: string;
  avatarUrl: string;
  expiresAt: number;
}

const githubOAuthStates = new Map<string, number>();
const githubSessions = new Map<string, GithubSession>();

function parseCookieHeader(rawCookie: string | undefined, name: string): string | null {
  if (!rawCookie) return null;
  for (const part of rawCookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function resolveGithubAppUrl(req: express.Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && envUrl !== 'MY_APP_URL') {
    return envUrl.replace(/\/+$/, '');
  }
  const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`;
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  return `${proto}://${host}`;
}

async function githubApiFetch(
  endpoint: string,
  token: string,
  init: RequestInit = {},
): Promise<Response> {
  return fetch(`https://api.github.com${endpoint}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'basa43-auditoria-app',
      ...(init.headers || {}),
    },
  });
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      frameguard: false,
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: '2mb' }));

  // Liveness & Readiness Probes for Kubernetes / Cloud Run
  app.get('/api/healthz', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'basa43-auditoria-compras-publicas',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  app.get('/api/readyz', (_req, res) => {
    const distReady = !IS_PRODUCTION || fs.existsSync(path.resolve(WORKSPACE_ROOT, 'dist', 'index.html'));
    if (!distReady) {
      res.status(503).json({ status: 'not_ready', reason: 'Frontend dist bundle missing' });
      return;
    }
    res.status(200).json({
      status: 'ready',
      mode: IS_PRODUCTION ? 'production' : 'development',
      port: PORT,
    });
  });

  // Real IaC artifact catalog inspection
  app.get('/api/iac/catalog', (_req, res) => {
    try {
      const files = collectIacCatalog();
      res.status(200).json({ files });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error leyendo catálogo IaC';
      res.status(500).json({ error: msg });
    }
  });

  // Downloadable full production source + IaC + Streamlit ZIP archive (safe allowlist)
  app.get('/api/export/system-zip', async (_req, res) => {
    try {
      const zip = new JSZip();
      const prodFiles = collectProductionWorkspaceFiles();
      for (const fileEntry of prodFiles) {
        zip.file(fileEntry.path, fileEntry.content);
      }

      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="basa43-sistema-full-produccion.zip"',
      );
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(buffer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error generando ZIP del sistema';
      res.status(500).json({ error: msg });
    }
  });

  // Server-side Gemini AI: Country Public Procurement Laws & SAI Lookup
  app.post('/api/ai/laws', async (req, res) => {
    const parsed = LawsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Parámetros inválidos',
      });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        code: 'GEMINI_KEY_MISSING',
        error:
          'GEMINI_API_KEY no está configurada en el servidor. Configure la clave en Settings > Secrets para consultar leyes internacionales con Gemini.',
      });
      return;
    }

    const { country } = parsed.data;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Genera el marco normativo de auditoría de compras públicas para el país: "${country}".
Incluye:
1. El órgano oficial de control externo / Entidad Fiscalizadora Superior (Contraloría, Tribunal de Cuentas o SAI) y el portal oficial de compras públicas.
2. Moneda oficial (código ISO de 3 letras) y umbrales indicativos en moneda local para Compra Directa, Compra Menor y Comparación de Precios, además de días hábiles mínimos recomendados.
3. Entre 4 y 6 cláusulas normativas reales y exactas con su cita precisa (Ley, Artículo, Numeral y Literal si aplica) cubriendo publicidad, umbrales, prohibición de fraccionamiento, disponibilidad presupuestaria previa y normas de control interno / ISSAI 4000.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Eres un jurista y auditor gubernamental experto en contratación pública comparada y normas INTOSAI/ISSAI. Responde únicamente en español con precisión técnica y citas normativas reales.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              saiBody: {
                type: Type.STRING,
                description: 'Órgano de control fiscal y portal de compras públicas del país.',
              },
              currency: {
                type: Type.STRING,
                description: 'Código de moneda ISO-4217 (ej. DOP, CLP, COP, PEN, MXN, EUR, USD).',
              },
              thresholds: {
                type: Type.OBJECT,
                properties: {
                  directa: { type: Type.NUMBER },
                  menor: { type: Type.NUMBER },
                  comparacion: { type: Type.NUMBER },
                  daysMenor: { type: Type.INTEGER },
                  daysComparacion: { type: Type.INTEGER },
                  daysLicitacion: { type: Type.INTEGER },
                },
                required: [
                  'directa',
                  'menor',
                  'comparacion',
                  'daysMenor',
                  'daysComparacion',
                  'daysLicitacion',
                ],
              },
              clauses: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    code: {
                      type: Type.STRING,
                      description: 'Cita legal exacta hasta artículo, numeral y literal.',
                    },
                    title: { type: Type.STRING },
                    detail: { type: Type.STRING },
                  },
                  required: ['code', 'title', 'detail'],
                },
              },
            },
            required: ['saiBody', 'currency', 'thresholds', 'clauses'],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Respuesta vacía del modelo Gemini.' });
        return;
      }
      const data = JSON.parse(rawText);
      res.status(200).json({
        source: 'gemini-4-hydrogen',
        country,
        ...data,
      });
    } catch (err) {
      const formatted = formatGeminiError(err, 'Error consultando Gemini API');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Server-side Gemini AI: Forensic Audit Synthesis
  app.post('/api/ai/audit-synthesis', async (req, res) => {
    const parsed = AuditSynthesisSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Datos de auditoría inválidos para síntesis IA.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        code: 'GEMINI_KEY_MISSING',
        error:
          'GEMINI_API_KEY no configurada en el servidor. Se mantiene el dictamen determinístico local.',
      });
      return;
    }

    const payload = parsed.data;
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Analiza los siguientes resultados reales de auditoría de compras públicas para ${payload.entityName} (ID: ${payload.entityTaxId}) en ${payload.country} bajo la supervisión de ${payload.saiBody}.

Procesos evaluados (${payload.processes.length}):
${JSON.stringify(payload.processes)}

Hallazgos formales detectados (${payload.findings.length}):
${JSON.stringify(payload.findings)}

Redacta:
1. Un dictamen ejecutivo forense conciso (máximo 120 palabras) citando los riesgos críticos, posibles indicios de fraccionamiento/colusión y brechas presupuestarias o de publicidad.
2. Tres acciones prioritarias inmediatas para el Comité de Compras y la Unidad de Auditoría Interna.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Eres un auditor forense gubernamental senior certificado bajo normas ISSAI y NOBACI. Sé objetivo, preciso, sin adornos ni datos inventados.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              synthesis: { type: Type.STRING },
              priorityActions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['synthesis', 'priorityActions'],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      const result = JSON.parse(rawText);
      res.status(200).json({
        source: 'gemini-4-hydrogen',
        ...result,
      });
    } catch (err) {
      const formatted = formatGeminiError(err, 'Error generando síntesis forense con Gemini');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Live Official DGCP Public Entities Catalog (INFOTEP + 770+ Dominican Public Institutions)
  app.get('/api/dgcp/entities', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const all = await fetchDgcpEntities();
      const filtered = q
        ? all.filter(
            (e) =>
              e.name.toLowerCase().includes(q) ||
              e.acronym.toLowerCase().includes(q) ||
              String(e.unitCode) === q ||
              (e.chapterCode && e.chapterCode.includes(q)),
          )
        : all;

      res.status(200).json({
        source: 'datosabiertos.dgcp.gob.do',
        totalCount: all.length,
        entities: filtered.slice(0, 100),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error consultando catálogo oficial DGCP';
      res.status(502).json({ error: msg });
    }
  });

  // Live Official DGCP Procurement + Contracts + Supplier Registry Extraction (Zero Demo / Zero Invented Data)
  app.post('/api/dgcp/investigate', async (req, res) => {
    const parsed = DgcpInvestigateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Parámetros de investigación DGCP inválidos.' });
      return;
    }

    const { unitCode, startYear, endYear } = parsed.data;
    const minYear = Math.min(startYear, endYear);
    const maxYear = Math.max(startYear, endYear);
    const maxRecords = parsed.data.maxRecords ?? 120;

    try {
      const entities = await fetchDgcpEntities();
      const entityInfo = entities.find((e) => e.unitCode === unitCode) || {
        unitCode,
        name: `Unidad de Compra #${unitCode}`,
        acronym: '',
        type: 'Institución',
        status: 'ACTIVA',
      };

      const rawProcesses: Array<Record<string, unknown>> = [];
      const rawContracts: Array<Record<string, unknown>> = [];

      // Fetch paginated tenders & contracts (up to 6 pages of 100 each) until coverage achieved
      const maxPages = 6;
      for (let page = 1; page <= maxPages; page++) {
        const [pRes, cRes] = await Promise.all([
          fetch(`${DGCP_API_BASE}/procesos?unidad_compra=${unitCode}&limit=100&page=${page}`, {
            signal: AbortSignal.timeout(12000),
          }),
          page <= 4
            ? fetch(`${DGCP_API_BASE}/contratos?unidad_compra=${unitCode}&limit=100&page=${page}`, {
                signal: AbortSignal.timeout(12000),
              })
            : Promise.resolve(null),
        ]);

        let pageProcs: Array<Record<string, unknown>> = [];
        if (pRes.ok) {
          const pJson = (await pRes.json()) as {
            payload?: { content?: Array<Record<string, unknown>> };
          };
          pageProcs = pJson?.payload?.content || [];
          rawProcesses.push(...pageProcs);
        }

        if (cRes && cRes.ok) {
          const cJson = (await cRes.json()) as {
            payload?: { content?: Array<Record<string, unknown>> };
          };
          rawContracts.push(...(cJson?.payload?.content || []));
        }

        if (pageProcs.length < 100) break;

        // Check if we already passed below minYear chronologically
        const oldestDate = String(pageProcs[pageProcs.length - 1]?.fecha_publicacion || '');
        const oldestYr = Number(oldestDate.slice(0, 4));
        if (oldestYr && oldestYr < minYear) break;

        const matchedInRangeCount = rawProcesses.filter((item) => {
          const y = Number(String(item.fecha_publicacion || '').slice(0, 4));
          return y >= minYear && y <= maxYear;
        }).length;
        if (matchedInRangeCount >= maxRecords) break;
      }

      const contractByCode = new Map<string, Record<string, unknown>>();
      for (const c of rawContracts) {
        const code = String(c.codigo_proceso || '').trim();
        if (code && !contractByCode.has(code)) {
          contractByCode.set(code, c);
        }
      }

      const yearsFoundSet = new Set<number>();
      for (const p of rawProcesses) {
        const y = Number(String(p.fecha_publicacion || '').slice(0, 4));
        if (Number.isFinite(y) && y > 1990) yearsFoundSet.add(y);
      }

      const inRangeProcesses = rawProcesses
        .filter((p) => {
          const y = Number(String(p.fecha_publicacion || '').slice(0, 4));
          return !y || (y >= minYear && y <= maxYear);
        })
        .slice(0, maxRecords);

      // Enrich unique supplier RPEs from real matched contracts (throttled batches of 8, max 40 unique)
      const uniqueRpes = Array.from(
        new Set(
          inRangeProcesses
            .map((p) => {
              const c = contractByCode.get(String(p.codigo_proceso || '').trim());
              return c?.rpe ? String(c.rpe).trim() : '';
            })
            .filter(Boolean),
        ),
      ).slice(0, 40);

      const enrichedSuppliers = new Map<string, DgcpSupplierInfo>();
      for (let i = 0; i < uniqueRpes.length; i += 8) {
        const batch = uniqueRpes.slice(i, i + 8);
        const results = await Promise.all(batch.map((rpe) => fetchDgcpSupplierByRpe(rpe)));
        batch.forEach((rpe, idx) => {
          const info = results[idx];
          if (info) enrichedSuppliers.set(rpe, info);
        });
      }

      const normalizedProcesses = inRangeProcesses.map((p) => {
        const code = String(p.codigo_proceso || '').trim();
        const contract = contractByCode.get(code);
        const rpe = contract?.rpe ? String(contract.rpe).trim() : '';
        const supInfo = rpe ? enrichedSuppliers.get(rpe) : undefined;

        const estAmount = Number(p.monto_estimado) || 0;
        const contractAmount = contract ? Number(contract.valor_contratado) || 0 : 0;
        const notifiedCount = parseInt(String(p.numero_proveedores_notificados || '1'), 10);
        const plannedRaw = String(p.adquisicion_planeada || '').toLowerCase();

        return {
          codigo: code,
          modalidad: mapDgcpModality(p.modalidad),
          centro: String(p.area_requiriente || entityInfo.name),
          objeto: String(p.titulo || p.descripcion || 'Proceso registrado en DGCP'),
          presupuesto: estAmount || contractAmount,
          monto: contractAmount || estAmount,
          oferentes: Number.isFinite(notifiedCount) && notifiedCount > 0 ? notifiedCount : 1,
          fechaPub: String(p.fecha_publicacion || '').slice(0, 10),
          fechaApe: String(p.fecha_apertura_ofertas || p.fecha_fin_recepcion_ofertas || '').slice(0, 10),
          ncf: '',
          rnc: supInfo?.rnc || (rpe ? `RPE-${rpe}` : 'Sin adjudicación en muestra'),
          proveedor: contract
            ? String(contract.razon_social || supInfo?.razonSocial || 'Adjudicatario DGCP')
            : `Estado: ${String(p.estado_proceso || 'En curso')}`,
          ccpc: '',
          pubDgcp: true,
          pubPortal: Boolean(p.url),
          rubroOk: true,
          sourceUrl: isSafeHttpUrl(p.url) ? p.url : undefined,
          contractUrl: contract && isSafeHttpUrl(contract.url_contrato) ? contract.url_contrato : undefined,
          contractCode: contract ? String(contract.codigo_contrato || '') : undefined,
          supplierStatus: supInfo?.estado,
          supplierCreatedAt: supInfo?.fechaCreacion,
          plannedPacc: plannedRaw === 'si' ? true : plannedRaw === 'no' ? false : undefined,
          noPaccJustification: p.justificacion_no_pacc ? String(p.justificacion_no_pacc) : undefined,
          exceptionType: p.tipo_excepcion ? String(p.tipo_excepcion) : undefined,
          processStatus: p.estado_proceso ? String(p.estado_proceso) : undefined,
          dataOrigin: 'DGCP_LIVE' as const,
        };
      });

      res.status(200).json({
        source: 'datosabiertos.dgcp.gob.do/api-dgcp/v1',
        entityInfo,
        processes: normalizedProcesses,
        totalFetchedFromDgcp: rawProcesses.length,
        matchedContractsCount: inRangeProcesses.filter((p) =>
          contractByCode.has(String(p.codigo_proceso || '').trim()),
        ).length,
        enrichedSuppliersCount: enrichedSuppliers.size,
        yearsFound: Array.from(yearsFoundSet).sort((a, b) => a - b),
        fetchedAt: new Date().toISOString(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error consultando Datos Abiertos DGCP';
      res.status(502).json({ error: msg });
    }
  });

  // Server-side Gemini AI: Deep Forensic Investigation with Google Search Grounding (Real Sources Only)
  app.post('/api/ai/forensic-investigate', async (req, res) => {
    const parsed = ForensicInvestigateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Parámetros inválidos para investigación forense IA.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        code: 'GEMINI_KEY_MISSING',
        error:
          'GEMINI_API_KEY no configurada en Settings > Secrets. Los datos oficiales DGCP ya cargados permanecen intactos.',
      });
      return;
    }

    const p = parsed.data;
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Realiza una INVESTIGACIÓN FORENSE DOCUMENTADA Y REAL (sin inventar datos, montos ni códigos) sobre la entidad pública:
- Entidad: ${p.entityName} (RNC/ID: ${p.entityTaxId})
- Jurisdicción: ${p.country} · Órgano Superior de Control: ${p.saiBody}
- Tipo de Auditoría Ejecutado: ${p.auditTypeLabel}
- Período de Análisis: ${p.periodStart}–${p.periodEnd}

Datos reales extraídos del portal oficial (${p.processesCount} expedientes, monto total ${p.totalAmount}):
Muestra de expedientes reales: ${JSON.stringify(p.sampleProcesses.slice(0, 15))}
Hallazgos técnicos reales detectados en los datos: ${JSON.stringify(p.realFindingsSummary.slice(0, 20))}

INSTRUCCIONES ESTRICTAS:
1. Usa Google Search para buscar informes reales publicados de Cámara de Cuentas, Contraloría General, resoluciones de DGCP/Compras Públicas y auditorías oficiales sobre "${p.entityName}" en el periodo ${p.periodStart}-${p.periodEnd}.
2. Si no encuentras un informe externo publicado para algún año concreto, indícalo explícitamente sin inventar cifras ni nombres.
3. Redacta en español un informe claro con estas 4 secciones:
   - **1. Antecedentes Oficiales Verificados (Cámara de Cuentas / Contraloría / DGCP)**
   - **2. Análisis Forense Cruzado según ${p.auditTypeLabel}** (correlacionando los expedientes reales cargados con las fuentes oficiales encontradas)
   - **3. Indicios Críticos y Áreas de Riesgo Prioritarias**
   - **4. Plan de Pruebas Sustantivas y Recomendaciones ISSAI**`,
        config: {
          tools: [{ googleSearch: {} }],
          systemInstruction:
            'Eres un auditor forense gubernamental senior certificado (ISSAI 4000 / CFE). Está estrictamente prohibido inventar expedientes, montos, RNC, resoluciones o enlaces. Cita exclusivamente hechos verificables en los datos proporcionados o en los resultados reales de búsqueda web.',
        },
      });

      const markdownAnalysis = (response.text ?? '').trim();
      if (!markdownAnalysis) {
        res.status(502).json({ error: 'Gemini no devolvió contenido en la investigación forense.' });
        return;
      }

      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const seenUris = new Set<string>();
      const sources: Array<{ title: string; uri: string }> = [];

      for (const chunk of rawChunks) {
        const web = (chunk as { web?: { uri?: string; title?: string } }).web;
        if (web && isSafeHttpUrl(web.uri) && !seenUris.has(web.uri)) {
          seenUris.add(web.uri);
          sources.push({
            title: String(web.title || web.uri).trim(),
            uri: web.uri,
          });
        }
      }

      res.status(200).json({
        auditType: p.auditType,
        auditTypeLabel: p.auditTypeLabel,
        entityName: p.entityName,
        entityTaxId: p.entityTaxId,
        country: p.country,
        periodStart: p.periodStart,
        periodEnd: p.periodEnd,
        markdownAnalysis,
        sources,
        investigatedAt: new Date().toISOString(),
        model: 'gemini-4-hydrogen',
      });
    } catch (err) {
      const formatted = formatGeminiError(err, 'Error ejecutando investigación forense con Gemini');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // --- Automated GitHub Creation + Full Push + Streamlit Cloud Deploy ---
  app.get('/api/github/status', async (req, res) => {
    const serverToken = process.env.GITHUB_TOKEN?.trim();
    const oauthConfigured = Boolean(
      process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim(),
    );
    const sid = parseCookieHeader(req.headers.cookie, 'basa43_gh_sid');
    const session = sid ? githubSessions.get(sid) : undefined;
    const activeSession = session && session.expiresAt > Date.now() ? session : null;

    let serverOwner: string | null = null;
    if (serverToken) {
      try {
        const uRes = await githubApiFetch('/user', serverToken);
        if (uRes.ok) {
          const uJson = (await uRes.json()) as { login?: string };
          serverOwner = uJson.login || null;
        }
      } catch {
        serverOwner = null;
      }
    }

    const appUrl = resolveGithubAppUrl(req);
    res.status(200).json({
      serverTokenConfigured: Boolean(serverToken),
      serverOwner,
      oauthConfigured,
      oauthConnected: Boolean(activeSession),
      login: activeSession?.login || serverOwner || null,
      avatarUrl: activeSession?.avatarUrl || null,
      callbackUrl: `${appUrl}/api/auth/github/callback`,
    });
  });

  app.get('/api/auth/github/url', (req, res) => {
    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    if (!clientId) {
      res.status(503).json({
        error:
          'GITHUB_CLIENT_ID y GITHUB_CLIENT_SECRET no están configurados en Settings > Secrets.',
      });
      return;
    }
    const appUrl = resolveGithubAppUrl(req);
    const redirectUri = `${appUrl}/api/auth/github/callback`;
    const state = crypto.randomBytes(16).toString('hex');
    githubOAuthStates.set(state, Date.now() + 10 * 60 * 1000);

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'repo',
      state,
    });
    res.status(200).json({
      url: `https://github.com/login/oauth/authorize?${params.toString()}`,
      callbackUrl: redirectUri,
    });
  });

  app.get(['/api/auth/github/callback', '/api/auth/github/callback/'], async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const exp = githubOAuthStates.get(state);
    githubOAuthStates.delete(state);

    if (!code || !state || !exp || exp < Date.now()) {
      res.status(400).send('<p>Estado OAuth inválido o expirado. Cierra esta ventana e inténtalo nuevamente.</p>');
      return;
    }

    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      res.status(503).send('<p>Credenciales OAuth de GitHub no configuradas.</p>');
      return;
    }

    try {
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: `${resolveGithubAppUrl(req)}/api/auth/github/callback`,
        }),
      });
      const tokenJson = (await tokenRes.json()) as { access_token?: string; error_description?: string };
      if (!tokenRes.ok || !tokenJson.access_token) {
        throw new Error(tokenJson.error_description || 'No se pudo obtener token OAuth de GitHub.');
      }

      const userRes = await githubApiFetch('/user', tokenJson.access_token);
      if (!userRes.ok) {
        throw new Error('No se pudo validar el perfil de usuario en GitHub.');
      }
      const userJson = (await userRes.json()) as { login?: string; avatar_url?: string };
      const sid = crypto.randomBytes(24).toString('hex');
      githubSessions.set(sid, {
        token: tokenJson.access_token,
        login: String(userJson.login || 'github-user'),
        avatarUrl: String(userJson.avatar_url || ''),
        expiresAt: Date.now() + 2 * 60 * 60 * 1000,
      });

      res.cookie('basa43_gh_sid', sid, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        partitioned: true,
        maxAge: 2 * 60 * 60 * 1000,
      });

      const safeLogin = JSON.stringify(String(userJson.login || ''));
      res.status(200).send(`<!doctype html>
<html>
  <body>
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: 'GITHUB_OAUTH_SUCCESS', login: ${safeLogin} }, '*');
        window.close();
      } else {
        window.location.href = '/';
      }
    </script>
    <p>GitHub conectado correctamente. Esta ventana se cerrará automáticamente.</p>
  </body>
</html>`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error OAuth GitHub';
      res.status(500).send(`<p>Error de autenticación GitHub: ${msg.replace(/[<>&]/g, '')}</p>`);
    }
  });

  app.post('/api/github/disconnect', (req, res) => {
    const sid = parseCookieHeader(req.headers.cookie, 'basa43_gh_sid');
    if (sid) githubSessions.delete(sid);
    res.clearCookie('basa43_gh_sid', {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
    });
    res.status(200).json({ disconnected: true });
  });

  app.post('/api/github/create-and-push', async (req, res) => {
    // CSRF origin check on state-changing endpoint
    const originHeader = req.get('origin');
    const hostHeader = req.get('x-forwarded-host') || req.get('host');
    if (originHeader && hostHeader) {
      try {
        const originHost = new URL(originHeader).host;
        if (originHost !== hostHeader) {
          res.status(403).json({ error: 'Origen no autorizado.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Origen inválido.' });
        return;
      }
    }

    const parsed = GithubCreatePushSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Parámetros inválidos.' });
      return;
    }

    const sid = parseCookieHeader(req.headers.cookie, 'basa43_gh_sid');
    const session = sid ? githubSessions.get(sid) : undefined;
    const token =
      (session && session.expiresAt > Date.now() ? session.token : null) ||
      process.env.GITHUB_TOKEN?.trim() ||
      null;

    if (!token) {
      res.status(401).json({
        code: 'GITHUB_AUTH_REQUIRED',
        error:
          'Conecta tu cuenta GitHub (OAuth) o configura GITHUB_TOKEN en Settings > Secrets para crear y publicar el repositorio automáticamente.',
      });
      return;
    }

    const { repoName, visibility, description } = parsed.data;
    try {
      const userRes = await githubApiFetch('/user', token);
      if (!userRes.ok) {
        res.status(401).json({ error: 'El token de GitHub es inválido o expiró.' });
        return;
      }
      const ghUser = (await userRes.json()) as { login: string };
      const owner = ghUser.login;

      // Create repository or retrieve if it already exists
      let defaultBranch = 'main';
      let repoHtmlUrl = `https://github.com/${owner}/${repoName}`;
      const createRes = await githubApiFetch('/user/repos', token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: repoName,
          private: visibility === 'private',
          description:
            description ||
            'Basa43 Auditoría Compras Públicas — React + Express + Firebase + Terraform + K8s + Streamlit',
          auto_init: true,
        }),
      });

      if (createRes.ok) {
        const repoJson = (await createRes.json()) as {
          html_url?: string;
          default_branch?: string;
        };
        repoHtmlUrl = repoJson.html_url || repoHtmlUrl;
        defaultBranch = repoJson.default_branch || 'main';
        // Brief pause to let GitHub finalize auto_init initial commit
        await new Promise((r) => setTimeout(r, 1200));
      } else if (createRes.status === 422) {
        const existingRes = await githubApiFetch(`/repos/${owner}/${repoName}`, token);
        if (!existingRes.ok) {
          throw new Error('No se pudo crear ni acceder al repositorio existente en GitHub.');
        }
        const existingJson = (await existingRes.json()) as {
          html_url?: string;
          default_branch?: string;
        };
        repoHtmlUrl = existingJson.html_url || repoHtmlUrl;
        defaultBranch = existingJson.default_branch || 'main';
      } else {
        const errText = await createRes.text();
        throw new Error(`Error creando repositorio en GitHub (${createRes.status}): ${errText.slice(0, 180)}`);
      }

      // Get current HEAD commit + base tree
      const refRes = await githubApiFetch(
        `/repos/${owner}/${repoName}/git/ref/heads/${encodeURIComponent(defaultBranch)}`,
        token,
      );
      if (!refRes.ok) {
        throw new Error(`No se encontró la rama base ${defaultBranch} en el repositorio.`);
      }
      const refJson = (await refRes.json()) as { object: { sha: string } };
      const parentCommitSha = refJson.object.sha;

      // Collect all production workspace files and create blobs in parallel batches of 6
      const prodFiles = collectProductionWorkspaceFiles();
      const treeEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }> = [];

      for (let i = 0; i < prodFiles.length; i += 6) {
        const batch = prodFiles.slice(i, i + 6);
        const blobs = await Promise.all(
          batch.map(async (f) => {
            const bRes = await githubApiFetch(`/repos/${owner}/${repoName}/git/blobs`, token, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                content: f.content.toString('base64'),
                encoding: 'base64',
              }),
            });
            if (!bRes.ok) {
              throw new Error(`Error subiendo archivo ${f.path} a GitHub (${bRes.status})`);
            }
            const bJson = (await bRes.json()) as { sha: string };
            return {
              path: f.path,
              mode: '100644' as const,
              type: 'blob' as const,
              sha: bJson.sha,
            };
          }),
        );
        treeEntries.push(...blobs);
      }

      const treeRes = await githubApiFetch(`/repos/${owner}/${repoName}/git/trees`, token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tree: treeEntries }),
      });
      if (!treeRes.ok) {
        throw new Error(`Error creando árbol Git en GitHub (${treeRes.status})`);
      }
      const treeJson = (await treeRes.json()) as { sha: string };

      const commitRes = await githubApiFetch(`/repos/${owner}/${repoName}/git/commits`, token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'feat: Basa43 full production + K8s + Terraform + Firebase + Streamlit',
          tree: treeJson.sha,
          parents: [parentCommitSha],
        }),
      });
      if (!commitRes.ok) {
        throw new Error(`Error creando commit en GitHub (${commitRes.status})`);
      }
      const commitJson = (await commitRes.json()) as { sha: string };

      const updateRefRes = await githubApiFetch(
        `/repos/${owner}/${repoName}/git/refs/heads/${encodeURIComponent(defaultBranch)}`,
        token,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sha: commitJson.sha, force: true }),
        },
      );
      if (!updateRefRes.ok) {
        throw new Error(`Error actualizando rama ${defaultBranch} en GitHub.`);
      }

      const streamlitDeployUrl = `https://share.streamlit.io/deploy?repository=${encodeURIComponent(
        `${owner}/${repoName}`,
      )}&branch=${encodeURIComponent(defaultBranch)}&mainModule=${encodeURIComponent('streamlit/app.py')}`;

      res.status(200).json({
        status: 'published',
        repoFullName: `${owner}/${repoName}`,
        repoUrl: repoHtmlUrl,
        branch: defaultBranch,
        filesCount: treeEntries.length,
        commitSha: commitJson.sha,
        streamlitAppPath: 'streamlit/app.py',
        streamlitDeployUrl,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error publicando en GitHub';
      res.status(502).json({ error: msg });
    }
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(WORKSPACE_ROOT, 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        etag: true,
      }),
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const server: Server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Basa43 server listening on http://0.0.0.0:${PORT} (${IS_PRODUCTION ? 'production' : 'development'})`);
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => {
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
