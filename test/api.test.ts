import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer } from '../src/server/server.js';

const TOKEN = 'test-token';
const MB = 1024 * 1024;
const fixture = path.join(import.meta.dirname, 'fixtures', 'sample-agent.json');
const template = JSON.stringify({ name: '', description: '', model: '', system: '', inputs: [], steps: [] }, null, 2);

let root: string;
let dataDir: string;
let app: ReturnType<typeof createServer>;

const post = (url: string, body?: unknown) =>
  request(app).post(url).set('x-agentground-token', TOKEN).send(body as object);
const folders = () => (existsSync(path.join(dataDir, 'runs')) ? readdirSync(path.join(dataDir, 'runs')) : []);
const read = (id: string, file: string) => readFileSync(path.join(dataDir, 'runs', id, file), 'utf8');

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agentground-api-'));
  dataDir = path.join(root, '.agentground');
  const web = path.join(root, 'web');
  mkdirSync(web);
  writeFileSync(path.join(web, 'index.html'), '<html>fixture</html>');
  app = createServer(web, TOKEN, dataDir);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('auth', () => {
  const routes: [string, string][] = [
    ['post', '/api/agent/new'],
    ['post', '/api/agent/open'],
    ['post', '/api/agent/draft'],
    ['post', '/api/agent/save'],
    ['get', '/api/agent/last'],
    ['get', '/api/nope'],
  ];

  it.each(routes)('%s %s returns 401 without a token', async (method, url) => {
    const res = await (request(app) as unknown as Record<string, (u: string) => request.Test>)[method](url);
    expect(res.status).toBe(401);
  });

  it.each(routes)('%s %s returns 401 with a wrong token, also with a malformed body', async (method, url) => {
    const res = await (request(app) as unknown as Record<string, (u: string) => request.Test>)
      [method](url)
      .set('x-agentground-token', 'nope')
      .set('content-type', 'application/json')
      .send('{bad');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'unauthorized' });
  });
});

describe('POST /api/agent/new', () => {
  it('creates the folder with the template draft, creating dataDir and runs/', async () => {
    const res = await post('/api/agent/new', {});
    expect(res.status).toBe(200);
    expect(res.body.text).toBe(template);
    expect(res.body.id).toMatch(/^\d{8}-\d{6}-[0-9a-f]{4}$/);
    expect(read(res.body.id, '.agent-draft.json')).toBe(template);
  });

  it('gives distinct ids on two calls', async () => {
    const a = await post('/api/agent/new', {});
    const b = await post('/api/agent/new', {});
    expect(a.body.id).not.toBe(b.body.id);
    expect(folders()).toHaveLength(2);
  });
});

