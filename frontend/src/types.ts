export type ChartPoint = {
  name: string;
  value: number | null;
};

export type NumericSummary = {
  count: number;
  mean: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  std: number | null;
};

export type UploadSummary = {
  filename: string;
  generated_at: string;
  row_count: number;
  column_count: number;
  columns: string[];
  numeric_columns: string[];
  missing_values: Record<string, number>;
  numeric_summaries: Record<string, NumericSummary>;
  preview: Record<string, string | number | boolean | null>[];
  chart_data: {
    bar: ChartPoint[];
    pie: ChartPoint[];
    line: ChartPoint[];
    area: ChartPoint[];
  };
};

export type UploadResponse = {
  id: number;
  uploaded_at: string;
  summary: UploadSummary;
};

export type RecentUpload = {
  id: number;
  filename: string;
  uploaded_at: string;
  row_count: number;
  column_count: number;
};
