import { randomBytes, timingSafeEqual } from 'node:crypto';
import { realpath as realpathCb } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import express, { type ErrorRequestHandler, type Request, type Router } from 'express';
import { sanitizeAgent } from '../core/agent.js';
import { RunError, runAgent, type Provider } from '../core/run.js';
import type { Values } from '../core/inputs.js';
import { anthropicProvider } from '../providers/anthropic.js';

// the native variant canonicalizes case on macOS; fs/promises has no native realpath
const realpath = promisify(realpathCb.native);

const MAX_BYTES = 1024 * 1024;
const ID_PATTERN = /^\d{8}-\d{6}-[0-9a-f]{4}$/;
const DRAFT = '.agent-draft.json';

const STARTING_DRAFT = JSON.stringify(
  { name: '', description: '', model: '', system: '', inputs: [], steps: [] },
  null,
  2,
);

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function field(req: Request, key: string): string {
  const value = (req.body as Record<string, unknown> | undefined)?.[key];
  if (typeof value !== 'string') throw new HttpError(400, `${key} must be a string`);
  return value;
}

function textField(req: Request): string {
  const text = field(req, 'text');
  if (Buffer.byteLength(text) > MAX_BYTES) throw new HttpError(400, 'text is over 1 MB');
  return text;
}

function within(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent + path.sep);
}

function newId(): string {
  const ts = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `${ts}-${randomBytes(2).toString('hex')}`;
}

export function createApi(token: string, dataDir: string, provider: Provider = anthropicProvider()): Router {
  const runsDir = path.join(dataDir, 'runs');
  const router = express.Router();

  async function createFolder(draft: string | Buffer): Promise<string> {
    await mkdir(runsDir, { recursive: true, mode: 0o700 });
    for (let i = 0; i < 5; i++) {
      const id = newId();
      try {
        await mkdir(path.join(runsDir, id), { mode: 0o700 });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue;
        throw err;
      }
      await writeFile(path.join(runsDir, id, DRAFT), draft);
      return id;
    }
    throw new HttpError(500, 'could not create an agent folder');
  }

  async function protectedBases(): Promise<string[]> {
    const lexical = path.resolve(dataDir);
    const real = await realpath(lexical).catch(() => lexical);
    return [...new Set([lexical, real])];
  }

  async function isProtected(p: string): Promise<boolean> {
    const bases = await protectedBases();
    return bases.some((base) => within(p, base) && !within(p, path.join(base, 'runs')));
  }

  const isJson = (p: string) => path.extname(p).toLowerCase() === '.json';

  router.use((req, res, next) => {
    const given = Buffer.from(req.get('x-agentground-token') ?? '');
    const expected = Buffer.from(token);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    next();
  });
  router.use(express.json({ limit: '4mb' }));

  router.post('/agent/new', async (_req, res) => {
    const id = await createFolder(STARTING_DRAFT);
    res.json({ id, text: STARTING_DRAFT });
  });

  router.post('/agent/open', async (req, res) => {
    let given = field(req, 'path');
    if (given.startsWith('~/')) given = path.join(homedir(), given.slice(2));
    if (!path.isAbsolute(given)) throw new HttpError(400, 'path must be absolute');
    if (!isJson(given)) throw new HttpError(400, 'path must end in .json');
    const resolved = path.resolve(given);
    if (await isProtected(resolved)) throw new HttpError(403, 'path is protected');
    let real: string;
    try {
      real = await realpath(resolved);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new HttpError(404, 'file not found');
      throw new HttpError(400, 'cannot read file');
    }
    if (!isJson(real)) throw new HttpError(400, 'path must end in .json');
    if (await isProtected(real)) throw new HttpError(403, 'path is protected');
    let buf: Buffer;
    try {
      const info = await stat(real);
      if (info.isDirectory()) throw new HttpError(400, 'path is a directory');
      if (info.size > MAX_BYTES) throw new HttpError(400, 'file is over 1 MB');
      buf = await readFile(real);
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(400, 'cannot read file');
    }
    if (buf.byteLength > MAX_BYTES) throw new HttpError(400, 'file is over 1 MB');
    const id = await createFolder(buf);
    res.json({ id, text: buf.toString('utf8') });
  });

  router.post('/agent/draft', async (req, res) => {
    const text = textField(req);
    res.json({ id: await createFolder(text), text });
  });

  async function saveAgent(req: Request) {
    const id = field(req, 'id');
    const text = textField(req);
    if (!ID_PATTERN.test(id)) throw new HttpError(400, 'invalid id');
    const dir = path.join(runsDir, id);
    const info = await stat(dir).catch(() => null);
    if (!info?.isDirectory()) throw new HttpError(404, 'agent folder not found');
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new HttpError(422, 'text is not valid JSON');
    }
    const result = sanitizeAgent(raw);
    if ('error' in result) throw new HttpError(422, result.error);
    await writeFile(path.join(dir, DRAFT), text);
    await writeFile(path.join(dir, 'agent.json'), JSON.stringify(result.agent, null, 2));
    return { id, agent: result.agent, dropped: result.dropped };
  }

  router.post('/agent/save', async (req, res) => {
    res.json({ dropped: (await saveAgent(req)).dropped });
  });

  router.post('/run', async (req, res) => {
    const { id, agent } = await saveAgent(req);
    const values = (req.body as { values?: unknown }).values ?? {};
    if (typeof values !== 'object' || values === null || Array.isArray(values)) throw new HttpError(400, 'values must be an object');
    try {
      res.json(await runAgent({ agent, values: values as Values, id, dataDir, provider }));
    } catch (err) {
      if (err instanceof RunError) throw new HttpError(422, err.message);
      throw err;
    }
  });

  router.get('/agent/last', async (_req, res) => {
    const ids = await readdir(runsDir).catch(() => [] as string[]);
    const drafts = (
      await Promise.all(
        ids.map(async (id) => {
          const info = await stat(path.join(runsDir, id, DRAFT)).catch(() => null);
          return info?.isFile() ? { id, mtime: info.mtimeMs } : null;
        }),
      )
    ).filter((d) => d !== null);
    drafts.sort((a, b) => b.mtime - a.mtime || (a.id < b.id ? 1 : -1));
    const last = drafts[0];
    if (!last) throw new HttpError(404, 'none');
    res.json({ id: last.id, text: await readFile(path.join(runsDir, last.id, DRAFT), 'utf8') });
  });

  router.use((_req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  // express identifies error handlers by their 4-argument arity
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    const status = err instanceof HttpError ? err.status : typeof err?.status === 'number' ? err.status : 500;
    res.status(status).json({ error: status === 500 ? 'internal error' : (err?.message ?? 'error') });
  };
  router.use(onError);

  return router;
}
