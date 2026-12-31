declare module 'sql.js' {
  export type SqlValue = number | string | Uint8Array | null;

  export interface Statement {
    bind(values?: SqlValue[] | Record<string, SqlValue>): boolean;
    step(): boolean;
    getAsObject(params?: SqlValue[] | Record<string, SqlValue>): Record<string, SqlValue>;
    free(): boolean;
  }

  export class Database {
    constructor(data?: ArrayLike<number> | Buffer | null);
    exec(sql: string): unknown[];
    run(sql: string, params?: SqlValue[] | Record<string, SqlValue>): this;
    prepare(sql: string, params?: SqlValue[] | Record<string, SqlValue>): Statement;
    export(): Uint8Array;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: typeof Database;
  }

  export default function initSqlJs(config?: {
    locateFile?: (file: string, prefix: string) => string;
  }): Promise<SqlJsStatic>;
}
