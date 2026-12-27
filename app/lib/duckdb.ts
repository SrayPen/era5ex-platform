"use client";

import type { AsyncDuckDB, AsyncDuckDBConnection } from "@duckdb/duckdb-wasm";
import { withBasePath } from "./base-path";

export type DuckDBStatus =
  | "idle"
  | "loading-engine"
  | "loading-data"
  | "ready"
  | "error";

export type QueryColumn = {
  name: string;
  type: string;
  isNumeric: boolean;
};

export type QueryResult = {
  columns: QueryColumn[];
  rows: Record<string, string | number | boolean | null>[];
  rowCount: number;
  truncated: boolean;
  elapsedMs: number;
};

export type TableManifestInfo = {
  file: string;
  rows: number;
  bytes: number;
  land_tiles?: number;
};

export type DuckDBManifest = {
  schema_version: number;
  generated_at: string;
  tables: {
    indices: TableManifestInfo;
    tiles: TableManifestInfo;
    annual: TableManifestInfo;
    monthly: TableManifestInfo;
  };
};

export type WorkspaceAggregatePoint = {
  time: string;
  mean: number | null;
  min: number | null;
  max: number | null;
  tileCount: number;
};

export type WorkspaceAggregateStats = {
  tileCount: number;
  stepCount: number;
  mean: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  firstDecadeMean: number | null;
  lastDecadeMean: number | null;
  elapsedMs: number;
  series: WorkspaceAggregatePoint[];
};

const CORE_PARQUET_TABLES = [
  { name: "indices", url: withBasePath("/duckdb/data/indices.parquet") },
  { name: "tiles", url: withBasePath("/duckdb/data/tiles.parquet") },
  { name: "annual", url: withBasePath("/duckdb/data/annual.parquet") },
] as const;

const MONTHLY_PARQUET_TABLE = {
  name: "monthly",
  url: withBasePath("/duckdb/data/monthly.parquet"),
} as const;

const FORBIDDEN_KEYWORDS =
  /\b(COPY|EXPORT|ATTACH|DETACH|INSTALL|LOAD|CREATE|DROP|ALTER|INSERT|UPDATE|DELETE|MERGE|TRUNCATE|PRAGMA|SET|RESET|CALL|EXECUTE|PREPARE|VACUUM|CHECKPOINT|IMPORT|FORCE)\b/i;

const FORBIDDEN_FUNCTIONS =
  /\b(read_parquet|parquet_scan|read_csv|read_csv_auto|read_json|read_json_auto|read_text|read_blob|glob|iceberg_scan|delta_scan|sqlite_scan|postgres_scan|http_get)\s*\(/i;

const ALLOWED_LEADING = /^\s*(SELECT|WITH|DESCRIBE|DESC|SHOW|EXPLAIN|SUMMARIZE)\b/i;

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .trim();
}

export function validateReadOnlySql(rawSql: string): string {
  const cleaned = stripSqlComments(rawSql).replace(/;+\s*$/, "").trim();
  if (!cleaned) {
    throw new Error("Enter a read-only SQL query (SELECT / WITH / DESCRIBE / SUMMARIZE).");
  }
  // Reject multiple statements (ignore semicolons inside single-quoted literals)
  const withoutStrings = cleaned.replace(/'(?:''|[^'])*'/g, "''");
  if (withoutStrings.includes(";")) {
    throw new Error("Only a single read-only SQL statement is allowed at a time.");
  }
  if (!ALLOWED_LEADING.test(withoutStrings)) {
    throw new Error("Read-only mode: queries must start with SELECT, WITH, DESCRIBE, SHOW, EXPLAIN, or SUMMARIZE.");
  }
  if (FORBIDDEN_KEYWORDS.test(withoutStrings)) {
    throw new Error("Read-only mode: write, DDL, pragma, and export statements are disabled.");
  }
  if (FORBIDDEN_FUNCTIONS.test(withoutStrings)) {
    throw new Error("Direct file/URL reader functions are disabled; query the registered views (monthly, annual, indices, tiles).");
  }
  return cleaned;
}

