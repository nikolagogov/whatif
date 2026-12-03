export interface NormalizedTimelineTime {
  label?: string;
  year?: number;
  startYear?: number;
  endYear?: number;
  precision?: string;
  [key: string]: unknown;
}
export function normalizeTime(value: unknown): NormalizedTimelineTime | null;
export function timeLabel(value: unknown): string;
export function timelineSortValue(value: unknown): number;
export function timelineEraFor(value: unknown): { key: string; label: string; order: number } | null;

export function compareTimelineSortValues(
  aValue: number,
  bValue: number,
  direction?: 1 | -1,
  aOrder?: number,
  bOrder?: number
): number;
