import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { respond } from './src/models/ai';
import { invalidateDependents, MODULES, runModel } from './src/models/engine';
import type { ChatMessage, ModelName, ModelResult, WorkspacePayload } from './src/models/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

for (const envFile of ['.env', '.env.local']) {
  const envPath = path.join(__dirname, envFile);
  if (fs.existsSync(envPath)) {
    for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && !(process.env[key] ?? '').trim()) {
        process.env[key] = val;
      }
    }
  }
}

const app = express();
app.use(express.json({ limit: '15mb' }));

function resolveGeminiModel(override?: string): string {
  const candidate = (override ?? process.env.GEMINI_MODEL ?? '').trim().replace(/^models\//i, '');
  return /^gemini-[a-z0-9._-]+$/i.test(candidate) ? candidate : 'gemini-4-hydrogen';
}

function isAiEnabled(): boolean {
  const raw = (process.env.ENABLE_AI ?? '').trim().toLowerCase();
  if (!raw) return true;
  return !['false', '0', 'no', 'off', 'disabled'].includes(raw);
}

app.get('/api/config', (_req, res) => {
  const serverKey = (process.env.GEMINI_API_KEY ?? '').trim();
  const enabled = isAiEnabled();
  const model = resolveGeminiModel();
  res.json({
    serverKeyConfigured: Boolean(serverKey),
    enabled,
    model,
    masterLabel: 'PROJECT.ipynb (TypeScript models)',
  });
});

app.post('/api/model/:module', async (req, res) => {
  const moduleName = req.params.module as ModelName;
  if (!(moduleName in MODULES)) {
    res.status(400).json({ status: 'error', message: `Unknown model module: ${moduleName}` });
    return;
  }
  try {
    const payload = req.body as WorkspacePayload;
    const results: Record<string, ModelResult> = { ...(payload.results ?? {}) };
    const result = await runModel(moduleName, payload);
    invalidateDependents(results, moduleName);
    results[moduleName] = result;
    if (moduleName === 'rebalancing' && result.status === 'ok') {
      const nextPayload = { ...payload, results };
      results.risk_metrics = await runModel('risk_metrics', nextPayload);
    }
    res.json({ result, results });
  } catch (err: any) {
    res.json({
      result: { status: 'error', message: err?.message ?? String(err) },
      results: req.body?.results ?? {},
    });
  }
});

app.post('/api/ai/chat', async (req, res) => {
  try {
    const { apiKey, model: requestedModel, messages, workspace } = req.body as {
      apiKey?: string;
      model?: string;
      messages: ChatMessage[];
      workspace: WorkspacePayload;
    };
    if (!isAiEnabled()) {
      res.status(403).json({ error: 'AI is disabled by server configuration.' });
      return;
    }
    const effectiveKey = (apiKey ?? '').trim() || (process.env.GEMINI_API_KEY ?? '').trim();
    if (!effectiveKey) {
      res.status(400).json({
        error:
          'Gemini API key is not configured. Enter your key in "Connect AI" or set GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }
    if (!Array.isArray(messages) || !workspace) {
      res.status(400).json({ error: 'Invalid chat request payload.' });
      return;
    }
    const model = resolveGeminiModel(requestedModel);
    const output = await respond(effectiveKey, model, messages, workspace);
    res.json(output);
  } catch (err: any) {
    const httpStatus =
      typeof err?.httpStatus === 'number' && err.httpStatus >= 400 && err.httpStatus < 600
        ? err.httpStatus
        : 500;
    const message =
      err?.message ?? 'Gemini request failed. Check your API key, model access, and quota.';
    console.error(`[api/ai/chat] HTTP ${httpStatus}: ${message}`);
    res.status(httpStatus).json({ error: message });
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

app.use(
  '/api',
  (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = typeof err?.status === 'number' ? err.status : 400;
    res.status(status).json({ error: err?.message ?? 'Invalid API request.' });
  }
);

const PORT = 3000;

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Universal AI Portfolio Manager listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
