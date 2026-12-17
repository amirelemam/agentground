import express from 'express';
import { createApi } from './api.js';

export function createServer(webDir: string, token: string, dataDir: string) {
  const app = express();
  app.use('/api', createApi(token, dataDir));
  app.use(express.static(webDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile('index.html', { root: webDir });
  });
  return app;
}
