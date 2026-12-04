'use client';

import { FC, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GridApi, GridOptions } from 'ag-grid-community';
import {
  IconFileArrowLeft,
  IconFileArrowRight,
  IconRefreshDot,
  IconTrash,
} from '@tabler/icons-react';
import { createPortal } from 'react-dom';
import memoize from 'lodash/memoize';

import { useAccessControl } from '@/src/context/AccessControlContext';
import { usePageInitialLoadingSync } from '@/src/context/NavigationLoadingContext';
import { Button } from '@/src/components/BaseComponents/Button/Button';
import { ConfirmDialog } from '@/src/components/BaseComponents/ConfirmDialog/ConfirmDialog';
import { Tooltip } from '@/src/components/BaseComponents/Tooltip/Tooltip';
import {
  FetchRowsArgs,
  FetchRowsResult,
  GridView,
} from '@/src/components/GridView/GridView';
import { BASE_ICON_PROPS } from '@/src/constants/layout';
import { DEFAULT_GRID_PAGE_SIZE } from '@/src/constants/columns/grid';
import { useApiNotification } from '@/src/hooks/use-api-notification';
import { useNotification } from '@/src/context/NotificationContext';
import { NotificationType } from '@/src/models/notification';
import {
  DiscoveryDataset,
  DiscoveryDatasetStats,
} from '@/src/models/discovery-dataset';
import { RequestData } from '@/src/models/request-data';
import {
  sendDeleteRequest,
  sendGetRequest,
  sendPostRequest,
} from '@/src/server/api';
import {
  CHANNEL_DISCOVERY_DATASETS_BULK_URL,
  DISCOVERY_DATASET_ID_URL,
  DISCOVERY_DATASETS_BULK_URL,
} from '@/src/server/channels-api';
import { PopUpState } from '@/src/types/modal';
import {
  getDiscoveryDatasetsColumns,
  getDiscoveryDatasetsFilterValues,
} from '@/src/constants/columns/discovery-datasets';
import {
  getEnumFilterValue,
  pruneStaleEnumFilters,
} from '@/src/utils/client/grid';
import {
  buildDiscoveryDatasetsExportQuery,
  discoveryDatasetsExportDownloadUrl,
  discoveryDatasetsExportsUrl,
  DiscoveryDatasetsRequestModel,
  mapDiscoveryDatasetsRequestToQueryString,
} from '@/src/utils/discovery-datasets';
import { downloadBlob } from '@/src/utils/download-blob';
import { ExportModal, ExportOptions } from './ExportModal/ExportModal';
import { UploadModal } from './UploadModal/UploadModal';
import { ReindexConfirmDialog } from './ReindexConfirmDialog/ReindexConfirmDialog';
import { useDiscoveryIndexingJobPolling } from './useDiscoveryIndexingJobPolling';
import { DiscoveryDatasetsStats } from './DiscoveryDatasetsStats/DiscoveryDatasetsStats';

const NO_SELECTION_REASON = 'Select rows to delete';
const REINDEX_SELECTION_REASON =
  'Reindex always applies to the whole channel. Clear the row selection to reindex.';

/** The backend rejects an export that selects more than this many ids. */
const MAX_EXPORT_SELECTION = 500;
const EXPORT_SELECTION_LIMIT_REASON = `At most ${MAX_EXPORT_SELECTION} selected datasets can be exported. Deselect some rows to export.`;

interface Props {
  selectedChannelId: string;
}

