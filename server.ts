import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { respond } from './src/models/ai';
import { invalidateDependents, MODULES, runModel } from './src/models/engine';
import type { ChatMessage, ModelName, ModelResult, WorkspacePayload } from './src/models/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '15mb' }));

function resolveGeminiModel(): string {
  const cleaned = (process.env.GEMINI_MODEL ?? '').trim().replace(/^models\//i, '');
  return /^gemini-[a-z0-9._-]+$/i.test(cleaned) ? cleaned : 'gemini-4-hydrogen';
}

app.get('/api/config', (_req, res) => {
  const serverKey = (process.env.GEMINI_API_KEY ?? '').trim();
  const enableRaw = (process.env.ENABLE_AI ?? 'true').toLowerCase();
  const enabled = ['true', '1', 'yes'].includes(enableRaw);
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
    const { apiKey, messages, workspace } = req.body as {
      apiKey?: string;
      messages: ChatMessage[];
      workspace: WorkspacePayload;
    };
    const enableRaw = (process.env.ENABLE_AI ?? 'true').toLowerCase();
    const enabled = ['true', '1', 'yes'].includes(enableRaw);
    if (!enabled) {
      res.status(403).json({ error: 'AI is disabled by server configuration.' });
      return;
    }
    const effectiveKey = (apiKey ?? '').trim() || (process.env.GEMINI_API_KEY ?? '').trim();
    if (!effectiveKey) {
      res.status(400).json({ error: 'Gemini API key is not configured.' });
      return;
    }
    const model = resolveGeminiModel();
    const output = await respond(effectiveKey, model, messages, workspace);
    res.json(output);
  } catch (err: any) {
    res.status(500).json({
      error: err?.message ?? 'Gemini request failed. Check your API key, model access, and quota.',
    });
  }
});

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