describe('POST /api/agent/open', () => {
  it('returns id and the exact text, drafts it byte-for-byte and leaves the source unchanged', async () => {
    const before = readFileSync(fixture);
    const res = await post('/api/agent/open', { path: fixture });
    expect(res.status).toBe(200);
    expect(res.body.text).toBe(before.toString('utf8'));
    expect(readFileSync(path.join(dataDir, 'runs', res.body.id, '.agent-draft.json'))).toEqual(before);
    expect(readFileSync(fixture)).toEqual(before);
  });

  it('opens a schema-invalid file', async () => {
    const p = path.join(root, 'bad.json');
    writeFileSync(p, '{"model": 5, nope');
    const res = await post('/api/agent/open', { path: p });
    expect(res.status).toBe(200);
    expect(res.body.text).toBe('{"model": 5, nope');
  });

  it('creates a new folder for each open', async () => {
    await post('/api/agent/open', { path: fixture });
    await post('/api/agent/open', { path: fixture });
    expect(folders()).toHaveLength(2);
  });

  it('creates no folder on failure', async () => {
    await post('/api/agent/open', { path: path.join(root, 'missing.json') });
    expect(folders()).toHaveLength(0);
  });

  it('rejects a relative path with 400', async () => {
    expect((await post('/api/agent/open', { path: 'a.json' })).status).toBe(400);
  });

  it('rejects a non-.json file with 400', async () => {
    const p = path.join(root, 'a.txt');
    writeFileSync(p, '{}');
    expect((await post('/api/agent/open', { path: p })).status).toBe(400);
  });

  it('accepts an uppercase .JSON extension', async () => {
    const p = path.join(root, 'A.JSON');
    writeFileSync(p, '{"model":"x"}');
    expect((await post('/api/agent/open', { path: p })).status).toBe(200);
  });

  it('expands a leading ~/ using HOME', async () => {
    vi.stubEnv('HOME', root);
    writeFileSync(path.join(root, 'home.json'), '{"model":"h"}');
    const res = await post('/api/agent/open', { path: '~/home.json' });
    expect(res.status).toBe(200);
    expect(res.body.text).toBe('{"model":"h"}');
  });

  it('rejects a missing or non-string path with 400', async () => {
    expect((await post('/api/agent/open', {})).status).toBe(400);
    expect((await post('/api/agent/open', { path: 5 })).status).toBe(400);
    expect((await request(app).post('/api/agent/open').set('x-agentground-token', TOKEN)).status).toBe(400);
  });

  it('returns 404 for a missing file', async () => {
    expect((await post('/api/agent/open', { path: path.join(root, 'missing.json') })).status).toBe(404);
  });

  it('returns 400 for a directory named x.json', async () => {
    const p = path.join(root, 'x.json');
    mkdirSync(p);
    expect((await post('/api/agent/open', { path: p })).status).toBe(400);
  });

  it('rejects a file over 1 MB measured in bytes, including multibyte text', async () => {
    const p = path.join(root, 'big.json');
    writeFileSync(p, 'é'.repeat(MB / 2 + 1)); // fewer than 1M chars, more than 1 MB
    expect((await post('/api/agent/open', { path: p })).status).toBe(400);
  });

  it('allows a file under dataDir/runs/', async () => {
    const made = await post('/api/agent/new', {});
    const copy = path.join(dataDir, 'runs', made.body.id, 'agent.json');
    writeFileSync(copy, '{"model":"x"}');
    expect((await post('/api/agent/open', { path: copy })).status).toBe(200);
  });
});

describe('protected area', () => {
  beforeEach(() => mkdirSync(path.join(dataDir, 'runs'), { recursive: true }));

  it('refuses settings.json with 403 when it exists', async () => {
    writeFileSync(path.join(dataDir, 'settings.json'), '{"key":"secret"}');
    expect((await post('/api/agent/open', { path: path.join(dataDir, 'settings.json') })).status).toBe(403);
  });

  it('refuses settings.json with 403 when it does not exist', async () => {
    expect((await post('/api/agent/open', { path: path.join(dataDir, 'settings.json') })).status).toBe(403);
  });

  it('refuses a symlink inside runs/ that points at settings.json', async () => {
    writeFileSync(path.join(dataDir, 'settings.json'), '{}');
    const link = path.join(dataDir, 'runs', 'link.json');
    symlinkSync(path.join(dataDir, 'settings.json'), link);
    expect((await post('/api/agent/open', { path: link })).status).toBe(403);
  });

  it('protects settings.json when dataDir is reached through a symlinked parent', async () => {
    writeFileSync(path.join(dataDir, 'settings.json'), '{}');
    const linkedRoot = path.join(tmpdir(), `agentground-link-${path.basename(root)}`);
    symlinkSync(root, linkedRoot);
    const res = await post('/api/agent/open', { path: path.join(linkedRoot, '.agentground', 'settings.json') });
    expect(res.status).toBe(403);
  });

  it('does not protect a sibling directory that shares the prefix', async () => {
    const sibling = path.join(root, '.agentground-x');
    mkdirSync(sibling);
    writeFileSync(path.join(sibling, 'a.json'), '{"model":"x"}');
    expect((await post('/api/agent/open', { path: path.join(sibling, 'a.json') })).status).toBe(200);
  });

  it('returns 400 for a .json-named symlink to a non-JSON file', async () => {
    const target = path.join(root, 'notes.txt');
    writeFileSync(target, 'hi');
    const link = path.join(root, 'link.json');
    symlinkSync(target, link);
    expect((await post('/api/agent/open', { path: link })).status).toBe(400);
  });
});

