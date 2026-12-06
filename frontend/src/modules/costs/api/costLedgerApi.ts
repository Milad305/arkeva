import { baseApi } from '@/app/api/baseApi';
import { registerApiBehavior } from '@/app/api/behavior';
import { serverQuery } from '@/app/api/serverQuery';
import { ENDPOINTS } from '@/config/endpoints';
import type { EntityId } from '@/shared/types/api';
import type {
  CorrectCostEntryPayload,
  CostEntriesFilter,
  CostEntriesListDto,
  CostEntryDto,
  CostImportBatchDto,
  CreateCostEntryPayload,
} from '../types';

const costTag = (projectId: EntityId) => ({ type: 'CostEntry' as const, id: projectId });

const invalidateCostImpact = (projectId: EntityId) => [
  costTag(projectId),
  'CbsItem' as const,
  { type: 'Project' as const, id: projectId },
  { type: 'Chart' as const, id: projectId },
];

export const costLedgerApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getCostEntries: build.query<
      CostEntriesListDto,
      { projectId: EntityId; filter?: CostEntriesFilter }
    >({
      queryFn: serverQuery(({ projectId, filter }) => ({
        url: ENDPOINTS.COST_ENTRIES(projectId),
        params: {
          ...(filter?.from ? { from: filter.from } : {}),
          ...(filter?.to ? { to: filter.to } : {}),
          ...(filter?.cbsItemId ? { cbsItemId: filter.cbsItemId } : {}),
          ...(filter?.costType ? { costType: filter.costType } : {}),
          ...(filter?.source ? { source: filter.source } : {}),
          ...(filter?.status ? { status: filter.status } : {}),
          ...(filter?.counterparty?.trim() ? { counterparty: filter.counterparty.trim() } : {}),
        },
      })),
      providesTags: (_result, _error, { projectId }) => [costTag(projectId)],
    }),

    createCostEntry: build.mutation<
      { entry: CostEntryDto; duplicate: boolean },
      CreateCostEntryPayload
    >({
      queryFn: serverQuery(({ projectId, ...body }) => ({
        url: ENDPOINTS.COST_ENTRIES(projectId),
        method: 'POST',
        body,
      })),
      invalidatesTags: (_result, error, { projectId }) =>
        error ? [] : invalidateCostImpact(projectId),
    }),

    postCostEntries: build.mutation<
      { posted: number },
      { projectId: EntityId; ids?: EntityId[]; batchId?: EntityId }
    >({
      queryFn: serverQuery(({ projectId, ids, batchId }) => ({
        url: ENDPOINTS.COST_ENTRIES_POST(projectId),
        method: 'POST',
        body: { ...(ids ? { ids } : {}), ...(batchId ? { batchId } : {}) },
      })),
      invalidatesTags: (_result, error, { projectId }) =>
        error ? [] : invalidateCostImpact(projectId),
    }),

    correctCostEntry: build.mutation<
      { reversal: CostEntryDto; replacement: CostEntryDto | null },
      CorrectCostEntryPayload
    >({
      queryFn: serverQuery(({ projectId, entryId, reason, replacement }) => ({
        url: ENDPOINTS.COST_ENTRY_CORRECT(projectId, entryId),
        method: 'POST',
        body: { reason, replacement: replacement ?? null },
      })),
      invalidatesTags: (_result, error, { projectId }) =>
        error ? [] : invalidateCostImpact(projectId),
    }),

    deleteCostDraft: build.mutation<{ removed: true }, { projectId: EntityId; entryId: EntityId }>({
      queryFn: serverQuery(({ projectId, entryId }) => ({
        url: ENDPOINTS.COST_ENTRY_DELETE(projectId, entryId),
        method: 'DELETE',
      })),
      invalidatesTags: (_result, error, { projectId }) => (error ? [] : [costTag(projectId)]),
    }),

    previewCostImport: build.mutation<CostImportBatchDto, { projectId: EntityId; file: File }>({
      queryFn: serverQuery(({ projectId, file }) => {
        const body = new FormData();
        body.append('file', file);
        return {
          url: ENDPOINTS.COST_IMPORTS(projectId),
          method: 'POST',
          body,
        };
      }),
    }),

    importCostBatch: build.mutation<CostImportBatchDto, { projectId: EntityId; batchId: EntityId }>({
      queryFn: serverQuery(({ projectId, batchId }) => ({
        url: ENDPOINTS.COST_IMPORT_IMPORT(projectId, batchId),
        method: 'POST',
      })),
      invalidatesTags: (_result, error, { projectId }) => (error ? [] : [costTag(projectId)]),
    }),

    postCostBatch: build.mutation<
      { posted: number; batchId: EntityId },
      { projectId: EntityId; batchId: EntityId }
    >({
      queryFn: serverQuery(({ projectId, batchId }) => ({
        url: ENDPOINTS.COST_IMPORT_POST(projectId, batchId),
        method: 'POST',
      })),
      invalidatesTags: (_result, error, { projectId }) =>
        error ? [] : invalidateCostImpact(projectId),
    }),
  }),
});

export const {
  useGetCostEntriesQuery,
  useCreateCostEntryMutation,
  usePostCostEntriesMutation,
  useCorrectCostEntryMutation,
  useDeleteCostDraftMutation,
  usePreviewCostImportMutation,
  useImportCostBatchMutation,
  usePostCostBatchMutation,
} = costLedgerApi;

registerApiBehavior({
  getCostEntries: { showErrorToast: false },
  createCostEntry: { showErrorToast: false },
  correctCostEntry: { showErrorToast: false },
  previewCostImport: { showErrorToast: false },
});
