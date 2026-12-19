// The agent part of the morning debrief: what each agent did and skipped since
// the last one, in the run's own recorded explanations. Email renders it now;
// Telegram, web and mobile read the same shape.

/** Recorded run events the debrief reports, oldest kind of interest first. */
export const DEBRIEF_ACTION_KINDS = [
  "fill",
  "skip",
  "hold",
  "release",
  "ended",
] as const;
export type DebriefActionKind = (typeof DEBRIEF_ACTION_KINDS)[number];

export type DebriefAction = {
  /** ISO time the event was recorded. */
  at: string;
  kind: DebriefActionKind;
  /** The run's own explanation: what happened, which rule, what changes it next. */
  text: string;
};

export type DebriefAgent = {
  runId: string;
  name: string;
  mode: "paper" | "live";
  /** Held means a hold is on: paused by the user, a closed market or a limit. */
  status: "running" | "held" | "ended";
  /** Why it is held, in words; empty unless held. */
  holdReasons: string[];
  /** Newest first, at most `DEBRIEF_ACTIONS_PER_AGENT`. */
  actions: DebriefAction[];
  /** Actions in the window left out of `actions`. */
  omitted: number;
  /**
   * When the agent placed and skipped nothing: its latest recorded decision
   * in the window, such as why it held. Null when it made none.
   */
  quiet: string | null;
  /** Watcher findings waiting on the user. */
  openFindings: number;
  /**
   * The agent's note to the user in its own voice, written by a model from
   * the fields above and checked against them. Null when no model wrote one
   * or its note failed the checks; the recorded lines stand in.
   */
  note: string | null;
  /** The model that wrote `note`, or `template` when there is none. */
  noteModel: string;
};

export type AgentDebrief = {
  /** The window, ISO times: events at or after `since` and before `until`. */
  since: string;
  until: string;
  agents: DebriefAgent[];
};

export const DEBRIEF_ACTIONS_PER_AGENT = 5;
