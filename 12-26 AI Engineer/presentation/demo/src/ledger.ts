/**
 * The run's record: one JSON line per event, from every agent and from the platform, in the
 * order they happened. Each event names who did it and why (the policy rule, the approver),
 * so what happened and why are the same record. `npm run events` reads it back.
 *
 * The StackQL servers keep their own audit logs in logs/<run>, one per server: a second,
 * independent record of every statement that reached a provider.
 */
import { appendFileSync } from 'node:fs';

export type Event = {
  at: string;
  /** milliseconds on this process's monotonic clock: durations between events, whatever the wall clock does */
  t?: number;
  /** an agent's name, `platform` for the platform's own looks, or `person` */
  actor: string;
  /** look, propose, platform-look, applied, noop, held, approved, declined, refused, failed, sent-back, report, error */
  kind: string;
  statement?: string;
  summary?: string;
  rule?: string;
  key?: string;
  detail?: string;
  rows?: number;
  ms?: number;
  by?: string;
};

let file: string | undefined;
const events: Event[] = [];

export function openLedger(path: string): void {
  file = path;
}

export function record(event: Omit<Event, 'at' | 't'>): Event {
  const e: Event = { at: new Date().toISOString(), t: Math.round(performance.now()), ...event };
  events.push(e);
  if (file) appendFileSync(file, `${JSON.stringify(e)}\n`);
  return e;
}

/** the last write applied to the same thing by someone else, for "already so: changed by iac 2.1 s ago" */
export function lastApplied(key: string, notBy: string): Event | undefined {
  return [...events].reverse().find((e) => e.kind === 'applied' && e.key === key && e.actor !== notBy);
}
