import { useState } from 'react';
import type { InputDef } from '../../src/core/agent';
import { validateValues, type Values } from '../../src/core/inputs';

function parseValues(text: string): { values: Values } | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { error: 'values must be an object' };
  for (const [k, v] of Object.entries(parsed)) {
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') {
      return { error: `${k}: value must be a string, number or boolean` };
    }
  }
  return { values: parsed as Values };
}

function NumberField({ id, values, setValues }: { id: string; values: Values; setValues: (v: Values) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const value = values[id];
  const draftMatches =
    draft !== null && (value === undefined ? draft.trim() === '' || !Number.isFinite(Number(draft)) : Number(draft) === value);
  const shown = draftMatches ? draft : String(value ?? '');
  return (
    <input
      type="text"
      inputMode="decimal"
      className="w-full rounded border border-gray-700 p-1"
      value={shown}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        const { [id]: _removed, ...rest } = values;
        void _removed;
        setValues(next.trim() !== '' && Number.isFinite(Number(next)) ? { ...rest, [id]: Number(next) } : rest);
      }}
    />
  );
}

function Field({ input, values, setValues }: { input: InputDef; values: Values; setValues: (v: Values) => void }) {
  const value = values[input.id];
  const set = (v: string | number | boolean) => setValues({ ...values, [input.id]: v });
  const cls = 'w-full rounded border border-gray-700 p-1';
  switch (input.type) {
    case 'string':
      return <input className={cls} value={String(value ?? '')} onChange={(e) => set(e.target.value)} />;
    case 'text':
      return <textarea className={cls} rows={3} value={String(value ?? '')} onChange={(e) => set(e.target.value)} />;
    case 'number':
      return <NumberField id={input.id} values={values} setValues={setValues} />;
    case 'boolean':
      return <input type="checkbox" checked={value === true} onChange={(e) => set(e.target.checked)} />;
    case 'select':
      return (
        <select className={cls} value={typeof value === 'string' ? value : ''} onChange={(e) => set(e.target.value)}>
          {typeof value !== 'string' && <option value="" />}
          {(input.options ?? []).map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      );
  }
}

export default function InputsPanel({
  inputs,
  values,
  setValues,
}: {
  inputs: InputDef[] | null;
  values: Values;
  setValues: (v: Values) => void;
}) {
  const [mode, setMode] = useState<'form' | 'json'>('form');
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);

  if (!inputs || inputs.length === 0) return null;

  const apply = (text: string) => {
    const result = parseValues(text);
    if ('error' in result) setJsonError(result.error);
    else {
      setJsonError(null);
      setValues(result.values);
    }
  };
  const messages = new Map(validateValues({ inputs }, values).map((m) => [m.key, m.message]));

  return (
    <section className="mt-6 flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h2 className="font-medium">Input values</h2>
        {(['form', 'json'] as const).map((m) => (
          <button
            key={m}
            className={`rounded border px-2 py-0.5 text-sm ${mode === m ? 'bg-gray-200 text-black' : 'border-gray-700'}`}
            onClick={() => setMode(m)}
          >
            {m === 'form' ? 'Form' : 'JSON'}
          </button>
        ))}
      </div>
      {mode === 'form' ? (
        inputs.map((input, i) => (
          <label key={`${input.id}-${i}`} className="flex flex-col gap-1 text-sm">
            <span>
              {input.label ?? input.id}
              {input.required && <span className="ml-1 text-red-400">required</span>}
            </span>
            <Field input={input} values={values} setValues={setValues} />
            {messages.get(input.id) && messages.get(input.id) !== 'required' && (
              <span className="text-red-400">{messages.get(input.id)}</span>
            )}
          </label>
        ))
      ) : (
        <>
          <textarea
            aria-label="Input values JSON"
            spellCheck={false}
            className="h-40 w-full rounded border border-gray-700 p-2 font-mono text-sm"
            value={focused ? draft : JSON.stringify(values, null, 2)}
            onFocus={() => {
              setDraft(JSON.stringify(values, null, 2));
              setFocused(true);
            }}
            onBlur={() => {
              setFocused(false);
              setJsonError(null);
            }}
            onChange={(e) => {
              setDraft(e.target.value);
              apply(e.target.value);
            }}
          />
          <label className="text-sm">
            Import JSON{' '}
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) apply(await file.text());
              }}
            />
          </label>
          {jsonError && (
            <p className="text-sm text-red-400" role="alert">
              {jsonError}
            </p>
          )}
        </>
      )}
    </section>
  );
}
