import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowDownUp,
  BarChart3,
  Clock3,
  Download,
  FileSpreadsheet,
  Hash,
  Moon,
  Search,
  Sigma,
  Sun,
  Table2,
  TrendingUp,
  Upload,
  AlertTriangle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ChartPoint, RecentUpload, UploadResponse, UploadSummary } from "./types";

const API_BASE = import.meta.env.VITE_API_BASE ?? "http://127.0.0.1:8000";
const COLORS = ["#2563eb", "#0f766e", "#e11d48", "#ca8a04", "#7c3aed", "#0891b2"];

function formatNumber(value: number | null | undefined) {
  if (value === null || value === undefined || Number.isNaN(value)) return "n/a";
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function csvCell(value: string | number | boolean | null | undefined) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function ChartShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
      <h2 className="mb-3 text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</h2>
      <div className="h-64">{children}</div>
    </section>
  );
}

function EmptyChart() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 rounded-md bg-slate-50 text-center text-sm text-slate-500 dark:bg-slate-950 dark:text-slate-400">
      <BarChart3 className="h-6 w-6 text-slate-400" />
      Upload a CSV with numeric columns to draw charts.
    </div>
  );
}

function hasChartData(data: ChartPoint[]) {
  return data.length > 0 && data.some((item) => typeof item.value === "number");
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asNumber(value: unknown, fallback = 0) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : fallback;
}

function normalizeChartPoints(value: unknown): ChartPoint[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!isObject(item)) return null;
      const numberValue = Number(item.value);
      return {
        name: String(item.name ?? ""),
        value: Number.isFinite(numberValue) ? numberValue : null,
      };
    })
    .filter((item): item is ChartPoint => item !== null);
}

function normalizeSummary(value: unknown): UploadSummary | null {
  let source = value;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      return null;
    }
  }

  if (!isObject(source)) return null;

  const columns = Array.isArray(source.columns) ? source.columns.map(String) : [];
  const preview = Array.isArray(source.preview)
    ? source.preview.filter(isObject).map((row) => ({ ...row } as UploadSummary["preview"][number]))
    : [];
  const missingValues = isObject(source.missing_values)
    ? Object.fromEntries(Object.entries(source.missing_values).map(([key, value]) => [key, asNumber(value)]))
    : {};
  const numericSummaries = isObject(source.numeric_summaries)
    ? Object.fromEntries(
        Object.entries(source.numeric_summaries).map(([key, value]) => {
          const stats = isObject(value) ? value : {};
          return [
            key,
            {
              count: asNumber(stats.count),
              mean: stats.mean === null || stats.mean === undefined ? null : asNumber(stats.mean),
              median: stats.median === null || stats.median === undefined ? null : asNumber(stats.median),
              min: stats.min === null || stats.min === undefined ? null : asNumber(stats.min),
              max: stats.max === null || stats.max === undefined ? null : asNumber(stats.max),
              std: stats.std === null || stats.std === undefined ? null : asNumber(stats.std),
            },
          ];
        })
      )
    : {};
  const chartData = isObject(source.chart_data) ? source.chart_data : {};

  return {
    filename: String(source.filename ?? "uploaded.csv"),
    generated_at: String(source.generated_at ?? new Date().toISOString()),
    row_count: asNumber(source.row_count, preview.length),
    column_count: asNumber(source.column_count, columns.length),
    columns,
    numeric_columns: Array.isArray(source.numeric_columns)
      ? source.numeric_columns.map(String)
      : Object.keys(numericSummaries),
    missing_values: missingValues,
    numeric_summaries: numericSummaries,
    preview,
    chart_data: {
      bar: normalizeChartPoints(chartData.bar),
      pie: normalizeChartPoints(chartData.pie),
      line: normalizeChartPoints(chartData.line),
      area: normalizeChartPoints(chartData.area),
    },
  };
}

function hasUsableSummary(summary: UploadSummary | null): summary is UploadSummary {
  return Boolean(
    summary &&
      (summary.row_count > 0 ||
        summary.column_count > 0 ||
        summary.columns.length > 0 ||
        summary.preview.length > 0)
  );
}

