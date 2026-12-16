import { and, eq, inArray, type SQL } from 'drizzle-orm';
import type {
  PgColumn,
  PgDatabase,
  PgQueryResultHKT,
  PgTable,
  PgUpdateSetSource,
} from 'drizzle-orm/pg-core';

/**
 * A state machine is the one place a module lists its states and the moves
 * between them. Every write of a status column goes through `transition`,
 * which only updates a row whose current state may legally move to `to`.
 */
export interface StateMachine<S extends string> {
  readonly name: string;
  readonly states: readonly S[];
  /** States a row may be in for a move to `to`. Empty for initial-only states. */
  allowedFrom(to: S): readonly S[];
  canTransition(from: S, to: S): boolean;
  isFinal(state: S): boolean;
}

/** A code path asked for a move the machine does not allow. A programming error. */
export class IllegalTransitionError extends Error {
  constructor(
    readonly machine: string,
    readonly from: string | undefined,
    readonly to: string,
  ) {
    super(
      from === undefined
        ? `${machine}: no state may move to ${to}`
        : `${machine}: ${from} -> ${to} is not allowed`,
    );
    this.name = 'IllegalTransitionError';
  }
}

/**
 * The row was not in an allowed source state when the update ran: another
 * writer moved it first, or it does not exist. Callers re-read and decide.
 */
export class TransitionConflictError extends Error {
  constructor(
    readonly machine: string,
    readonly id: string,
    readonly to: string,
  ) {
    super(`${machine} ${id}: lost the race to move to ${to}`);
    this.name = 'TransitionConflictError';
  }
}

export function defineStateMachine<S extends string>(
  name: string,
  /** from -> allowed targets. Every state must appear as a key. */
  transitions: { readonly [K in S]: readonly S[] },
): StateMachine<S> {
  const states = Object.keys(transitions) as S[]; // keys are exactly S by the mapped type
  const sources = new Map<S, S[]>(states.map((state) => [state, []]));
  for (const from of states)
    for (const to of transitions[from]) {
      if (!sources.has(to))
        throw new Error(`${name}: unknown target state ${to}`);
      sources.get(to)!.push(from); // every state was seeded above
    }
  return {
    name,
    states,
    allowedFrom: (to) => sources.get(to) ?? [],
    canTransition: (from, to) => transitions[from]?.includes(to) ?? false,
    isFinal: (state) => transitions[state]?.length === 0,
  };
}

/** Throws if `from -> to` is not in the machine. For in-memory checks. */
export function assertTransition<S extends string>(
  machine: StateMachine<S>,
  from: S,
  to: S,
) {
  if (!machine.canTransition(from, to))
    throw new IllegalTransitionError(machine.name, from, to);
}

// Any drizzle Postgres database or transaction handle.
type Executor = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;

export interface TransitionInput<T extends PgTable, S extends string> {
  table: T;
  machine: StateMachine<S>;
  idColumn: PgColumn;
  stateColumn: PgColumn;
  /** Property name of the state column in the table's insert type. */
  stateKey: keyof T['$inferInsert'] & string;
  id: string;
  to: S;
  /** Narrow the allowed sources further (must be a subset of the machine's). */
  from?: readonly S[];
  /** Other columns to write in the same statement. */
  set?: PgUpdateSetSource<T>;
  /** Extra guards ANDed into the WHERE, such as "signed bytes are null". */
  where?: (SQL | undefined)[];
}

/**
 * The states a row may be in to move to `to`, narrowed by `from`. For a
 * conditional update that cannot use `transition` as is, such as one whose
 * database role may not read every column back.
 */
export function sourcesFor<S extends string>(
  machine: StateMachine<S>,
  to: S,
  from?: readonly S[],
) {
  const allowed = machine.allowedFrom(to);
  if (!allowed.length)
    throw new IllegalTransitionError(machine.name, undefined, to);
  if (!from) return allowed;
  for (const state of from)
    if (!allowed.includes(state))
      throw new IllegalTransitionError(machine.name, state, to);
  return from;
}

/**
 * `UPDATE t SET state = $to, ... WHERE id = $id AND state = ANY($from) RETURNING *`.
 * Returns the updated row, or null when the row was not in an allowed state
 * (a lost race). The caller must handle null; `requireTransition` throws.
 */
export async function transition<T extends PgTable, S extends string>(
  db: Executor,
  input: TransitionInput<T, S>,
): Promise<T['$inferSelect'] | null> {
  const from = sourcesFor(input.machine, input.to, input.from);
  const values = {
    ...input.set,
    [input.stateKey]: input.to,
  } as PgUpdateSetSource<T>; // the state key is a column of T by its type
  const rows = (await db
    .update(input.table)
    .set(values)
    .where(
      and(
        eq(input.idColumn, input.id),
        inArray(input.stateColumn, [...from]),
        ...(input.where ?? []),
      ),
    )
    .returning()) as T['$inferSelect'][]; // returning() with no fields yields full rows
  return rows[0] ?? null;
}

/** Like `transition`, but a lost race throws `TransitionConflictError`. */
export async function requireTransition<T extends PgTable, S extends string>(
  db: Executor,
  input: TransitionInput<T, S>,
): Promise<T['$inferSelect']> {
  const row = await transition(db, input);
  if (!row)
    throw new TransitionConflictError(input.machine.name, input.id, input.to);
  return row;
}
