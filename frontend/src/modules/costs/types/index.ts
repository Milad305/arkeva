import type { EntityId, RialAmount } from '@/shared/types/api';
import type { CostType } from '@/shared/types/tone';

export type CostSource = 'manual' | 'excel' | 'subcontractor_statement' | 'integration';
export type CostEntryStatus = 'draft' | 'posted';

export interface CostEntryDto {
  id: EntityId;
  costDate: string;
  cbsItemId: EntityId;
  cbsCode: string;
  cbsTitle: string;
  costType: CostType | null;
  wbsItemId: EntityId | null;
  description: string | null;
  counterparty: string | null;
  documentNo: string | null;
  quantity: number | null;
  unit: string | null;
  amount: RialAmount;
  source: CostSource;
  status: CostEntryStatus;
  reversed: boolean;
  reversesEntryId: EntityId | null;
  periodShifted: boolean;
  importBatchId: EntityId | null;
  postedAt: string | null;
}

export interface CostEntriesTotalsDto {
  postedAc: RialAmount;
  draftCount: number;
  draftAmount: RialAmount;
}

export interface CostEntriesListDto {
  entries: CostEntryDto[];
  totals: CostEntriesTotalsDto;
  costsCompleteThrough: string | null;
}

export interface CostEntriesFilter {
  from?: string;
  to?: string;
  cbsItemId?: EntityId;
  costType?: CostType;
  source?: CostSource;
  status?: CostEntryStatus;
  counterparty?: string;
}

export interface CostEntryInput {
  cbsItemId: EntityId;
  wbsItemId?: EntityId | null;
  costDate: string;
  amount: string;
  quantity?: string | null;
  source?: CostSource;
  externalRef?: string | null;
  documentNo?: string | null;
  description?: string | null;
  counterparty?: string | null;
}

export interface CreateCostEntryPayload extends CostEntryInput {
  projectId: EntityId;
  post?: boolean;
}

export interface CorrectCostEntryPayload {
  projectId: EntityId;
  entryId: EntityId;
  reason: string;
  replacement?: CostEntryInput | null;
}

export interface CostImportRowDto {
  row: number;
  cbsCode: string;
  cbsItemId: EntityId | null;
  costDate: string | null;
  amount: RialAmount | null;
  quantity: string | null;
  documentNo: string | null;
  counterparty: string | null;
  description: string | null;
  externalRef: string;
  source: CostSource;
  status: 'ok' | 'error' | 'duplicate';
  errors: string[];
}

export interface CostImportBatchDto {
  batchId: EntityId;
  fileName: string;
  status: 'previewed' | 'imported' | 'posted' | 'cancelled';
  rowCount: number;
  errorCount: number;
  skippedDuplicateCount: number;
  totalAmount: RialAmount;
  totalsByItem: Array<{ cbsCode: string; amount: RialAmount }>;
  rows: CostImportRowDto[];
  imported?: number;
}
