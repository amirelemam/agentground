import { useState } from 'react';

type Obj = Record<string, unknown>;

const TYPES = ['string', 'text', 'number', 'boolean', 'select'] as const;
const fc = (error?: string) => `w-full rounded border p-1 text-sm ${error ? 'border-red-500' : 'border-gray-700'}`;
const Msg = ({ m }: { m?: string }) => (m ? <span className="text-xs text-red-400">{m}</span> : null);

const str = (v: unknown) => (typeof v === 'string' ? v : '');

// Applies changes to an entry; a value of undefined removes the key.
function merge(entry: Obj, changes: Obj): Obj {
  const next = { ...entry, ...changes };
  for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
  return next;
}

function TextListField({ label, value, error, onChange }: { label: string; value: string[]; error?: string; onChange: (v: string[]) => void }) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');
  return (
    <textarea
      aria-label={label}
      className={fc(error)}
      rows={3}
      placeholder="one option per line"
      value={focused ? draft : value.join('\n')}
      onFocus={() => {
        setDraft(value.join('\n'));
        setFocused(true);
      }}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        setDraft(e.target.value);
        onChange(e.target.value.split('\n').filter((line) => line.trim() !== ''));
      }}
    />
  );
}

function NumberDefault({ label, value, error, onChange }: { label: string; value: unknown; error?: string; onChange: (v: number | undefined) => void }) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      className={fc(error)}
      value={focused ? draft : value === undefined ? '' : String(value)}
      onFocus={() => {
        setDraft(value === undefined ? '' : String(value));
        setFocused(true);
      }}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = Number(e.target.value);
        onChange(e.target.value.trim() !== '' && Number.isFinite(n) ? n : undefined);
      }}
    />
  );
}

function DefaultField({ entry, label, error, set }: { entry: Obj; label: string; error?: string; set: (changes: Obj) => void }) {
  switch (entry.type) {
    case 'number':
      return <NumberDefault label={label} value={entry.default} error={error} onChange={(v) => set({ default: v })} />;
    case 'boolean':
      return (
        <input
          aria-label={label}
          type="checkbox"
          checked={entry.default === true}
          onChange={(e) => set({ default: e.target.checked ? true : undefined })}
        />
      );
    case 'select': {
      const options = Array.isArray(entry.options) ? entry.options.filter((o): o is string => typeof o === 'string') : [];
      return (
        <select
          aria-label={label}
          className={fc(error)}
          value={typeof entry.default === 'string' ? entry.default : ''}
          onChange={(e) => set({ default: e.target.value === '' ? undefined : e.target.value })}
        >
          <option value="">No default</option>
          {options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      );
    }
    default:
      return (
        <input
          aria-label={label}
          className={fc(error)}
          value={str(entry.default)}
          onChange={(e) => set({ default: e.target.value === '' ? undefined : e.target.value })}
        />
      );
  }
}

export default function InputsEditor({ inputs, err, onChange }: { inputs: unknown; err: (path: string) => string | undefined; onChange: (inputs: Obj[]) => void }) {
  if (inputs !== undefined && !Array.isArray(inputs)) {
    return <p className="text-sm text-amber-400">inputs is not an array. Fix it in the JSON tab.</p>;
  }
  const entries: Obj[] = (inputs ?? []).map((e: unknown) =>
    typeof e === 'object' && e !== null && !Array.isArray(e) ? (e as Obj) : {},
  );
  const setEntry = (i: number, changes: Obj) => onChange(entries.map((e, j) => (j === i ? merge(e, changes) : e)));

  return (
    <div className="flex flex-col gap-2 text-sm">
      <span>Inputs</span>
      {entries.map((entry, i) => {
        const n = i + 1;
        const options = Array.isArray(entry.options) ? entry.options.filter((o): o is string => typeof o === 'string') : [];
        return (
          <div key={i} className="flex flex-col gap-2 rounded border border-gray-700 p-2">
            <div className="flex gap-2">
              <input
                aria-label={`Input ${n} id`}
                className={fc(err(`inputs.${i}.id`))}
                placeholder="id"
                value={str(entry.id)}
                onChange={(e) => setEntry(i, { id: e.target.value })}
              />
              <input
                aria-label={`Input ${n} label`}
                className={fc(err(`inputs.${i}.label`))}
                placeholder="label"
                value={str(entry.label)}
                onChange={(e) => setEntry(i, { label: e.target.value === '' ? undefined : e.target.value })}
              />
              <button className="rounded border border-gray-700 px-2" onClick={() => onChange(entries.filter((_, j) => j !== i))}>
                Remove
              </button>
            </div>
            <Msg m={err(`inputs.${i}.id`) ?? err(`inputs.${i}.label`)} />
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-1">
                Type
                <select
                  aria-label={`Input ${n} type`}
                  className={fc(err(`inputs.${i}.type`))}
                  value={str(entry.type)}
                  onChange={(e) =>
                    setEntry(i, {
                      type: e.target.value,
                      default: undefined,
                      options: e.target.value === 'select' ? (Array.isArray(entry.options) ? entry.options : []) : undefined,
                    })
                  }
                >
                  {!TYPES.includes(entry.type as (typeof TYPES)[number]) && <option value="">Select a type</option>}
                  {TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1">
                <input
                  aria-label={`Input ${n} required`}
                  type="checkbox"
                  checked={entry.required === true}
                  onChange={(e) => setEntry(i, { required: e.target.checked ? true : undefined })}
                />
                Required
              </label>
            </div>
            <Msg m={err(`inputs.${i}.type`) ?? err(`inputs.${i}.required`)} />
            {entry.type === 'select' && (
              <TextListField label={`Input ${n} options`} value={options} error={err(`inputs.${i}.options`)} onChange={(v) => setEntry(i, { options: v })} />
            )}
            <Msg m={err(`inputs.${i}.options`)} />
            {TYPES.includes(entry.type as (typeof TYPES)[number]) && (
              <label className="flex items-center gap-2">
                Default
                <DefaultField entry={entry} label={`Input ${n} default`} error={err(`inputs.${i}.default`)} set={(changes) => setEntry(i, changes)} />
              </label>
            )}
            <Msg m={err(`inputs.${i}.default`)} />
          </div>
        );
      })}
      <button className="self-start rounded border border-gray-700 px-2 py-1" onClick={() => onChange([...entries, { id: '', type: 'string' }])}>
        Add input
      </button>
    </div>
  );
}
