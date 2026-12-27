/**
 * In-memory Supabase double for the sync engine unit tests.
 * Supports the small query surface src/backend/server/sync.ts uses:
 *   select(cols).eq/in/is/contains/limit  (awaited -> rows, or maybeSingle/single)
 *   insert(row|rows)[.select().maybeSingle()]
 *   upsert(row|rows, { onConflict, ignoreDuplicates })
 *   update(patch).eq/in/is [.select()]
 * Unique keys are enforced per table from `uniqueKeys`.
 */

type Row = Record<string, unknown>;

interface TableDef {
  pk: string[];
  defaults?: Row;
}

export class FakeDb {
  tables = new Map<string, Row[]>();
  defs: Record<string, TableDef>;

  constructor(defs: Record<string, TableDef>) {
    this.defs = defs;
  }

  reset() {
    this.tables.clear();
  }

  rows(table: string): Row[] {
    if (!this.tables.has(table)) this.tables.set(table, []);
    return this.tables.get(table)!;
  }

  seed(table: string, rows: Row[]) {
    this.rows(table).push(...rows.map((r) => ({ ...r })));
  }

  from(table: string) {
    return new Query(this, table);
  }
}

class Query implements PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }> {
  private op: "select" | "insert" | "upsert" | "update" = "select";
  private filters: Array<(r: Row) => boolean> = [];
  private payload: Row | Row[] | null = null;
  private conflict: string[] = [];
  private ignoreDuplicates = false;
  private wantSingle: "none" | "maybe" | "single" = "none";
  private limitN: number | null = null;
  private returning = false;
  private columns = "*";

  constructor(private db: FakeDb, private table: string) {}

  select(cols = "*") {
    this.columns = cols;
    if (this.op !== "select") this.returning = true;
    return this;
  }
  insert(payload: Row | Row[]) {
    this.op = "insert";
    this.payload = payload;
    return this;
  }
  upsert(payload: Row | Row[], opts: { onConflict?: string; ignoreDuplicates?: boolean } = {}) {
    this.op = "upsert";
    this.payload = payload;
    this.conflict = (opts.onConflict ?? "").split(",").filter(Boolean);
    this.ignoreDuplicates = opts.ignoreDuplicates === true;
    return this;
  }
  update(patch: Row) {
    this.op = "update";
    this.payload = patch;
    return this;
  }
  eq(col: string, value: unknown) {
    this.filters.push((r) => r[col] === value);
    return this;
  }
  in(col: string, values: unknown[]) {
    this.filters.push((r) => values.includes(r[col]));
    return this;
  }
  is(col: string, value: null | boolean) {
    this.filters.push((r) => (r[col] ?? null) === value);
    return this;
  }
  contains(col: string, sub: unknown) {
    this.filters.push((r) => JSON.stringify(r[col]).includes(JSON.stringify(sub).slice(1, -1)));
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  maybeSingle() {
    this.wantSingle = "maybe";
    return this;
  }
  single() {
    this.wantSingle = "single";
    return this;
  }

  private def() {
    return this.db.defs[this.table] ?? { pk: ["id"] };
  }

  private applyDefaults(row: Row): Row {
    return { ...(this.def().defaults ?? {}), ...row };
  }

  private sameKey(a: Row, b: Row, keys: string[]): boolean {
    return keys.every((k) => a[k] === b[k]);
  }

  private execute(): { data: unknown; error: { code?: string; message: string } | null } {
    const rows = this.db.rows(this.table);
    const def = this.def();

    if (this.op === "select") {
      let out = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.limitN !== null) out = out.slice(0, this.limitN);
      out = out.map((r) => ({ ...r }));
      return this.finish(out);
    }

    if (this.op === "insert") {
      const incoming = (Array.isArray(this.payload) ? this.payload : [this.payload!]).map((r) => this.applyDefaults(r));
      for (const row of incoming) {
        if (rows.some((existing) => this.sameKey(existing, row, def.pk))) {
          return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
        }
      }
      for (const row of incoming) rows.push({ ...row });
      return this.finish(incoming.map((r) => ({ ...r })));
    }

    if (this.op === "upsert") {
      const incoming = (Array.isArray(this.payload) ? this.payload : [this.payload!]).map((r) => this.applyDefaults(r));
      const keys = (this.conflict.length ? this.conflict : def.pk).filter(Boolean);
      const written: Row[] = [];
      for (const row of incoming) {
        const idx = rows.findIndex((existing) => this.sameKey(existing, row, keys));
        if (idx >= 0) {
          if (!this.ignoreDuplicates) rows[idx] = { ...rows[idx], ...row };
          written.push({ ...rows[idx] });
        } else {
          rows.push({ ...row });
          written.push({ ...row });
        }
      }
      return this.finish(written);
    }

    // update
    const patch = this.payload as Row;
    const updated: Row[] = [];
    for (const row of rows) {
      if (this.filters.every((f) => f(row))) {
        Object.assign(row, patch);
        updated.push({ ...row });
      }
    }
    return this.finish(updated);
  }

  private finish(rows: Row[]): { data: unknown; error: { code?: string; message: string } | null } {
    if (this.op === "select") {
      if (this.wantSingle === "maybe") return { data: rows[0] ?? null, error: null };
      if (this.wantSingle === "single") {
        return rows[0] ? { data: rows[0], error: null } : { data: null, error: { code: "PGRST116", message: "no rows" } };
      }
      return { data: this.project(rows), error: null };
    }
    if (this.returning) {
      const projected = this.project(rows);
      if (this.wantSingle === "maybe") return { data: projected[0] ?? null, error: null };
      if (this.wantSingle === "single") return { data: projected[0] ?? null, error: projected[0] ? null : { code: "PGRST116", message: "no rows" } };
      return { data: projected, error: null };
    }
    return { data: null, error: null };
  }

  private project(rows: Row[]): Row[] {
    if (this.columns.trim() === "*") return rows;
    const cols = this.columns.split(",").map((c) => c.trim()).filter(Boolean);
    return rows.map((r) => {
      const out: Row = {};
      for (const c of cols) out[c] = r[c];
      return out;
    });
  }

  then<TResult1 = { data: unknown; error: { code?: string; message: string } | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: { code?: string; message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}
