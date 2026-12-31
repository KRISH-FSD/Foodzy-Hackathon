'use client';

import { useLanguage } from '@/components/Language';
import { useState } from 'react';
import { ChevronDown, ChevronRight, ShieldAlert, Wrench, CheckCircle2, Loader2 } from 'lucide-react';

export interface ToolInvocationPart {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  state: 'partial-call' | 'call' | 'result';
  result?: unknown;
}

function getToolStatus(invocation: ToolInvocationPart) {
  const isDone = invocation.state === 'result';
  const resultObj =
    invocation.result && typeof invocation.result === 'object'
      ? (invocation.result as Record<string, unknown>)
      : null;
  const hasError = Boolean(resultObj && ('error' in resultObj || resultObj.isError));
  return { isDone, resultObj, hasError };
}

export function ToolCallTrace({ invocation }: { invocation: ToolInvocationPart }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const { isDone, resultObj, hasError } = getToolStatus(invocation);

  return (
    <div className="my-1.5 rounded-lg border border-slate-200 bg-slate-50/90 text-xs overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-slate-100 transition-colors"
      >
        <span className="flex items-center gap-2 font-medium text-slate-700">
          {!isDone ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-500" />
          ) : hasError ? (
            <ShieldAlert className="w-3.5 h-3.5 text-red-500" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          )}
          <Wrench className="w-3 h-3 text-slate-600" />
          <code className="font-mono text-[12px] text-slate-800">{invocation.toolName}</code>
          {hasError && resultObj?.error ? (
            <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
              {String(resultObj.error)}
            </span>
          ) : null}
        </span>
        <span className="flex items-center gap-1 text-slate-600">
          <span>{t(isDone ? (hasError ? 'Blocked' : 'MCP OK') : 'Running')}</span>
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </span>
      </button>

      {open && (
        <div className="border-t border-slate-200 bg-white px-3 py-2 space-y-2">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-600 mb-0.5">
              {t('Input')}{' '}
            </div>
            <pre className="overflow-x-auto rounded bg-slate-900 p-2 text-[12px] text-slate-100">
              {JSON.stringify(invocation.args, null, 2)}
            </pre>
          </div>
          {isDone && invocation.result !== undefined && (
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-600 mb-0.5">
                {t('Output')}{' '}
              </div>
              <pre className="max-h-48 overflow-auto rounded bg-slate-900 p-2 text-[12px] text-emerald-200">
                {JSON.stringify(invocation.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ToolTraceGroup({ invocations }: { invocations: ToolInvocationPart[] }) {
  const { t } = useLanguage();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (!invocations.length) return null;
  if (invocations.length === 1) return <ToolCallTrace invocation={invocations[0]} />;

  const selected = invocations.find((i) => i.toolCallId === selectedId) ?? null;
  const anyRunning = invocations.some((i) => i.state !== 'result');
  const anyBlocked = invocations.some((i) => getToolStatus(i).hasError);

  return (
    <div className="mcp-trace-group">
      <div className="mcp-trace-bar" role="group" aria-label={t('MCP tool calls')}>
        <span className="mcp-trace-label">
          {anyRunning ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-500" />
          ) : anyBlocked ? (
            <ShieldAlert className="w-3.5 h-3.5 text-red-500" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          )}
          <Wrench className="w-3 h-3" />
          <span>MCP ({invocations.length})</span>
        </span>
        <div className="mcp-trace-pills">
          {invocations.map((inv) => {
            const { isDone, hasError } = getToolStatus(inv);
            const active = selectedId === inv.toolCallId;
            return (
              <button
                key={inv.toolCallId}
                type="button"
                aria-expanded={active}
                className={
                  'mcp-pill' +
                  (active ? ' active' : '') +
                  (hasError ? ' blocked' : '')
                }
                onClick={() => setSelectedId(active ? null : inv.toolCallId)}
              >
                {!isDone ? (
                  <Loader2 className="w-3 h-3 animate-spin text-orange-500" />
                ) : hasError ? (
                  <ShieldAlert className="w-3 h-3 text-red-500" />
                ) : (
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                )}
                <code>{inv.toolName}</code>
              </button>
            );
          })}
        </div>
      </div>

      {selected && (
        <div className="mcp-trace-detail">
          <div className="between">
            <code className="font-mono text-xs font-bold text-slate-800">{selected.toolName}</code>
            <span className="text-[11px] font-semibold text-slate-500">
              {t(
                selected.state === 'result'
                  ? getToolStatus(selected).hasError
                    ? 'Blocked'
                    : 'MCP OK'
                  : 'Running',
              )}
            </span>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5">
              {t('Input')}
            </div>
            <pre className="overflow-x-auto rounded bg-slate-900 p-2 text-[12px] text-slate-100">
              {JSON.stringify(selected.args, null, 2)}
            </pre>
          </div>
          {selected.state === 'result' && selected.result !== undefined && (
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5">
                {t('Output')}
              </div>
              <pre className="max-h-48 overflow-auto rounded bg-slate-900 p-2 text-[12px] text-emerald-200">
                {JSON.stringify(selected.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
