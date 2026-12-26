import type { AssetUploadReport } from '../lingju/assets.ts';

/** Upload report plus the form inputs that produced it, so stale previews can be detected. */
export type AssetReportState = AssetUploadReport & { inputPath?: string; inputKind?: string };
