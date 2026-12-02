// Relational queries (db.query.<table>.findMany / findFirst with `with`) for MariaDB.
//
// Drizzle builds these as one SQL statement using LATERAL joins or correlated derived tables. MariaDB supports
// neither, so every such query would fail there. This layer answers the same calls with plain queries that
// MariaDB runs: one query for the rows asked for, then one query per relation (batched with IN), and the
// results are assembled into exactly the same shape Drizzle returns. Call sites don't change.
import {
  and, Column, createTableRelationsHelpers, extractTablesRelationalConfig, getTableColumns, inArray, is, Many,
  getOperators, getOrderByOperators, normalizeRelation, One, SQL, type Relation, type TableRelationalConfig,
} from "drizzle-orm";
import type { MySqlTable } from "drizzle-orm/mysql-core";

type Opts = {
  columns?: Record<string, boolean>;
  with?: Record<string, true | Opts>;
  where?: SQL | undefined | ((fields: Record<string, Column>, ops: ReturnType<typeof getOperators>) => SQL | undefined);
  orderBy?: unknown;
  limit?: number;
  offset?: number;
  extras?: unknown;
};
// The parts of a Drizzle MySQL database or transaction this layer uses.
type Executor = { select: (fields: Record<string, Column>) => { from: (t: MySqlTable) => Query } };
type Query = PromiseLike<Record<string, unknown>[]> & {
  where: (w: SQL | undefined) => Query; orderBy: (...o: (SQL | Column)[]) => Query; limit: (n: number) => Query; offset: (n: number) => Query;
};

const CHUNK = 1000;

