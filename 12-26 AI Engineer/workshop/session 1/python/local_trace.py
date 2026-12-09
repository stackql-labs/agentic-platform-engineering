"""A trace processor that writes each trace to traces/<trace_id>.json.

The SDK sends every trace to the OpenAI dashboard of the organization that owns
your API key. If you cannot sign in to that organization, read the local copy.
"""

import json
import os
from pathlib import Path
from typing import Any

from agents import Span, Trace, TracingProcessor

TRACES_DIR = Path(__file__).resolve().parent / "traces"


def _to_json(value: Any) -> Any:
    """Turn OpenAI response objects into plain JSON."""
    if hasattr(value, "model_dump"):
        return value.model_dump(exclude_none=True)
    return str(value)


class LocalTraceFile(TracingProcessor):
    def __init__(self) -> None:
        # trace id -> span id -> (parent span id, span)
        self._spans: dict[str, dict[str, tuple[str | None, dict[str, Any]]]] = {}

    def path(self, trace_id: str) -> str:
        """The trace file, relative to the current folder."""
        return os.path.relpath(TRACES_DIR / f"{trace_id}.json")

    def on_trace_start(self, trace: Trace) -> None:
        self._spans[trace.trace_id] = {}

    def on_span_start(self, span: Span[Any]) -> None:
        pass

    def on_span_end(self, span: Span[Any]) -> None:
        exported = span.export() or {}
        node = {**exported.get("span_data", {}), "started_at": span.started_at, "ended_at": span.ended_at}
        if span.span_data.type == "response":
            # The dashboard looks a model call up by its response_id.
            # Keep what was sent to the model and what came back.
            response = span.span_data.response
            node["input"] = span.span_data.input
            node["output"] = response.output if response else None
        if span.error:
            node["error"] = span.error
        self._spans.setdefault(span.trace_id, {})[span.span_id] = (span.parent_id, node)

    def on_trace_end(self, trace: Trace) -> None:
        # Nest each span under its parent: the run, the agent, each turn of the loop,
        # then the model call and tool calls of that turn.
        spans = self._spans.pop(trace.trace_id, {})
        roots: list[dict[str, Any]] = []
        for parent_id, node in sorted(spans.values(), key=lambda item: item[1]["started_at"] or ""):
            if parent_id in spans:
                spans[parent_id][1].setdefault("children", []).append(node)
            else:
                roots.append(node)
        TRACES_DIR.mkdir(exist_ok=True)
        (TRACES_DIR / f"{trace.trace_id}.json").write_text(
            json.dumps({**(trace.export() or {}), "spans": roots}, indent=2, ensure_ascii=False, default=_to_json),
            encoding="utf-8",
        )

    def shutdown(self) -> None:
        pass

    def force_flush(self) -> None:
        pass
