import express from 'express';
import type { Provider } from '../core/run.js';
import { createApi } from './api.js';

export function createServer(webDir: string, token: string, dataDir: string, provider?: Provider) {
  const app = express();
  app.use('/api', createApi(token, dataDir, provider));
  app.use(express.static(webDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile('index.html', { root: webDir });
  });
  return app;
}