export function makeRelational(schema: Record<string, unknown>) {
  const { tables, tableNamesMap } = extractTablesRelationalConfig(schema, createTableRelationsHelpers);
  const tableObj = (tsName: string) => schema[tsName] as MySqlTable;
  const keyOf = (tsName: string, col: Column) => {
    for (const [k, c] of Object.entries(getTableColumns(tableObj(tsName)))) if (c === col || (c.name === col.name)) return k;
    throw new Error(`Column ${col.name} not found on ${tsName}`);
  };
  const orderList = (o: unknown, fields: Record<string, Column>): (SQL | Column)[] => {
    if (!o) return [];
    const v = typeof o === "function" ? (o as (f: unknown, ops: unknown) => unknown)(fields, getOrderByOperators()) : o;
    return (Array.isArray(v) ? v : [v]) as (SQL | Column)[];
  };

  async function load(ex: Executor, tsName: string, opts: Opts, restrict?: { col: Column; values: unknown[] }): Promise<Record<string, unknown>[]> {
    if (opts.extras) throw new Error("Relational query extras are not supported on MariaDB");
    const cfg: TableRelationalConfig = tables[tsName];
    const table = tableObj(tsName);
    const all = getTableColumns(table) as Record<string, Column>;
    // Columns asked for (Drizzle rules: any `true` means only those; otherwise all except `false`).
    const asked = opts.columns ?? {};
    const anyTrue = Object.values(asked).some(Boolean);
    const keep = new Set(Object.keys(all).filter((k) => (anyTrue ? asked[k] === true : asked[k] !== false)));
    const sel = new Set(keep);
    // Keys needed to attach relations (fetched even if not asked for, removed afterwards).
    const rels: { name: string; rel: Relation; o: Opts; fields: Column[]; references: Column[] }[] = [];
    for (const [name, v] of Object.entries(opts.with ?? {})) {
      if (!v) continue;
      const rel = cfg.relations[name];
      if (!rel) throw new Error(`Unknown relation ${tsName}.${name}`);
      const { fields, references } = normalizeRelation(tables, tableNamesMap, rel);
      for (const f of fields) sel.add(keyOf(tsName, f));
      rels.push({ name, rel, o: v === true ? {} : v, fields, references });
    }
    if (restrict) sel.add(keyOf(tsName, restrict.col));
    const selection: Record<string, Column> = {};
    for (const k of sel) selection[k] = all[k];

    const own = typeof opts.where === "function" ? opts.where(all, getOperators()) : opts.where;
    // Related rows without an explicit order come in primary-key order (= creation order for time-ordered ids).
    const pk = Object.values(all).find((c) => c.primary);
    const order = orderList(opts.orderBy, all).concat(restrict && !opts.orderBy && pk ? [pk] : []);
    const run = async (extra?: SQL) => {
      let q = ex.select(selection).from(table).where(and(extra, own));
      if (order.length) q = q.orderBy(...order);
      if (!restrict && opts.limit !== undefined) q = q.limit(opts.limit);
      if (!restrict && opts.offset) q = q.offset(opts.offset);
      return (await q) as Record<string, unknown>[];
    };
    let rows: Record<string, unknown>[];
    if (restrict) {
      rows = [];
      for (let i = 0; i < restrict.values.length; i += CHUNK) rows.push(...(await run(inArray(restrict.col, restrict.values.slice(i, i + CHUNK) as never[]))));
    } else rows = await run();

    for (const r of rels) {
      const tgt = Object.keys(tables).find((k) => tableObj(k) === r.rel.referencedTable)!;
      if (r.fields.length !== 1) throw new Error(`Composite relation keys are not supported (${tsName}.${r.name})`);
      const fKey = keyOf(tsName, r.fields[0]);
      const refCol = r.references[0];
      const refKey = keyOf(tgt, refCol);
      const values = [...new Set(rows.map((x) => x[fKey]).filter((v) => v !== null && v !== undefined))];
      const children = values.length ? await load(ex, tgt, r.o, { col: refCol, values }) : [];
      const by = new Map<unknown, Record<string, unknown>[]>();
      for (const c of children) { const k = c[refKey]; (by.get(k) ?? by.set(k, []).get(k)!).push(c); }
      const strip = (c: Record<string, unknown>) => ({ ...c }); // drops the hidden join key
      for (const row of rows) {
        const list = (by.get(row[fKey]) ?? []).map(strip);
        if (is(r.rel, One)) row[r.name] = list[0] ?? null;
        else if (is(r.rel, Many)) row[r.name] = r.o.limit !== undefined || r.o.offset ? list.slice(r.o.offset ?? 0, (r.o.offset ?? 0) + (r.o.limit ?? list.length)) : list;
      }
    }
    // Drop helper columns that weren't asked for.
    const relNames = new Set(rels.map((r) => r.name));
    const hiddenForParent = restrict ? keyOf(tsName, restrict.col) : null;
    return rows.map((row) => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row)) if (keep.has(k) || relNames.has(k)) out[k] = v;
      // The parent's join key stays available to the parent (removed by strip there if not asked for).
      if (hiddenForParent && !keep.has(hiddenForParent)) Object.defineProperty(out, hiddenForParent, { value: row[hiddenForParent], enumerable: false });
      return out;
    });
  }

  return function queryFor(ex: Executor) {
    const api: Record<string, { findMany: (o?: Opts) => Promise<unknown[]>; findFirst: (o?: Opts) => Promise<unknown> }> = {};
    for (const tsName of Object.keys(tables)) {
      api[tsName] = {
        findMany: (o = {}) => load(ex, tsName, o),
        findFirst: async (o = {}) => (await load(ex, tsName, { ...o, limit: 1 }))[0],
      };
    }
    return api;
  };
}

/** Replaces db.query (and tx.query inside transactions) with the MariaDB-compatible version; types are unchanged. */
export function withRelationalQueries<T extends object>(db: T, schema: Record<string, unknown>): T {
  const queryFor = makeRelational(schema);
  const patch = (x: object) => {
    Object.defineProperty(x, "query", { value: queryFor(x as unknown as Executor), configurable: true, writable: true });
    const tx = (x as { transaction?: (...a: unknown[]) => unknown }).transaction;
    if (typeof tx === "function") {
      Object.defineProperty(x, "transaction", {
        configurable: true, writable: true,
        value: (fn: (t: object) => unknown, ...rest: unknown[]) => tx.call(x, (t: object) => fn(patch(t)), ...rest),
      });
    }
    return x;
  };
  return patch(db) as T;
}
