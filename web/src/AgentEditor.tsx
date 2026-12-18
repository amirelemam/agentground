import { useState } from 'react';
import { MODELS, PROVIDER_NAMES, type Provider } from '../../src/core/models';
import InputsEditor from './InputsEditor';
import type { Values } from '../../src/core/inputs';

type Obj = Record<string, unknown>;

function parseObject(text: string): Obj | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Obj) : null;
  } catch {
    return null;
  }
}

export type Issue = { path: string; message: string };

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const fc = (error?: string) => `w-full rounded border p-1 text-sm ${error ? 'border-red-500' : 'border-gray-700'}`;
const Msg = ({ m }: { m?: string }) => (m ? <span className="text-xs text-red-400">{m}</span> : null);

// Paths the Form shows next to a field; other issues are listed below the form.
const FIELD_PATH = /^(name|description|model|system)$|^steps\.\d+\.(id|prompt)$|^inputs\.\d+\.(id|label|type|required|default|options)$/;

export default function AgentEditor({
  text,
  onChange,
  generic,
  issues,
  values,
  setValues,
}: {
  text: string;
  onChange: (text: string) => void;
  generic: boolean;
  issues: Issue[];
  values: Values;
  setValues: (v: Values) => void;
}) {
  const [tab, setTab] = useState<'form' | 'json'>('form');
  const obj = parseObject(text);
  const active = obj ? tab : 'json';

  const err = (path: string) => issues.find((i) => i.path === path)?.message;
  const lines = (list: Issue[]) => list.map((i) => `${i.path}: ${i.message}`);
  // The JSON view lists everything, with a generic "invalid input" for nonsense; the Form only lists what has no field.
  const listed =
    active === 'json'
      ? [...(generic ? ['invalid input'] : []), ...lines(issues)]
      : lines(issues.filter((i) => !FIELD_PATH.test(i.path)));

  const update = (changes: Obj) => {
    if (obj) onChange(JSON.stringify({ ...obj, ...changes }, null, 2));
  };

  const stepsValue = obj?.steps;
  const steps: Obj[] = Array.isArray(stepsValue)
    ? stepsValue.map((s) => (typeof s === 'object' && s !== null && !Array.isArray(s) ? (s as Obj) : {}))
    : [];
  const setStep = (index: number, changes: Obj) =>
    update({ steps: steps.map((s, i) => (i === index ? { ...s, ...changes } : s)) });

  return (
    <section className="flex flex-col gap-2">
      <div className="flex gap-2 border-b border-gray-700 text-sm">
        {(['form', 'json'] as const).map((t) => (
          <button
            key={t}
            disabled={t === 'form' && !obj}
            className={`px-3 py-1 disabled:opacity-40 ${active === t ? 'border-b-2 border-gray-200 font-medium' : 'text-gray-400'}`}
            onClick={() => setTab(t)}
          >
            {t === 'form' ? 'Form' : 'JSON'}
          </button>
        ))}
      </div>
      {active === 'json' ? (
        <textarea
          aria-label="Agent JSON"
          spellCheck={false}
          className="h-96 w-full resize-y rounded border border-gray-700 p-2 font-mono text-sm"
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            Name
            <input className={fc(err('name'))} value={str(obj?.name)} onChange={(e) => update({ name: e.target.value })} />
            <Msg m={err('name')} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Description
            <input
              className={fc(err('description'))}
              value={str(obj?.description)}
              onChange={(e) => update({ description: e.target.value })}
            />
            <Msg m={err('description')} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span>
              Model <span className="text-red-700">* required</span>
            </span>
            <select aria-label="Model" className={fc(err('model'))} value={str(obj?.model)} onChange={(e) => update({ model: e.target.value })}>
              {str(obj?.model) === '' && <option value="">Select a model</option>}
              {str(obj?.model) !== '' && !MODELS.some((m) => m.id === obj?.model) && (
                <option value={str(obj?.model)}>{str(obj?.model)} (unknown)</option>
              )}
              {(Object.keys(PROVIDER_NAMES) as Provider[]).map((p) => (
                <optgroup key={p} label={PROVIDER_NAMES[p]}>
                  {MODELS.filter((m) => m.provider === p).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <Msg m={err('model')} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            System
            <textarea
              className={fc(err('system'))}
              rows={4}
              value={str(obj?.system)}
              onChange={(e) => update({ system: e.target.value })}
            />
            <Msg m={err('system')} />
          </label>
          <div className="flex flex-col gap-2 text-sm">
            <span>Steps</span>
            {stepsValue !== undefined && !Array.isArray(stepsValue) ? (
              <p className="text-amber-400">steps is not an array. Fix it in the JSON tab.</p>
            ) : (
              <>
                {steps.map((step, i) => (
                  <div key={i} className="flex flex-col gap-1 rounded border border-gray-700 p-2">
                    <div className="flex gap-2">
                      <input
                        aria-label={`Step ${i + 1} id`}
                        className={fc(err(`steps.${i}.id`))}
                        placeholder="id"
                        value={str(step.id)}
                        onChange={(e) => setStep(i, { id: e.target.value })}
                      />
                      <button
                        className="rounded border border-gray-700 px-2"
                        onClick={() => update({ steps: steps.filter((_, j) => j !== i) })}
                      >
                        Remove
                      </button>
                    </div>
                    <Msg m={err(`steps.${i}.id`)} />
                    <textarea
                      aria-label={`Step ${i + 1} prompt`}
                      className={fc(err(`steps.${i}.prompt`))}
                      rows={4}
                      placeholder="prompt"
                      value={str(step.prompt)}
                      onChange={(e) => setStep(i, { prompt: e.target.value })}
                    />
                    <Msg m={err(`steps.${i}.prompt`)} />
                  </div>
                ))}
                <button
                  className="self-start rounded border border-gray-700 px-2 py-1"
                  onClick={() => update({ steps: [...steps, { id: '', prompt: '' }] })}
                >
                  Add step
                </button>
              </>
            )}
          </div>
          <InputsEditor inputs={obj?.inputs} err={err} onChange={(inputs) => update({ inputs })} values={values} setValues={setValues} />
        </div>
      )}
      {listed.length > 0 && (
        <ul className="font-mono text-sm text-red-400" role="alert">
          {listed.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