export const DiscoveryDatasetsView: FC<Props> = ({ selectedChannelId }) => {
  const { setForbidden } = useAccessControl();
  const withNotification = useApiNotification();
  const { showNotification, removeNotification } = useNotification();
  const [refreshToken, setRefreshToken] = useState(0);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showReindexConfirm, setShowReindexConfirm] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [showDeleteSelectedConfirm, setShowDeleteSelectedConfirm] =
    useState(false);
  const [showClearAllConfirm, setShowClearAllConfirm] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  usePageInitialLoadingSync(isInitialLoading);
  const [stats, setStats] = useState<DiscoveryDatasetStats | null>(null);
  const [isStatsLoading, setIsStatsLoading] = useState(true);

  useEffect(() => {
    setSelectedIds([]);
  }, [refreshToken]);

  useEffect(() => {
    let cancelled = false;
    setIsStatsLoading(true);

    withNotification(
      sendGetRequest<DiscoveryDatasetStats>(
        `/api/v1/channels/${selectedChannelId}/discovery-datasets/stats`,
      ),
      'Failed to Load Grade C Dataset Stats',
    ).then((result) => {
      if (cancelled) return;
      if (result.ok) setStats(result.data);
      setIsStatsLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [selectedChannelId, refreshToken, withNotification]);

  const gridApiRef = useRef<GridApi | null>(null);

  /**
   * Resets enum filters whose value vanished from the channel (e.g. its last
   * record was deleted), so the grid doesn't stay filtered on an option that
   * no longer exists.
   */
  useEffect(() => {
    const api = gridApiRef.current;
    if (!api || !stats) return;
    const pruned = pruneStaleEnumFilters(api.getFilterModel(), {
      ...getDiscoveryDatasetsFilterValues(stats),
    });
    if (pruned) api.setFilterModel(pruned);
  }, [stats]);

  const gridOptions: GridOptions = useMemo(
    () => ({
      rowSelection: 'multiple',
      suppressRowClickSelection: true,
      onRowSelected: (event) => {
        setSelectedIds(
          event.api.getSelectedNodes().map((n) => n.data.id as number),
        );
      },
    }),
    [],
  );

  /**
   * Shows a persistent loading toast until the request settles, so the user
   * sees that a delete or export is running.
   * @param title - loading toast title
   * @param description - loading toast description
   * @param request - pending request
   */
  const withProgress = useCallback(
    <R,>(title: string, description: string, request: Promise<R>) => {
      const toastId = showNotification({
        type: NotificationType.loading,
        title,
        description,
        duration: null,
      });
      return request.finally(() => removeNotification(toastId));
    },
    [showNotification, removeNotification],
  );

  const deleteSelected = useCallback(() => {
    setIsMutating(true);
    withProgress(
      'Deleting selected Grade C datasets',
      `Deleting ${selectedIds.length} selected Grade C dataset record${selectedIds.length === 1 ? '' : 's'}.`,
      withNotification(
        sendDeleteRequest<{ item_ids: number[] }, string>(
          DISCOVERY_DATASETS_BULK_URL,
          { item_ids: selectedIds },
        ),
        'Failed to Delete Selected Grade C Datasets',
      ),
    )
      .then((result) => {
        if (result.ok) {
          const deletedCount = (JSON.parse(result.data) as DiscoveryDataset[])
            .length;
          setSelectedIds([]);
          setRefreshToken((x) => x + 1);
          showNotification({
            type: NotificationType.success,
            title: 'Grade C Dataset Records Deleted',
            description: `Deleted ${deletedCount} Grade C dataset record${deletedCount === 1 ? '' : 's'}`,
          });
        }
      })
      .finally(() => setIsMutating(false));
  }, [withNotification, withProgress, selectedIds, showNotification]);

  const clearAllDatasets = useCallback(() => {
    setIsMutating(true);
    withProgress(
      'Clearing Grade C datasets',
      'Deleting all Grade C dataset records for this channel. This may take a few seconds.',
      withNotification(
        sendDeleteRequest<object, string>(
          CHANNEL_DISCOVERY_DATASETS_BULK_URL(selectedChannelId),
        ),
        'Failed to Clear Grade C Datasets',
      ),
    )
      .then((result) => {
        if (result.ok) {
          const deletedCount = (JSON.parse(result.data) as DiscoveryDataset[])
            .length;
          setRefreshToken((x) => x + 1);
          showNotification({
            type: NotificationType.success,
            title: 'Grade C Dataset Records Deleted',
            description: `Deleted ${deletedCount} Grade C dataset record${deletedCount === 1 ? '' : 's'}`,
          });
        }
      })
      .finally(() => setIsMutating(false));
  }, [withNotification, withProgress, selectedChannelId, showNotification]);

  const deleteRow = useCallback(
    (id: number) => {
      withProgress(
        'Deleting Grade C dataset',
        'Deleting 1 Grade C dataset record.',
        withNotification(
          sendDeleteRequest(DISCOVERY_DATASET_ID_URL(id)),
          'Failed to Delete Grade C Dataset',
        ),
      ).then((result) => {
        if (result.ok) {
          setRefreshToken((x) => x + 1);
          showNotification({
            type: NotificationType.success,
            title: 'Grade C Dataset Record Deleted',
            description: 'Deleted 1 Grade C dataset record',
          });
        }
      });
    },
    [withNotification, withProgress, showNotification],
  );

  const columns = useMemo(
    () =>
      getDiscoveryDatasetsColumns(
        deleteRow,
        getDiscoveryDatasetsFilterValues(stats),
      ),
    [deleteRow, stats],
  );

  const { triggerReindex, isReindexInProgress } =
    useDiscoveryIndexingJobPolling({
      channelId: selectedChannelId,
      onCompleted: () => setRefreshToken((x) => x + 1),
    });

  const fetchDiscoveryDatasetsPage = useCallback(
    async (
      params: DiscoveryDatasetsRequestModel,
    ): Promise<FetchRowsResult<DiscoveryDataset>> => {
      const query = mapDiscoveryDatasetsRequestToQueryString(params);

      const result = await withNotification(
        sendGetRequest<RequestData<DiscoveryDataset>>(
          `/api/v1/channels/${selectedChannelId}/discovery-datasets?${query}`,
        ),
        'Failed to Load Grade C Datasets',
        [403],
      );

      setIsInitialLoading(false);

      if (!result.ok) {
        if (result.error.status === 403) {
          setForbidden();
        }
        return { rows: [], total: 0 };
      }

      return { rows: result.data.data, total: result.data.total };
    },
    [selectedChannelId, withNotification, setForbidden],
  );

  // A floating text filter fires a fetch per debounced keystroke even when the trimmed
  // value hasn't actually changed (e.g. typing extra spaces) - memoizing by the resulting
  // query string skips the redundant request. Rebuilding the memoized function (a fresh
  // cache) on refreshToken means a manual refresh (delete/upload/reindex) still forces a
  // real refetch even with unchanged filters.
  const fetchDiscoveryDatasetsPageMemoized = useMemo(
    () =>
      memoize(
        fetchDiscoveryDatasetsPage,
        mapDiscoveryDatasetsRequestToQueryString,
      ),
    [fetchDiscoveryDatasetsPage, refreshToken],
  );

  const currentFiltersRef = useRef<{
    agency?: string;
    validation_status?: string;
    indexing_status?: string;
  }>({});

  const fetchRows = useCallback(
    (args: FetchRowsArgs): Promise<FetchRowsResult<DiscoveryDataset>> => {
      const agency = getEnumFilterValue(args.filterModel, 'agency');
      const validation_status = getEnumFilterValue(
        args.filterModel,
        'validationStatus',
      );
      const indexing_status = getEnumFilterValue(
        args.filterModel,
        'indexingStatus',
      );

      currentFiltersRef.current = {
        agency,
        validation_status,
        indexing_status,
      };

      return fetchDiscoveryDatasetsPageMemoized({
        limit: args.limit,
        offset: args.offset,
        agency,
        validation_status,
        indexing_status,
      });
    },
    [fetchDiscoveryDatasetsPageMemoized],
  );

  const exportDatasets = useCallback(
    ({ format, includeValidation }: ExportOptions) => {
      const errorTitle = 'Failed to Export Grade C Datasets';
      const query = buildDiscoveryDatasetsExportQuery({
        format,
        includeValidation,
        ids: selectedIds,
        filters: currentFiltersRef.current,
      });

      const run = async () => {
        const prepared = await withNotification(
          sendPostRequest<object, { id: string }>(
            `${discoveryDatasetsExportsUrl(selectedChannelId)}?${query}`,
          ),
          errorTitle,
        );
        if (!prepared.ok) return false;

        const downloaded = await withNotification(
          downloadBlob(
            discoveryDatasetsExportDownloadUrl(
              selectedChannelId,
              prepared.data.id,
            ),
            `discovery_datasets.${format}`,
          ),
          errorTitle,
        );
        return downloaded.ok;
      };

      setIsMutating(true);
      withProgress(
        'Exporting Grade C datasets',
        'Preparing the file. This may take a few seconds.',
        run(),
      )
        .then((succeeded) => {
          if (succeeded) {
            showNotification({
              type: NotificationType.success,
              title: 'Grade C Datasets Exported',
              description: 'The export file has been downloaded.',
            });
          }
        })
        .finally(() => setIsMutating(false));
    },
    [
      selectedChannelId,
      selectedIds,
      withNotification,
      withProgress,
      showNotification,
    ],
  );

  const busyReason =
    isReindexInProgress || isMutating
      ? 'Another operation is in progress'
      : undefined;
  const datasetActionDisabledReason =
    busyReason ?? (!stats?.total ? 'No Grade C datasets' : undefined);
  const reindexDisabledReason =
    datasetActionDisabledReason ??
    (selectedIds.length > 0 ? REINDEX_SELECTION_REASON : undefined);
  const exportDisabledReason =
    datasetActionDisabledReason ??
    (selectedIds.length > MAX_EXPORT_SELECTION
      ? EXPORT_SELECTION_LIMIT_REASON
      : undefined);
  const deleteSelectedDisabledReason =
    busyReason ?? (selectedIds.length === 0 ? NO_SELECTION_REASON : undefined);

  return (
    <div className="flex flex-col h-full">
      <div className="flex flex-row items-center justify-between mb-3">
        <h3>Accessible Datasets: {stats?.total ?? 0}</h3>
        <div className="flex flex-row items-center">
          <Tooltip content={reindexDisabledReason}>
            <Button
              cssClass="secondary"
              title="Reindex"
              icon={<IconRefreshDot {...BASE_ICON_PROPS} />}
              disable={!!reindexDisabledReason}
              onClick={() => setShowReindexConfirm(true)}
            />
          </Tooltip>
          <Tooltip content={busyReason} className="ml-3">
            <Button
              cssClass="primary"
              title="Upload"
              icon={<IconFileArrowLeft {...BASE_ICON_PROPS} />}
              disable={!!busyReason}
              onClick={() => setShowUploadModal(true)}
            />
          </Tooltip>
          <Tooltip content={exportDisabledReason} className="ml-3">
            <Button
              cssClass="secondary min-w-[185px] justify-center"
              title={
                selectedIds.length > 0
                  ? `Export selected (${selectedIds.length})`
                  : 'Export datasets'
              }
              icon={<IconFileArrowRight {...BASE_ICON_PROPS} />}
              disable={!!exportDisabledReason}
              onClick={() => setShowExportModal(true)}
            />
          </Tooltip>
          <Tooltip content={deleteSelectedDisabledReason} className="ml-3">
            <Button
              cssClass="secondary min-w-[185px] justify-center"
              title={`Delete selected (${selectedIds.length})`}
              icon={<IconTrash {...BASE_ICON_PROPS} />}
              disable={!!deleteSelectedDisabledReason}
              onClick={() => setShowDeleteSelectedConfirm(true)}
            />
          </Tooltip>
          <Tooltip content={datasetActionDisabledReason} className="ml-3">
            <Button
              cssClass="secondary"
              title="Clear all"
              icon={<IconTrash {...BASE_ICON_PROPS} />}
              disable={!!datasetActionDisabledReason}
              onClick={() => setShowClearAllConfirm(true)}
            />
          </Tooltip>
        </div>
      </div>
      <DiscoveryDatasetsStats stats={stats} isLoading={isStatsLoading} />
      <div className="flex-1 min-h-0">
        <GridView<DiscoveryDataset>
          colDefs={columns}
          emptyDataTitle="No Grade C datasets"
          fetchRows={fetchRows}
          pageSize={DEFAULT_GRID_PAGE_SIZE}
          refreshToken={refreshToken}
          additionalOptions={gridOptions}
          gridApiRef={gridApiRef}
          isLoading={isInitialLoading}
        />
      </div>
      {showUploadModal &&
        createPortal(
          <UploadModal
            channelId={selectedChannelId}
            close={() => setShowUploadModal(false)}
            onUploaded={() => setRefreshToken((x) => x + 1)}
          />,
          document.body,
        )}
      {showExportModal &&
        createPortal(
          <ExportModal
            close={() => setShowExportModal(false)}
            onExport={exportDatasets}
          />,
          document.body,
        )}
      <ReindexConfirmDialog
        modalState={showReindexConfirm ? PopUpState.Opened : PopUpState.Closed}
        onClose={({ confirmed, force }) => {
          setShowReindexConfirm(false);
          if (confirmed) triggerReindex(force);
        }}
      />
      <ConfirmDialog
        modalState={
          showDeleteSelectedConfirm ? PopUpState.Opened : PopUpState.Closed
        }
        header="Delete selected Grade C datasets"
        description={`This will permanently delete ${selectedIds.length} selected Grade C dataset record${selectedIds.length === 1 ? '' : 's'}.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        onClose={(confirmed) => {
          setShowDeleteSelectedConfirm(false);
          if (confirmed) deleteSelected();
        }}
      />
      <ConfirmDialog
        modalState={showClearAllConfirm ? PopUpState.Opened : PopUpState.Closed}
        header="Clear all Grade C datasets"
        description="This will permanently delete all Grade C dataset records for this channel. This action cannot be undone."
        confirmLabel="Clear all"
        cancelLabel="Cancel"
        onClose={(confirmed) => {
          setShowClearAllConfirm(false);
          if (confirmed) clearAllDatasets();
        }}
      />
    </div>
  );
};
