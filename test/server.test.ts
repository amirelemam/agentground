import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '../src/server/server.js';

const html = '<!doctype html><html><body>fixture</body></html>';
const js = 'console.log("fixture");';

describe('createServer', () => {
  let app: ReturnType<typeof createServer>;

  beforeAll(() => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agentground-'));
    writeFileSync(path.join(dir, 'index.html'), html);
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(path.join(dir, 'assets', 'app.js'), js);
    app = createServer(dir, 'test-token', mkdtempSync(path.join(tmpdir(), 'agentground-data-')));
  });

  it('serves index.html at /', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toBe(html);
  });

  it('serves index.html at an unknown deep route', async () => {
    const res = await request(app).get('/deep/route');
    expect(res.status).toBe(200);
    expect(res.text).toBe(html);
  });

  it('serves a real asset file instead of index.html', async () => {
    const res = await request(app).get('/assets/app.js');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/javascript/);
    expect(res.text).toBe(js);
  });

  it('serves index.html at a deep route when the web dir path contains a dot-directory', async () => {
    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'agentground-')), '.cache', 'web');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'index.html'), html);
    const res = await request(createServer(dir, 'test-token', mkdtempSync(path.join(tmpdir(), 'agentground-data-')))).get('/deep/route');
    expect(res.status).toBe(200);
    expect(res.text).toBe(html);
  });
});
