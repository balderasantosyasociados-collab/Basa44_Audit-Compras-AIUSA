import 'dotenv/config';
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

const ALLOWED_IAC_DIRS = ['k8s', 'terraform', '.github/workflows', 'scripts'] as const;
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

const LawsRequestSchema = z.object({
  country: z.string().trim().min(2, 'País inválido').max(120, 'Nombre de país demasiado largo'),
});

const AuditSynthesisSchema = z.object({
  country: z.string().trim().min(2).max(120),
  saiBody: z.string().trim().min(2).max(240),
  entityName: z.string().trim().min(2).max(240),
  entityTaxId: z.string().trim().max(80),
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

interface IacFileEntry {
  path: string;
  category: 'Docker' | 'Kubernetes' | 'Terraform' | 'CI/CD' | 'Docs';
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
      if (fileName.startsWith('.')) continue;
      const rel = `${dirRel}/${fileName}`;
      const absFile = resolveSafeWorkspaceFile(rel);
      if (!absFile || !fs.existsSync(absFile) || !fs.statSync(absFile).isFile()) continue;

      let category: IacFileEntry['category'] = 'Docs';
      if (dirRel === 'k8s') category = 'Kubernetes';
      else if (dirRel === 'terraform') category = 'Terraform';
      else if (dirRel.startsWith('.github')) category = 'CI/CD';

      entries.push({
        path: rel,
        category,
        content: fs.readFileSync(absFile, 'utf-8'),
      });
    }
  }

  return entries;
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

  // Downloadable full production source + IaC ZIP archive (safe allowlist)
  app.get('/api/export/system-zip', async (_req, res) => {
    try {
      const zip = new JSZip();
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
      ];
      const dirAllowlist = ['src', 'k8s', 'terraform', '.github', 'scripts'];

      const addDirRecursive = (relDir: string) => {
        const absDir = resolveSafeWorkspaceFile(relDir);
        if (!absDir || !fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) return;
        for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
          if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.terraform') {
            continue;
          }
          const relPath = `${relDir}/${entry.name}`;
          const absPath = resolveSafeWorkspaceFile(relPath);
          if (!absPath) continue;
          if (entry.isDirectory()) {
            addDirRecursive(relPath);
          } else if (entry.isFile()) {
            zip.file(relPath, fs.readFileSync(absPath));
          }
        }
      };

      for (const fileRel of rootAllowlist) {
        const abs = resolveSafeWorkspaceFile(fileRel);
        if (abs && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          zip.file(fileRel, fs.readFileSync(abs));
        }
      }
      for (const dirRel of dirAllowlist) {
        addDirRecursive(dirRel);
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
      const msg = err instanceof Error ? err.message : 'Error consultando Gemini API';
      res.status(502).json({ error: msg });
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
      const msg = err instanceof Error ? err.message : 'Error generando síntesis forense con Gemini';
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
