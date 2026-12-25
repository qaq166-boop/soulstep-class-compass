/**
 * A minimal in-memory stand-in for the Supabase JS client, supporting only
 * the query shapes this feature uses (select/eq/is/gt/not/in/order/limit/
 * maybeSingle/single/insert/update, plus awaiting an update chain). Rows are
 * returned as seeded, including nested objects for embedded relations — the
 * fake does not parse select strings, it only applies top-level filters.
 * Pass the result as the supabase client with `as unknown as SupabaseClient<Database>`.
 */
export type FakeRow = Record<string, unknown>;

export type FakeDb = {
  tables: Record<string, FakeRow[]>;
  from: (table: string) => FakeQuery;
};

type Filter = (row: FakeRow) => boolean;

class FakeQuery {
  private filters: Filter[] = [];
  private op: "select" | "update" | "insert" = "select";
  private patch: FakeRow | null = null;
  private inserted: FakeRow | null = null;
  private orderBy: { col: string; asc: boolean } | null = null;
  private limitN: number | null = null;

  constructor(
    private db: FakeDb,
    private table: string,
  ) {}

  select(_cols: string): this {
    return this;
  }

  eq(col: string, value: unknown): this {
    this.filters.push((row) => row[col] === value);
    return this;
  }

  is(col: string, value: unknown): this {
    this.filters.push((row) => (value === null ? row[col] == null : row[col] === value));
    return this;
  }

  gt(col: string, value: string): this {
    this.filters.push((row) => typeof row[col] === "string" && (row[col] as string) > value);
    return this;
  }

  not(col: string, op: string, value: unknown): this {
    if (op === "is" && value === null) {
      this.filters.push((row) => row[col] != null);
    }
    return this;
  }

  in(col: string, values: unknown[]): this {
    this.filters.push((row) => values.includes(row[col]));
    return this;
  }

  order(col: string, opts: { ascending: boolean }): this {
    this.orderBy = { col, asc: opts.ascending };
    return this;
  }

  limit(n: number): this {
    this.limitN = n;
    return this;
  }

  insert(row: FakeRow): this {
    this.op = "insert";
    const stored = { ...row, id: row["id"] ?? `fake-${Math.random().toString(36).slice(2)}` };
    (this.db.tables[this.table] ??= []).push(stored);
    this.inserted = stored;
    return this;
  }

  update(patch: FakeRow): this {
    this.op = "update";
    this.patch = patch;
    return this;
  }

  private rows(): FakeRow[] {
    let rows = (this.db.tables[this.table] ?? []).filter((row) =>
      this.filters.every((f) => f(row)),
    );
    if (this.op === "insert" && this.inserted) rows = [this.inserted];
    if (this.orderBy) {
      const { col, asc } = this.orderBy;
      rows = [...rows].sort((a, b) => {
        const av = String(a[col] ?? "");
        const bv = String(b[col] ?? "");
        return asc ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    if (this.limitN !== null) rows = rows.slice(0, this.limitN);
    return rows;
  }

  async maybeSingle(): Promise<{ data: FakeRow | null; error: null }> {
    return { data: this.rows()[0] ?? null, error: null };
  }

  async single(): Promise<{
    data: FakeRow | null;
    error: { code: string; message: string } | null;
  }> {
    const row = this.rows()[0];
    if (!row) return { data: null, error: { code: "PGRST116", message: "no rows" } };
    return { data: row, error: null };
  }

  then<TResult1 = { data: FakeRow[]; error: null }, TResult2 = never>(
    onfulfilled?:
      ((value: { data: FakeRow[]; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    if (this.op === "update" && this.patch) {
      for (const row of this.rows()) Object.assign(row, this.patch);
    }
    return Promise.resolve({ data: this.rows(), error: null }).then(onfulfilled, onrejected);
  }
}

export function createFakeSupabase(tables: Record<string, FakeRow[]> = {}): FakeDb {
  const db: FakeDb = {
    tables: Object.fromEntries(
      Object.entries(tables).map(([name, rows]) => [name, rows.map((row) => ({ ...row }))]),
    ),
    from(table: string) {
      return new FakeQuery(db, table);
    },
  };
  return db;
}
