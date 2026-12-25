import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import type { Database, Statement } from '../src/database.ts';
import type { Telegram } from '../src/telegram.ts';

const MIGRATIONS = new URL('../migrations/', import.meta.url);

/** An empty database in memory with every migration applied. */
export function openDatabase(): DatabaseSync {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of readdirSync(MIGRATIONS).sort()) {
    sqlite.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8'));
  }
  return sqlite;
}

/** Gives SQLite of Node the interface of D1. */
export function asD1(sqlite: DatabaseSync): Database {
  const prepare = (sql: string, values: SQLInputValue[] = []): Statement => {
    const statement = sqlite.prepare(sql);
    return {
      bind: (...bound) => prepare(sql, bound as SQLInputValue[]),
      first: async <Row>() => (statement.get(...values) as Row | undefined) ?? null,
      all: async <Row>() => ({ results: statement.all(...values) as Row[] }),
      run: async () => ({ meta: { changes: Number(statement.run(...values).changes) } }),
    };
  };

  return {
    prepare: (sql) => prepare(sql),
    batch: async (statements) => {
      sqlite.exec('BEGIN');
      try {
        const outcomes = [];
        for (const statement of statements) outcomes.push(await statement.run());
        sqlite.exec('COMMIT');
        return outcomes;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

export interface TelegramCall {
  method: string;
  parameters: Record<string, unknown>;
}

/** Records what the bot sends. `answer` gives results to methods that need one. */
export function fakeTelegram(answer: (call: TelegramCall) => unknown = () => true) {
  const calls: TelegramCall[] = [];
  const telegram: Telegram = async <Result>(method: string, parameters: object) => {
    const call = { method, parameters: parameters as Record<string, unknown> };
    calls.push(call);
    return answer(call) as Result;
  };
  return { telegram, calls };
}
