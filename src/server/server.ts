import express from 'express';

export function createServer(webDir: string) {
  const app = express();
  app.use(express.static(webDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile('index.html', { root: webDir });
  });
  return app;
}