describe('POST /api/agent/draft', () => {
  it('creates a folder holding the text', async () => {
    const res = await post('/api/agent/draft', { text: '{"model":"x"}' });
    expect(res.status).toBe(200);
    expect(res.body.text).toBe('{"model":"x"}');
    expect(read(res.body.id, '.agent-draft.json')).toBe('{"model":"x"}');
  });

  it('accepts an empty string', async () => {
    expect((await post('/api/agent/draft', { text: '' })).status).toBe(200);
  });

  it('rejects a non-string text with 400', async () => {
    expect((await post('/api/agent/draft', { text: 5 })).status).toBe(400);
  });

  it('rejects text over 1 MB with 400 and accepts exactly 1 MB', async () => {
    expect((await post('/api/agent/draft', { text: 'a'.repeat(MB + 1) })).status).toBe(400);
    expect((await post('/api/agent/draft', { text: 'a'.repeat(MB) })).status).toBe(200);
  });
});

describe('POST /api/agent/save', () => {
  let id: string;
  beforeEach(async () => {
    id = (await post('/api/agent/new', {})).body.id;
  });

  it.each(['../x', 'abc', '20260101-000000-ZZZZ'])('rejects malformed id %s with 400', async (bad) => {
    expect((await post('/api/agent/save', { id: bad, text: '{"model":"x"}' })).status).toBe(400);
  });

  it('returns 404 for an unknown id', async () => {
    expect((await post('/api/agent/save', { id: '20200101-000000-abcd', text: '{"model":"x"}' })).status).toBe(404);
  });

  it('returns 422 and writes nothing for invalid JSON', async () => {
    const res = await post('/api/agent/save', { id, text: '{bad' });
    expect(res.status).toBe(422);
    expect(read(id, '.agent-draft.json')).toBe(template);
    expect(existsSync(path.join(dataDir, 'runs', id, 'agent.json'))).toBe(false);
  });

  it('returns 422 for an array root, a non-string model and a missing model', async () => {
    for (const text of ['[]', '{"model":3}', '{"name":"x"}', '{"model":""}']) {
      expect((await post('/api/agent/save', { id, text })).status).toBe(422);
    }
    expect(read(id, '.agent-draft.json')).toBe(template);
  });

  it('drops an invalid input entry and reports it', async () => {
    const text = '{"model":"x","inputs":[{"id":"1x","type":"string"},{"id":"ok","type":"string"}]}';
    const res = await post('/api/agent/save', { id, text });
    expect(res.status).toBe(200);
    expect(res.body.dropped).toEqual([{ path: 'inputs[0]', reason: 'invalid id' }]);
    expect(JSON.parse(read(id, 'agent.json')).inputs).toEqual([{ id: 'ok', type: 'string' }]);
  });

  it('drops unknown keys from agent.json but keeps the raw text in the draft byte-for-byte', async () => {
    const text = '{ "model": "x",   "instructions": "a" }';
    const res = await post('/api/agent/save', { id, text });
    expect(res.body.dropped).toEqual([{ path: 'instructions', reason: 'unknown key' }]);
    expect(read(id, '.agent-draft.json')).toBe(text);
    expect(read(id, 'agent.json')).toBe(JSON.stringify({ model: 'x' }, null, 2));
  });

  it('writes only inside its own folder', async () => {
    const other = (await post('/api/agent/new', {})).body.id;
    await post('/api/agent/save', { id, text: '{"model":"x"}' });
    expect(readdirSync(path.join(dataDir, 'runs', other))).toEqual(['.agent-draft.json']);
    expect(readdirSync(dataDir)).toEqual(['runs']);
  });

  it('overwrites both files on a second save', async () => {
    await post('/api/agent/save', { id, text: '{"model":"a"}' });
    const res = await post('/api/agent/save', { id, text: '{"model":"b"}' });
    expect(res.status).toBe(200);
    expect(read(id, '.agent-draft.json')).toBe('{"model":"b"}');
    expect(JSON.parse(read(id, 'agent.json'))).toEqual({ model: 'b' });
  });

  it('adds no keys the user did not write', async () => {
    await post('/api/agent/save', { id, text: '{"model":"x"}' });
    expect(JSON.parse(read(id, 'agent.json'))).toEqual({ model: 'x' });
  });
});