function normalizeCellValue(val: unknown): string | number | boolean | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "bigint") {
    const asNumber = Number(val);
    return Number.isSafeInteger(asNumber) ? asNumber : val.toString();
  }
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === "boolean" || typeof val === "string") {
    return val;
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (ArrayBuffer.isView(val)) {
    return String(val);
  }
  return String(val);
}

function isNumericArrowType(typeStr: string): boolean {
  return /\b(int|uint|float|double|decimal|hugeint)\b/i.test(typeStr);
}

let dbInstance: AsyncDuckDB | null = null;
let connInstance: AsyncDuckDBConnection | null = null;
let initPromise: Promise<{ db: AsyncDuckDB; conn: AsyncDuckDBConnection }> | null = null;
let monthlyLoaded = false;
let monthlyPromise: Promise<void> | null = null;
let currentStatus: DuckDBStatus = "idle";
let currentError = "";
const listeners = new Set<(status: DuckDBStatus, error: string) => void>();

function setStatus(status: DuckDBStatus, error = "") {
  currentStatus = status;
  currentError = error;
  for (const listener of listeners) {
    listener(status, error);
  }
}

export function subscribeDuckDBStatus(
  listener: (status: DuckDBStatus, error: string) => void,
): () => void {
  listeners.add(listener);
  listener(currentStatus, currentError);
  return () => {
    listeners.delete(listener);
  };
}

export function getDuckDBStatus(): { status: DuckDBStatus; error: string } {
  return { status: currentStatus, error: currentError };
}

export async function initDuckDB(): Promise<{
  db: AsyncDuckDB;
  conn: AsyncDuckDBConnection;
}> {
  if (dbInstance && connInstance) {
    return { db: dbInstance, conn: connInstance };
  }
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (typeof window === "undefined") {
      throw new Error("DuckDB-Wasm can only run in the browser.");
    }
    try {
      setStatus("loading-engine");
      const duckdb = await import("@duckdb/duckdb-wasm");

      const manualBundles = {
        mvp: {
          mainModule: `${window.location.origin}${withBasePath("/duckdb/duckdb-mvp.wasm")}`,
          mainWorker: `${window.location.origin}${withBasePath("/duckdb/duckdb-browser-mvp.worker.js")}`,
        },
        eh: {
          mainModule: `${window.location.origin}${withBasePath("/duckdb/duckdb-eh.wasm")}`,
          mainWorker: `${window.location.origin}${withBasePath("/duckdb/duckdb-browser-eh.worker.js")}`,
        },
      };

      const bundle = await duckdb.selectBundle(manualBundles);
      if (!bundle.mainWorker) {
        throw new Error("Unable to resolve DuckDB-Wasm worker bundle.");
      }

      const worker = new Worker(bundle.mainWorker);
      const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
      const db = new duckdb.AsyncDuckDB(logger, worker);
      await db.instantiate(bundle.mainModule, bundle.pthreadWorker);

      setStatus("loading-data");
      const conn = await db.connect();

      const buffers = await Promise.all(
        CORE_PARQUET_TABLES.map(async (table) => {
          const response = await fetch(table.url, { cache: "force-cache" });
          if (!response.ok) {
            throw new Error(`Failed to load ${table.name}.parquet (HTTP ${response.status})`);
          }
          const bytes = new Uint8Array(await response.arrayBuffer());
          return { name: table.name, bytes };
        }),
      );

      for (const { name, bytes } of buffers) {
        const filename = `${name}.parquet`;
        await db.registerFileBuffer(filename, bytes);
        await conn.query(
          `CREATE OR REPLACE VIEW ${name} AS SELECT * FROM read_parquet('${filename}')`,
        );
      }

      dbInstance = db;
      connInstance = conn;
      setStatus("ready");
      return { db, conn };
    } catch (err) {
      const message = err instanceof Error ? err.message : "DuckDB-Wasm initialization failed.";
      setStatus("error", message);
      initPromise = null;
      throw err;
    }
  })();

  return initPromise;
}

