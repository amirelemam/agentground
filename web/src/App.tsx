import { useEffect, useMemo, useRef, useState } from 'react';
import { agentSchema, inputsSchema, type InputDef } from '../../src/core/agent';
import { reconcileValues, type Values } from '../../src/core/inputs';
import { call, token, type ApiError } from './api';
import AgentEditor, { type Issue } from './AgentEditor';
import type { RunResult } from '../../src/core/run';
import RunView from './RunView';

type Loaded = { id: string; text: string };
type Dropped = { path: string; reason: string };

function parseJson(text: string): { value: unknown } | { error: string } {
  try {
    return { value: JSON.parse(text) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

function parseInputs(text: string): InputDef[] | null {
  const parsed = parseJson(text);
  if ('error' in parsed || typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) return null;
  const result = inputsSchema.safeParse((parsed.value as Record<string, unknown>).inputs);
  return result.success ? result.data : null;
}

function parseTextValues(text: string): Values {
  const parsed = parseJson(text);
  if ('error' in parsed || typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) return {};
  const raw = (parsed.value as Record<string, unknown>).values;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: Values = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

const errorText = (e: unknown) => (e as ApiError).error ?? String(e);

export default function App() {
  const [text, setText] = useState('');
  const [id, setId] = useState<string | null>(null);
  const [savedText, setSavedText] = useState('');
  const [touched, setTouched] = useState(false);
  const [saveTried, setSaveTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ message: string; dropped: Dropped[] } | null>(null);
  const [startup, setStartup] = useState<'loading' | 'dialog' | 'done'>('loading');
  const [last, setLast] = useState<Loaded | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const started = useRef(false);

  const parsed = useMemo(() => {
    const json = parseJson(text);
    if ('error' in json) return { jsonError: json.error, issues: [] as Issue[] };
    const result = agentSchema.safeParse(json.value);
    const issues = result.success ? [] : result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return { jsonError: null, issues: issues as Issue[] };
  }, [text]);

  const dirty = text !== savedText;
  const modelOk = (() => {
    const json = parseJson(text);
    if ('error' in json) return false;
    const v = json.value;
    return typeof v === 'object' && v !== null && !Array.isArray(v) && typeof (v as { model?: unknown }).model === 'string' && (v as { model: string }).model.length > 0;
  })();
  // A missing model is only reported after the user tries to save. Until then, nonsense is just "invalid input" in the JSON view.
  const shownIssues = parsed.issues.filter((i) => i.path !== '' && (saveTried || i.path !== 'model'));
  const generic =
    parsed.jsonError !== null || parsed.issues.some((i) => i.path === '' || (!saveTried && i.path === 'model'));

  const load = (loaded: Loaded, isTouched: boolean, saved: string) => {
    setId(loaded.id);
    setText(loaded.text);
    setSavedText(saved);
    setTouched(isTouched);
    setSaveTried(false);
    setNotice(null);
    setError(null);
    setResult(null);
  };

  const createNew = async () => {
    try {
      load(await call<Loaded>('POST', '/api/agent/new', {}), false, '');
      setStartup('done');
    } catch (e) {
      setError(errorText(e));
    }
  };

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    call<Loaded>('GET', '/api/agent/last').then(
      (res) => {
        setLast(res);
        setStartup('dialog');
      },
      (e: ApiError) => {
        if (e.status === 404) void createNew();
        else setError(errorText(e));
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!token) {
    return <main className="p-6">Open agentground using the URL printed in the terminal.</main>;
  }

  const confirmDiscard = () => !dirty || confirm('Discard unsaved changes?');

  const onType = (next: string) => {
    setText(next);
    setTouched(true);
  };

  const inputs = parseInputs(text);
  const textValues = parseTextValues(text);
  const values = inputs ? reconcileValues({ inputs }, textValues) : {};
  const setValues = (next: Values) => {
    const obj = parseJson(text);
    if ('error' in obj || typeof obj.value !== 'object' || obj.value === null || Array.isArray(obj.value)) return;
    const declared = new Set((inputs ?? []).map((i) => i.id));
    const kept = Object.fromEntries(Object.entries(textValues).filter(([k]) => !declared.has(k)));
    onType(JSON.stringify({ ...obj.value, values: { ...kept, ...next } }, null, 2));
  };

  const onNew = async () => {
    if (!confirmDiscard()) return;
    await createNew();
  };

  const onSave = async () => {
    if (!id) return;
    if (!modelOk) {
      setSaveTried(true);
      return;
    }
    try {
      const res = await call<{ dropped: Dropped[] }>('POST', '/api/agent/save', { id, text });
      setSavedText(text);
      setError(null);
      setNotice({ message: `Saved to ~/.agentground/runs/${id}/agent.json`, dropped: res.dropped });
    } catch (e) {
      setSaveTried(true);
      // A 422 means the text itself is unusable (bad JSON or no model); the editor already shows why, at the field.
      if ((e as ApiError).status !== 422) setError(errorText(e));
    }
  };

  const onRun = async () => {
    if (!id) return;
    if (!modelOk) {
      setSaveTried(true);
      return;
    }
    setRunning(true);
    setResult(null);
    setError(null);
    try {
      setResult(await call<RunResult>('POST', '/api/run', { id, text, values }));
      setSavedText(text);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setRunning(false);
    }
  };

  const btn = 'rounded border border-gray-700 px-2 py-1 text-sm disabled:opacity-40';

  return (
    <main className="mx-auto max-w-3xl p-4">
      <h1 className="mb-4 text-xl font-semibold">agentground</h1>
      {startup === 'dialog' && last && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/40" role="dialog" aria-modal="true">
          <div className="flex max-w-sm flex-col gap-3 rounded bg-gray-900 p-4">
            <p>Do you want to open the last agent or start a new one?</p>
            {error && <p className="text-sm text-red-400">{error}</p>}
            <div className="flex gap-2">
              <button
                className={btn}
                onClick={() => {
                  load(last, true, last.text);
                  setStartup('done');
                }}
              >
                Edit last agent
              </button>
              <button className={btn} onClick={createNew}>
                Create new agent
              </button>
            </div>
          </div>
        </div>
      )}
      {startup === 'done' && (
        <>
          <header className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
            <button className={btn} disabled={!touched || running} onClick={onNew}>
              New
            </button>
            <label className={`${btn} cursor-pointer ${running ? 'opacity-40' : ''}`}>
              Open
              <input
                type="file"
                disabled={running}
                accept=".json,application/json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  if (!confirmDiscard()) return;
                  if (!file.name.toLowerCase().endsWith('.json')) {
                    setError('Only .json files can be opened');
                    return;
                  }
                  try {
                    const body = { text: await file.text() };
                    const res = await call<Loaded>('POST', '/api/agent/draft', body);
                    load(res, true, res.text);
                  } catch (err) {
                    setError(errorText(err));
                  }
                }}
              />
            </label>
            </div>
            <div className="flex items-center gap-2">
              <button className={btn} disabled={!dirty} onClick={onSave}>
                Save
              </button>
              <button
                className="rounded border border-green-600 bg-green-700 px-2 py-1 text-sm text-white disabled:opacity-40"
                disabled={running}
                onClick={onRun}
              >
                Run
              </button>
            </div>
          </header>
          {id && <p className="mb-4 text-sm text-gray-400">Path: ~/.agentground/runs/{id}</p>}
          {error && (
            <p className="mb-2 text-sm text-red-400" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <div className="mb-2 text-sm text-green-400">
              <p>{notice.message}</p>
              {notice.dropped.length > 0 && (
                <ul className="text-amber-400">
                  {notice.dropped.map((d, i) => (
                    <li key={i}>
                      dropped {d.path}: {d.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <AgentEditor text={text} onChange={onType} generic={generic} issues={shownIssues} values={values} setValues={setValues} />
          {running && <p className="mt-4 text-sm text-gray-400">Running...</p>}
          {result && <RunView result={result} />}
        </>
      )}
      {startup === 'loading' && error && <p className="text-red-400">{error}</p>}
    </main>
  );
}