export default function App() {
  const [summary, setSummary] = useState<UploadSummary | null>(null);
  const [recentUploads, setRecentUploads] = useState<RecentUpload[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [message, setMessage] = useState("Upload a CSV file to begin.");
  const [query, setQuery] = useState("");
  const [filterColumn, setFilterColumn] = useState("");
  const [sortKey, setSortKey] = useState("");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  useEffect(() => {
    fetchRecentUploads();
  }, []);

  async function fetchRecentUploads() {
    try {
      const response = await fetch(`${API_BASE}/uploads`);
      const data = await response.json();
      setRecentUploads(data.uploads ?? []);
    } catch {
      setRecentUploads([]);
    }
  }

  async function handleUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append("file", file);
    setIsUploading(true);
    setMessage("Reading your CSV...");

    try {
      const response = await fetch(`${API_BASE}/upload`, {
        method: "POST",
        body: formData,
      });
      const data: UploadResponse | { detail: string } | Record<string, unknown> = await response.json();

      if (!response.ok) {
        throw new Error("detail" in data ? String(data.detail) : "Upload failed.");
      }

      let nextSummary = normalizeSummary("summary" in data ? data.summary : null);
      if (!hasUsableSummary(nextSummary) && "id" in data) {
        const summaryResponse = await fetch(`${API_BASE}/summary/${data.id}`);
        const summaryData = await summaryResponse.json();
        if (!summaryResponse.ok) {
          throw new Error("detail" in summaryData ? summaryData.detail : "Could not load upload summary.");
        }
        nextSummary = normalizeSummary(summaryData);
      }

      if (!hasUsableSummary(nextSummary)) {
        throw new Error("Upload finished, but the summary data was empty.");
      }

      setSummary(nextSummary);
      setFilterColumn("");
      setSortKey(nextSummary.columns[0] ?? "");
      setQuery("");
      setMessage(`Loaded ${nextSummary.filename}`);
      await fetchRecentUploads();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setIsUploading(false);
      event.target.value = "";
    }
  }

  const rows = summary?.preview ?? [];
  const columns = summary?.columns ?? [];
  const numericColumns = summary?.numeric_columns ?? Object.keys(summary?.numeric_summaries ?? {});

  const filteredRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    let nextRows = rows;

    if (normalizedQuery) {
      nextRows = nextRows.filter((row) => {
        const values = filterColumn ? [row[filterColumn]] : Object.values(row);
        return values.some((value) => String(value ?? "").toLowerCase().includes(normalizedQuery));
      });
    }

    if (sortKey) {
      nextRows = [...nextRows].sort((a, b) => {
        const first = a[sortKey];
        const second = b[sortKey];
        const firstNumber = Number(first);
        const secondNumber = Number(second);
        const bothNumbers =
          first !== null &&
          first !== undefined &&
          second !== null &&
          second !== undefined &&
          !Number.isNaN(firstNumber) &&
          !Number.isNaN(secondNumber);
        const result = bothNumbers
          ? firstNumber - secondNumber
          : String(first ?? "").localeCompare(String(second ?? ""));
        return sortDirection === "asc" ? result : -result;
      });
    }

    return nextRows;
  }, [filterColumn, query, rows, sortDirection, sortKey]);

  const missingTotal = useMemo(() => {
    if (!summary) return 0;
    return Object.values(summary.missing_values).reduce((total, value) => total + value, 0);
  }, [summary]);

  const kpis: {
    label: string;
    value: string;
    hint: string;
    trend: string;
    icon: LucideIcon;
  }[] = [
    {
      label: "Rows",
      value: summary ? formatNumber(summary.row_count) : "0",
      hint: "records loaded",
      trend: summary ? "Ready" : "Waiting",
      icon: Table2,
    },
    {
      label: "Columns",
      value: summary ? formatNumber(summary.column_count) : "0",
      hint: "fields detected",
      trend: summary ? "Mapped" : "Empty",
      icon: Hash,
    },
    {
      label: "Missing Values",
      value: formatNumber(missingTotal),
      hint: "blank cells",
      trend: missingTotal === 0 ? "Clean" : "Review",
      icon: AlertTriangle,
    },
    {
      label: "Numeric Fields",
      value: formatNumber(numericColumns.length),
      hint: "chart-ready",
      trend: numericColumns.length > 0 ? "Live" : "None",
      icon: Sigma,
    },
  ];

  function toggleSort(column: string) {
    if (sortKey === column) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(column);
      setSortDirection("asc");
    }
  }

  function exportSummary() {
    if (!summary) return;
    downloadFile(
      `${summary.filename.replace(/\.csv$/i, "")}-summary.json`,
      JSON.stringify(summary, null, 2),
      "application/json"
    );
  }

  function exportCsv() {
    if (!summary) return;
    const header = columns.map(csvCell).join(",");
    const body = filteredRows.map((row) => columns.map((column) => csvCell(row[column])).join(","));
    downloadFile(
      `${summary.filename.replace(/\.csv$/i, "")}-rows.csv`,
      [header, ...body].join("\n"),
      "text/csv"
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-950 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-5 sm:px-6 lg:px-8">
        <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-teal-700 dark:text-teal-300">
              <BarChart3 className="h-4 w-4" />
              DataCanvas
            </div>
            <h1 className="mt-1 text-3xl font-bold tracking-normal text-slate-950 dark:text-white">
              CSV analytics dashboard
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-300 px-3 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-900"
              onClick={() => setDarkMode((value) => !value)}
              type="button"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              {darkMode ? "Light" : "Dark"}
            </button>
            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700">
              <Upload className="h-4 w-4" />
              {isUploading ? "Uploading..." : "Upload CSV"}
              <input className="hidden" type="file" accept=".csv,text/csv" onChange={handleUpload} />
            </label>
          </div>
        </header>

        <section className="grid gap-4 md:grid-cols-4">
          {kpis.map(({ label, value, hint, trend, icon: Icon }) => (
            <div
              className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              key={label}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{label}</p>
                  <p className="mt-2 text-3xl font-bold tracking-normal">{value}</p>
                </div>
                <div className="rounded-md bg-blue-50 p-2 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                  <Icon className="h-5 w-5" />
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400">{hint}</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-1 font-medium text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                  <TrendingUp className="h-3 w-3" />
                  {trend}
                </span>
              </div>
            </div>
          ))}
        </section>

        <section className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <div className="flex flex-col gap-6">
            <div className="grid gap-4 xl:grid-cols-2">
              <ChartShell title="Bar chart">
                {summary && hasChartData(summary.chart_data.bar) ? (
                  <ResponsiveContainer>
                    <BarChart data={summary.chart_data.bar}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="name" />
                      <YAxis />
                      <Tooltip />
                      <Bar dataKey="value" fill="#2563eb" />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart />
                )}
              </ChartShell>

              <ChartShell title="Pie chart">
                {summary && hasChartData(summary.chart_data.pie) ? (
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie data={summary.chart_data.pie} dataKey="value" nameKey="name" outerRadius={90} label>
                        {summary.chart_data.pie.map((_, index) => (
                          <Cell key={index} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart />
                )}
              </ChartShell>

              <ChartShell title="Line chart">
                {summary && hasChartData(summary.chart_data.line) ? (
                  <ResponsiveContainer>
                    <LineChart data={summary.chart_data.line}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="name" />
                      <YAxis />
                      <Tooltip />
                      <Line type="monotone" dataKey="value" stroke="#0f766e" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart />
                )}
              </ChartShell>

              <ChartShell title="Area chart">
                {summary && hasChartData(summary.chart_data.area) ? (
                  <ResponsiveContainer>
                    <AreaChart data={summary.chart_data.area}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="name" />
                      <YAxis />
                      <Tooltip />
                      <Area type="monotone" dataKey="value" stroke="#e11d48" fill="#fecdd3" />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart />
                )}
              </ChartShell>
            </div>

            <section className="rounded-lg border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-slate-800 md:flex-row md:items-center md:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Data table</h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">{message}</p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      className="h-10 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950"
                      placeholder="Search rows"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </div>
                  <select
                    className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                    value={filterColumn}
                    onChange={(event) => setFilterColumn(event.target.value)}
                  >
                    <option value="">All columns</option>
                    {columns.map((column) => (
                      <option key={column} value={column}>
                        {column}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-2">
                    <button
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-slate-300 px-3 text-sm font-medium transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      disabled={!summary}
                      onClick={exportSummary}
                      type="button"
                    >
                      <Download className="h-4 w-4" />
                      JSON
                    </button>
                    <button
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-slate-300 px-3 text-sm font-medium transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      disabled={!summary}
                      onClick={exportCsv}
                      type="button"
                    >
                      <Download className="h-4 w-4" />
                      CSV
                    </button>
                  </div>
                </div>
              </div>

              <div className="max-h-[420px] overflow-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-800">
                  <thead className="sticky top-0 z-10 bg-slate-100 shadow-sm dark:bg-slate-950">
                    <tr>
                      {columns.map((column) => (
                        <th className="whitespace-nowrap px-4 py-3 text-left font-semibold" key={column}>
                          <button
                            className="inline-flex items-center gap-2 transition hover:text-blue-700 dark:hover:text-blue-300"
                            onClick={() => toggleSort(column)}
                            type="button"
                          >
                            {column}
                            <ArrowDownUp
                              className={`h-3.5 w-3.5 ${
                                sortKey === column ? "text-blue-600" : "text-slate-400"
                              }`}
                            />
                            {sortKey === column && (
                              <span className="text-xs text-slate-500">{sortDirection}</span>
                            )}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredRows.map((row, rowIndex) => (
                      <tr className="transition hover:bg-slate-50 dark:hover:bg-slate-800/60" key={rowIndex}>
                        {columns.map((column) => (
                          <td className="max-w-56 truncate px-4 py-3" key={column}>
                            {String(row[column] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {columns.length === 0 && (
                  <div className="flex h-48 flex-col items-center justify-center gap-2 text-sm text-slate-500">
                    <FileSpreadsheet className="h-8 w-8 text-slate-400" />
                    Choose a CSV file to preview rows.
                  </div>
                )}
                {columns.length > 0 && filteredRows.length === 0 && (
                  <div className="flex h-32 items-center justify-center text-sm text-slate-500">
                    No rows match the current search.
                  </div>
                )}
              </div>
            </section>
          </div>

          <aside className="flex flex-col gap-6">
            <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 text-sm font-semibold">Summary statistics</h2>
              <div className="space-y-3">
                {summary && Object.keys(summary.numeric_summaries).length > 0 ? (
                  Object.entries(summary.numeric_summaries).map(([column, stats]) => (
                    <div className="rounded-md bg-slate-50 p-3 dark:bg-slate-950" key={column}>
                      <p className="font-medium">{column}</p>
                      <dl className="mt-2 grid grid-cols-2 gap-2 text-sm text-slate-600 dark:text-slate-300">
                        <div>Average: {formatNumber(stats.mean)}</div>
                        <div>Median: {formatNumber(stats.median)}</div>
                        <div>Min: {formatNumber(stats.min)}</div>
                        <div>Max: {formatNumber(stats.max)}</div>
                        <div>Std dev: {formatNumber(stats.std)}</div>
                        <div>Count: {formatNumber(stats.count)}</div>
                      </dl>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-slate-500">Numeric summaries will appear after upload.</p>
                )}
              </div>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-blue-600" />
                <h2 className="text-sm font-semibold">Recent uploads</h2>
              </div>
              <div className="space-y-3">
                {recentUploads.length > 0 ? (
                  recentUploads.map((upload) => (
                    <div className="rounded-md border border-slate-200 p-3 text-sm dark:border-slate-800" key={upload.id}>
                      <p className="truncate font-medium">{upload.filename}</p>
                      <p className="mt-1 flex items-center gap-1 text-slate-500 dark:text-slate-400">
                        <Clock3 className="h-3.5 w-3.5" />
                        {formatDate(upload.uploaded_at)}
                      </p>
                      <p className="mt-1 text-slate-500 dark:text-slate-400">
                        {upload.row_count} rows, {upload.column_count} columns
                      </p>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-slate-500">No uploads yet.</p>
                )}
              </div>
            </section>
          </aside>
        </section>
      </div>
    </main>
  );
}