async function ensureMonthlyLoaded(
  db: AsyncDuckDB,
  conn: AsyncDuckDBConnection,
): Promise<void> {
  if (monthlyLoaded) return;
  if (monthlyPromise) return monthlyPromise;
  monthlyPromise = (async () => {
    const response = await fetch(MONTHLY_PARQUET_TABLE.url, { cache: "force-cache" });
    if (!response.ok) {
      throw new Error(`Failed to load monthly.parquet (HTTP ${response.status})`);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    await db.registerFileBuffer("monthly.parquet", bytes);
    await conn.query(
      "CREATE OR REPLACE VIEW monthly AS SELECT * FROM read_parquet('monthly.parquet')",
    );
    monthlyLoaded = true;
  })().catch((err) => {
    monthlyPromise = null;
    throw err;
  });
  return monthlyPromise;
}

let queryChain: Promise<unknown> = Promise.resolve();

function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const next = queryChain.then(fn, fn);
  queryChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function runReadOnlyQuery(
  rawSql: string,
  options?: { maxRows?: number },
): Promise<QueryResult> {
  const maxRows = options?.maxRows ?? 2000;
  const sql = validateReadOnlySql(rawSql);
  const { db, conn } = await initDuckDB();
  if (/\bmonthly\b/i.test(sql) && !monthlyLoaded) {
    await ensureMonthlyLoaded(db, conn);
  }

  return enqueue(async () => {
    const started = performance.now();
    const table = await conn.query(sql);
    const elapsedMs = performance.now() - started;

    const fields = table.schema.fields;
    const columns: QueryColumn[] = fields.map((field) => {
      const typeStr = String(field.type);
      return {
        name: field.name,
        type: typeStr,
        isNumeric: isNumericArrowType(typeStr),
      };
    });

    const totalRows = table.numRows;
    const limit = Math.min(totalRows, maxRows);
    const rows: Record<string, string | number | boolean | null>[] = [];
    const columnVectors = columns.map((col) => table.getChild(col.name));

    for (let r = 0; r < limit; r += 1) {
      const row: Record<string, string | number | boolean | null> = {};
      for (let c = 0; c < columns.length; c += 1) {
        row[columns[c].name] = normalizeCellValue(columnVectors[c]?.get(r));
      }
      rows.push(row);
    }

    return {
      columns,
      rows,
      rowCount: totalRows,
      truncated: totalRows > maxRows,
      elapsedMs,
    };
  });
}

function escapeLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export async function queryWorkspaceAggregate(params: {
  indexId: string;
  frequency: "monthly" | "annual";
  tiles: string[];
  start: string;
  end: string;
}): Promise<WorkspaceAggregateStats> {
  const { indexId, frequency, tiles, start, end } = params;
  if (!indexId || !tiles.length) {
    return {
      tileCount: 0,
      stepCount: 0,
      mean: null,
      median: null,
      min: null,
      max: null,
      firstDecadeMean: null,
      lastDecadeMean: null,
      elapsedMs: 0,
      series: [],
    };
  }

  const tileList = tiles.map(escapeLiteral).join(", ");
  const idx = escapeLiteral(indexId);

  const timeCol = frequency === "monthly" ? "time" : "CAST(year AS VARCHAR)";
  const timeFilter =
    frequency === "monthly"
      ? `time >= ${escapeLiteral(start)} AND time <= ${escapeLiteral(end)}`
      : `year >= ${Number.parseInt(start, 10) || 1950} AND year <= ${Number.parseInt(end, 10) || 2025}`;

  const [seriesRes, summaryRes] = await Promise.all([
    runReadOnlyQuery(
      `SELECT ${timeCol} AS time,
              ROUND(AVG(value), 4) AS mean_val,
              ROUND(MIN(value), 4) AS min_val,
              ROUND(MAX(value), 4) AS max_val,
              COUNT(DISTINCT tile_id) AS tile_count
       FROM ${frequency}
       WHERE index_id = ${idx}
         AND tile_id IN (${tileList})
         AND ${timeFilter}
       GROUP BY 1
       ORDER BY 1`,
      { maxRows: 1200 },
    ),
    runReadOnlyQuery(
      `SELECT COUNT(DISTINCT tile_id) AS tile_count,
              COUNT(*) AS obs_count,
              ROUND(AVG(value), 4) AS mean_val,
              ROUND(MEDIAN(value), 4) AS median_val,
              ROUND(MIN(value), 4) AS min_val,
              ROUND(MAX(value), 4) AS max_val,
              ROUND(AVG(value) FILTER (WHERE year BETWEEN 1950 AND 1959), 4) AS d1950s,
              ROUND(AVG(value) FILTER (WHERE year BETWEEN 2016 AND 2025), 4) AS d2016_2025
       FROM ${frequency}
       WHERE index_id = ${idx}
         AND tile_id IN (${tileList})
         AND ${timeFilter}`,
      { maxRows: 1 },
    ),
  ]);

  const elapsedMs = seriesRes.elapsedMs + summaryRes.elapsedMs;
  const summary = summaryRes.rows[0] ?? {};

  const series: WorkspaceAggregatePoint[] = seriesRes.rows.map((row) => ({
    time: String(row.time ?? ""),
    mean: typeof row.mean_val === "number" ? row.mean_val : null,
    min: typeof row.min_val === "number" ? row.min_val : null,
    max: typeof row.max_val === "number" ? row.max_val : null,
    tileCount: typeof row.tile_count === "number" ? row.tile_count : 0,
  }));

  return {
    tileCount: typeof summary.tile_count === "number" ? summary.tile_count : 0,
    stepCount: series.length,
    mean: typeof summary.mean_val === "number" ? summary.mean_val : null,
    median: typeof summary.median_val === "number" ? summary.median_val : null,
    min: typeof summary.min_val === "number" ? summary.min_val : null,
    max: typeof summary.max_val === "number" ? summary.max_val : null,
    firstDecadeMean: typeof summary.d1950s === "number" ? summary.d1950s : null,
    lastDecadeMean: typeof summary.d2016_2025 === "number" ? summary.d2016_2025 : null,
    elapsedMs,
    series,
  };
}

export async function queryPointSeries(params: {
  indexId: string;
  frequency: "monthly" | "annual";
  tileId: string;
  start: string;
  end: string;
}): Promise<{
  index: string;
  frequency: string;
  tile: string;
  longitude: number;
  latitude: number;
  units: string;
  samples: { time: string; value: number | null }[];
}> {
  const { indexId, frequency, tileId, start, end } = params;
  const idx = escapeLiteral(indexId);
  const tid = escapeLiteral(tileId);
  const timeCol = frequency === "monthly" ? "time" : "CAST(year AS VARCHAR)";
  const timeFilter =
    frequency === "monthly"
      ? `time >= ${escapeLiteral(start)} AND time <= ${escapeLiteral(end)}`
      : `year >= ${Number.parseInt(start, 10) || 1950} AND year <= ${Number.parseInt(end, 10) || 2025}`;

  const [metaRes, tileRes, seriesRes] = await Promise.all([
    runReadOnlyQuery(
      `SELECT units FROM indices WHERE index_id = ${idx} LIMIT 1`,
      { maxRows: 1 },
    ),
    runReadOnlyQuery(
      `SELECT lon_center, lat_center FROM tiles WHERE tile_id = ${tid} LIMIT 1`,
      { maxRows: 1 },
    ),
    runReadOnlyQuery(
      `SELECT ${timeCol} AS time, value
       FROM ${frequency}
       WHERE index_id = ${idx} AND tile_id = ${tid} AND ${timeFilter}
       ORDER BY 1`,
      { maxRows: 1200 },
    ),
  ]);

  const units = String(metaRes.rows[0]?.units ?? "");
  const lon = Number(tileRes.rows[0]?.lon_center ?? 0);
  const lat = Number(tileRes.rows[0]?.lat_center ?? 0);
  const samples = seriesRes.rows.map((row) => ({
    time: String(row.time ?? ""),
    value: typeof row.value === "number" ? row.value : null,
  }));

  return {
    index: indexId,
    frequency,
    tile: tileId,
    longitude: lon,
    latitude: lat,
    units,
    samples,
  };
}
