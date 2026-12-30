export type ShelfKind = 'current' | 'snapshot' | 'script';
export interface ShelfEntry {
  id: string;
  kind: ShelfKind;
  root: string;
  script: string;
  name: string;
  projectId?: number;
  revision?: string;
  digest: string;
  updatedAt: number;
  shots: number;
  episodes: number;
  edits: number;
  seconds: number;
  issues: number;
  receipts: number;
  successes: number;
  bytes?: number;
}
export interface ShelfQuery {
  action: 'list' | 'read' | 'save' | 'store' | 'delete';
  workspaceDir?: string;
  id?: string;
  script?: string;
  revision?: string;
  offset?: number;
  kind?: ShelfKind;
  query?: string;
}
export interface ShelfRow {
  id: string;
  source: string;
  direction?: string;
  heading?: string;
  duration?: number;
  assets?: string[];
  issues?: string[];
  receipts?: Array<{ taskId?: string; status: string; matching: boolean }>;
}
export interface ShelfPage {
  total: number;
  offset: number;
  entries: ShelfEntry[];
  rows?: ShelfRow[];
  more: boolean;
  unreadable: number;
  deleted?: { id: string; kind: ShelfKind };
}
