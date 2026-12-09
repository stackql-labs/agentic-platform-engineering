// A trace processor that writes each trace to traces/<trace_id>.json.
// The SDK sends every trace to the OpenAI dashboard of the organization that owns
// your API key. If you cannot sign in to that organization, read the local copy.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Span, SpanData, Trace, TracingProcessor } from '@openai/agents';

const TRACES_DIR = fileURLToPath(new URL('./traces/', import.meta.url));

type SpanNode = Record<string, unknown> & { started_at: string | null; children?: SpanNode[] };

export class LocalTraceFile implements TracingProcessor {
  // trace id -> span id -> [parent span id, span]
  #spans = new Map<string, Map<string, [string | null, SpanNode]>>();

  // The trace file, relative to the current folder.
  path(traceId: string): string {
    return relative(process.cwd(), join(TRACES_DIR, `${traceId}.json`));
  }

  async onTraceStart(trace: Trace): Promise<void> {
    this.#spans.set(trace.traceId, new Map());
  }

  async onSpanStart(): Promise<void> {}

  async onSpanEnd(span: Span<SpanData>): Promise<void> {
    const exported = span.toJSON() as { span_data?: Record<string, unknown> } | null;
    const node: SpanNode = { ...exported?.span_data, started_at: span.startedAt, ended_at: span.endedAt };
    const data = span.spanData;
    if (data.type === 'response') {
      // The dashboard looks a model call up by its response_id.
      // Keep what was sent to the model and what came back.
      node.input = data._input;
      node.output = data._response?.output;
    }
    if (span.error) node.error = span.error;
    const spans = this.#spans.get(span.traceId) ?? new Map();
    spans.set(span.spanId, [span.parentId, node]);
    this.#spans.set(span.traceId, spans);
  }

  async onTraceEnd(trace: Trace): Promise<void> {
    // Nest each span under its parent: the run, the agent, each turn of the loop,
    // then the model call and tool calls of that turn.
    const spans = this.#spans.get(trace.traceId) ?? new Map<string, [string | null, SpanNode]>();
    this.#spans.delete(trace.traceId);
    const roots: SpanNode[] = [];
    const byStart = [...spans.values()].sort((a, b) => String(a[1].started_at).localeCompare(String(b[1].started_at)));
    for (const [parentId, node] of byStart) {
      const parent = parentId ? spans.get(parentId) : undefined;
      if (parent) (parent[1].children ??= []).push(node);
      else roots.push(node);
    }
    mkdirSync(TRACES_DIR, { recursive: true });
    writeFileSync(join(TRACES_DIR, `${trace.traceId}.json`), JSON.stringify({ ...trace.toJSON(), spans: roots }, null, 2) + '\n');
  }

  async shutdown(): Promise<void> {}

  async forceFlush(): Promise<void> {}
}
