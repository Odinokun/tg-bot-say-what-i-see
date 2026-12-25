/** The part of D1 the bot uses. Tests run the same queries on the SQLite of Node. */
export interface Database {
  prepare(sql: string): Statement;
  /** Runs all the statements or none of them. */
  batch(statements: Statement[]): Promise<Outcome[]>;
}

export interface Statement {
  bind(...values: unknown[]): Statement;
  first<Row>(): Promise<Row | null>;
  all<Row>(): Promise<{ results: Row[] }>;
  run(): Promise<Outcome>;
}

interface Outcome {
  meta: { changes: number };
}

/** Moments are stored as Unix time in seconds. */
export function toUnix(moment: Date): number {
  return Math.floor(moment.getTime() / 1000);
}