describe('GET /api/agent/last', () => {
  const last = () => request(app).get('/api/agent/last').set('x-agentground-token', TOKEN);

  it('returns 404 when runs/ is missing', async () => {
    const res = await last();
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'none' });
  });

  it('returns 404 when runs/ has no drafts', async () => {
    mkdirSync(path.join(dataDir, 'runs', '20200101-000000-aaaa'), { recursive: true });
    expect((await last()).status).toBe(404);
  });

  it('returns the draft with the newest mtime', async () => {
    const a = (await post('/api/agent/draft', { text: 'A' })).body.id;
    const b = (await post('/api/agent/draft', { text: 'B' })).body.id;
    utimesSync(path.join(dataDir, 'runs', a, '.agent-draft.json'), 2000, 2000);
    utimesSync(path.join(dataDir, 'runs', b, '.agent-draft.json'), 1000, 1000);
    expect((await last()).body).toEqual({ id: a, text: 'A' });
  });

  it('breaks mtime ties with the greater id', async () => {
    const ids = ['20260101-000000-aaaa', '20260101-000000-bbbb'];
    for (const id of ids) {
      mkdirSync(path.join(dataDir, 'runs', id), { recursive: true });
      writeFileSync(path.join(dataDir, 'runs', id, '.agent-draft.json'), id);
      utimesSync(path.join(dataDir, 'runs', id, '.agent-draft.json'), 1000, 1000);
    }
    expect((await last()).body.id).toBe(ids[1]);
  });
});

describe('errors and routing', () => {
  it('returns a JSON error for a malformed body', async () => {
    const res = await request(app)
      .post('/api/agent/draft')
      .set('x-agentground-token', TOKEN)
      .set('content-type', 'application/json')
      .send('{bad');
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(typeof res.body.error).toBe('string');
  });

  it('returns 404 JSON for an unknown /api route', async () => {
    const res = await request(app).get('/api/nope').set('x-agentground-token', TOKEN);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'not found' });
  });

  it('still serves index.html at / and at a deep route', async () => {
    expect((await request(app).get('/')).text).toBe('<html>fixture</html>');
    expect((await request(app).get('/deep/route')).text).toBe('<html>fixture</html>');
  });
});

describe('POST /api/run', () => {
  const agentText = JSON.stringify({
    model: 'anthropic-sonnet-5-5',
    inputs: [{ id: 'topic', type: 'string', required: true }],
    steps: [
      { id: 'write', prompt: 'Write about {{topic}}' },
      { id: 'refine', prompt: 'Improve: {{steps.write.output}}' },
    ],
  });
  const fake = async (_m: unknown, prompt: string) => ({ requestPayload: { prompt }, text: `out(${prompt})`, inputTokens: 1, outputTokens: 2 });

  const draft = async () => (await post('/api/agent/draft', { text: agentText })).body.id as string;

  it('saves agent.json, runs the steps with the injected provider, writes result.json and returns it', async () => {
    app = createServer(path.join(root, 'web'), TOKEN, dataDir, fake);
    const id = await draft();
    const res = await post('/api/run', { id, text: agentText, values: { topic: 'cats' } });
    expect(res.status).toBe(200);
    expect(res.body.steps.map((s: { output: string }) => s.output)).toEqual(['out(Write about cats)', 'out(Improve: out(Write about cats))']);
    expect(JSON.parse(read(id, 'result.json'))).toEqual(res.body);
    expect(JSON.parse(read(id, 'agent.json')).model).toBe('anthropic-sonnet-5-5');
  });

  it('returns 401 without a token', async () => {
    const res = await request(app).post('/api/run').send({});
    expect(res.status).toBe(401);
  });

  it('returns 422 when a required input is missing', async () => {
    app = createServer(path.join(root, 'web'), TOKEN, dataDir, fake);
    const id = await draft();
    const res = await post('/api/run', { id, text: agentText, values: {} });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/topic: required/);
  });
});
