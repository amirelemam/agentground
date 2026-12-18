import type { RunResult } from '../../src/core/run';

export default function RunView({ result }: { result: RunResult }) {
  return (
    <section className="mt-4 flex flex-col gap-3" aria-label="Run result">
      <h2 className="font-semibold">Result</h2>
      {result.steps.map((step) => (
        <div key={step.id} className="rounded border border-gray-700 p-2">
          <p className="mb-1 text-sm text-gray-400">
            {step.id} · {step.inputTokens} in / {step.outputTokens} out tokens · {step.latencyMs} ms
          </p>
          <p className="whitespace-pre-wrap">{step.output}</p>
        </div>
      ))}
      {result.error && (
        <p className="text-sm text-red-400" role="alert">
          {result.error}
        </p>
      )}
      <p className="text-sm text-gray-400">Saved to ~/.agentground/runs/{result.id}/result.json</p>
    </section>
  );
}
