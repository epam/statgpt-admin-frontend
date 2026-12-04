/** @jest-environment jsdom */
/* global describe, it, expect, jest, beforeEach */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { NotificationType } from '@/src/models/notification';
import {
  sendDeleteRequest,
  sendGetRequest,
  sendPostRequest,
} from '@/src/server/api';
import { downloadBlob } from '@/src/utils/download-blob';
import { DiscoveryDatasetsView } from './DiscoveryDatasetsView';

const mockShowNotification = jest.fn();
const mockRemoveNotification = jest.fn();

jest.mock('@/src/context/NotificationContext', () => ({
  useNotification: () => ({
    showNotification: mockShowNotification,
    removeNotification: mockRemoveNotification,
  }),
}));

jest.mock('@/src/context/AccessControlContext', () => ({
  useAccessControl: () => ({ setForbidden: jest.fn() }),
}));

jest.mock('@/src/context/NavigationLoadingContext', () => ({
  usePageInitialLoadingSync: jest.fn(),
}));

jest.mock('@/src/server/api', () => ({
  sendGetRequest: jest.fn(),
  sendDeleteRequest: jest.fn(),
  sendPostRequest: jest.fn(),
}));

jest.mock('@/src/utils/download-blob', () => ({ downloadBlob: jest.fn() }));

jest.mock('./useDiscoveryIndexingJobPolling', () => ({
  useDiscoveryIndexingJobPolling: () => ({
    triggerReindex: jest.fn(),
    isReindexInProgress: false,
  }),
}));

jest.mock('./UploadModal/UploadModal', () => ({ UploadModal: () => null }));
jest.mock('./ExportModal/ExportModal', () => ({
  ExportModal: ({
    close,
    onExport,
  }: {
    close: () => void;
    onExport: (options: { format: string; includeValidation: boolean }) => void;
  }) => (
    <button
      onClick={() => {
        onExport({ format: 'csv', includeValidation: false });
        close();
      }}
    >
      confirm export
    </button>
  ),
}));
jest.mock('./ReindexConfirmDialog/ReindexConfirmDialog', () => ({
  ReindexConfirmDialog: () => null,
}));

jest.mock('@/src/constants/columns/discovery-datasets', () => ({
  getDiscoveryDatasetsFilterValues: () => ({}),
  getDiscoveryDatasetsColumns: (deleteRow: (id: number) => void) => ({
    deleteRow,
  }),
}));

jest.mock('@/src/components/GridView/GridView', () => ({
  GridView: ({
    colDefs,
    additionalOptions,
    fetchRows,
  }: {
    colDefs: { deleteRow: (id: number) => void };
    additionalOptions: {
      onRowSelected: (event: unknown) => void;
    };
    fetchRows: (args: {
      offset: number;
      limit: number;
      filterModel: unknown;
    }) => Promise<unknown>;
  }) => (
    <div>
      <button
        onClick={() =>
          fetchRows({
            offset: 0,
            limit: 100,
            filterModel: {
              agency: { value: 'WB' },
              validationStatus: { value: 'INVALID' },
              indexingStatus: { value: 'NEW' },
            },
          })
        }
      >
        apply filters
      </button>
      <button
        onClick={() =>
          additionalOptions.onRowSelected({
            api: {
              getSelectedNodes: () =>
                Array.from({ length: 501 }, (_, i) => ({
                  data: { id: i + 1 },
                })),
            },
          })
        }
      >
        select 501 rows
      </button>
      <button
        onClick={() =>
          additionalOptions.onRowSelected({
            api: {
              getSelectedNodes: () => [
                { data: { id: 1 } },
                { data: { id: 2 } },
              ],
            },
          })
        }
      >
        select rows
      </button>
      <button
        onClick={() =>
          additionalOptions.onRowSelected({
            api: { getSelectedNodes: () => [] },
          })
        }
      >
        clear selection
      </button>
      <button onClick={() => colDefs.deleteRow(7)}>delete row</button>
    </div>
  ),
}));

jest.mock(
  '@/src/components/BaseComponents/ConfirmDialog/ConfirmDialog',
  () => ({
    ConfirmDialog: ({
      modalState,
      confirmLabel,
      onClose,
    }: {
      modalState: string;
      confirmLabel: string;
      onClose: (confirmed: boolean) => void;
    }) =>
      modalState === 'Opened' ? (
        <button onClick={() => onClose(true)}>confirm {confirmLabel}</button>
      ) : null,
  }),
);

const mockedGet = sendGetRequest as jest.Mock;
const mockedDelete = sendDeleteRequest as jest.Mock;
const mockedPost = sendPostRequest as jest.Mock;
const mockedDownload = downloadBlob as jest.Mock;

const STATS = {
  total: 5,
  byValidationStatus: {},
  byIndexingStatus: {},
  byAgency: {},
};

const LOADING_ID = 'loading-toast-id';

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const clearAllButton = () => screen.getByRole('button', { name: 'Clear all' });

const renderView = async () => {
  render(<DiscoveryDatasetsView selectedChannelId="42" />);
  await waitFor(() =>
    expect((clearAllButton() as HTMLButtonElement).disabled).toBe(false),
  );
};

const loadingToastCalls = () =>
  mockShowNotification.mock.calls.filter(
    ([notification]) => notification.type === NotificationType.loading,
  );

describe('DiscoveryDatasetsView delete progress', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedGet.mockResolvedValue({ ok: true, data: STATS });
    mockShowNotification.mockImplementation(({ type }) =>
      type === NotificationType.loading ? LOADING_ID : 'other-toast-id',
    );
  });

  it('shows a persistent loading toast while all records are being cleared', async () => {
    const request = deferred<unknown>();
    mockedDelete.mockReturnValue(request.promise);
    await renderView();

    fireEvent.click(clearAllButton());
    fireEvent.click(screen.getByText('confirm Clear all'));

    expect(loadingToastCalls()).toEqual([
      [
        {
          type: NotificationType.loading,
          title: 'Clearing Grade C datasets',
          description:
            'Deleting all Grade C dataset records for this channel. This may take a few seconds.',
          duration: null,
        },
      ],
    ]);
    expect(mockRemoveNotification).not.toHaveBeenCalled();

    await act(async () => {
      request.resolve({ ok: true, data: '[{}, {}]' });
    });
  });

  it('replaces the loading toast with the success toast once clearing finishes', async () => {
    mockedDelete.mockResolvedValue({ ok: true, data: '[{}, {}]' });
    await renderView();

    fireEvent.click(clearAllButton());
    fireEvent.click(screen.getByText('confirm Clear all'));

    await waitFor(() =>
      expect(mockRemoveNotification).toHaveBeenCalledWith(LOADING_ID),
    );
    expect(mockShowNotification).toHaveBeenLastCalledWith({
      type: NotificationType.success,
      title: 'Grade C Dataset Records Deleted',
      description: 'Deleted 2 Grade C dataset records',
    });
  });

  it('removes the loading toast when clearing fails', async () => {
    mockedDelete.mockResolvedValue({
      ok: false,
      error: { status: 500, message: 'boom' },
    });
    await renderView();

    fireEvent.click(clearAllButton());
    fireEvent.click(screen.getByText('confirm Clear all'));

    await waitFor(() =>
      expect(mockRemoveNotification).toHaveBeenCalledWith(LOADING_ID),
    );
    expect(mockShowNotification).toHaveBeenLastCalledWith({
      type: NotificationType.error,
      title: 'Failed to Clear Grade C Datasets',
      description: 'boom',
    });
  });

  it('shows a loading toast while the selected records are being deleted', async () => {
    mockedDelete.mockResolvedValue({ ok: true, data: '[{}, {}]' });
    await renderView();

    fireEvent.click(screen.getByText('select rows'));
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete selected (2)' }),
    );
    fireEvent.click(screen.getByText('confirm Delete'));

    expect(loadingToastCalls()).toEqual([
      [
        {
          type: NotificationType.loading,
          title: 'Deleting selected Grade C datasets',
          description: 'Deleting 2 selected Grade C dataset records.',
          duration: null,
        },
      ],
    ]);
    await waitFor(() =>
      expect(mockRemoveNotification).toHaveBeenCalledWith(LOADING_ID),
    );
  });

  it('shows a loading toast while a single record is being deleted', async () => {
    mockedDelete.mockResolvedValue({ ok: true, data: '{}' });
    await renderView();

    fireEvent.click(screen.getByText('delete row'));

    expect(loadingToastCalls()).toEqual([
      [
        {
          type: NotificationType.loading,
          title: 'Deleting Grade C dataset',
          description: 'Deleting 1 Grade C dataset record.',
          duration: null,
        },
      ],
    ]);
    await waitFor(() =>
      expect(mockRemoveNotification).toHaveBeenCalledWith(LOADING_ID),
    );
  });

  it('disables Reindex while rows are selected and re-enables it when selection is cleared', async () => {
    await renderView();
    const reindexButton = () =>
      screen.getByRole('button', { name: 'Reindex' }) as HTMLButtonElement;

    expect(reindexButton().disabled).toBe(false);

    fireEvent.click(screen.getByText('select rows'));
    expect(reindexButton().disabled).toBe(true);

    fireEvent.click(screen.getByText('clear selection'));
    expect(reindexButton().disabled).toBe(false);
  });
});

describe('DiscoveryDatasetsView export', () => {
  const EXPORTS_PATH = '/api/v1/channels/42/discovery-datasets/exports';
  const EXPORT_LOADING_ID = 'export-loading-toast-id';

  const exportButton = (name: string | RegExp) =>
    screen.getByRole('button', { name }) as HTMLButtonElement;

  const confirmExport = (label = 'Export datasets') => {
    fireEvent.click(exportButton(label));
    fireEvent.click(screen.getByText('confirm export'));
  };

  const toastsOfType = (type: NotificationType) =>
    mockShowNotification.mock.calls
      .map(([notification]) => notification)
      .filter((notification) => notification.type === type);

  beforeEach(() => {
    jest.clearAllMocks();
    mockedGet.mockResolvedValue({ ok: true, data: STATS });
    mockedPost.mockResolvedValue({ ok: true, data: { id: 'abc' } });
    mockedDownload.mockResolvedValue({ ok: true, data: undefined });
    mockShowNotification.mockImplementation(({ type }) =>
      type === NotificationType.loading ? EXPORT_LOADING_ID : 'other-toast-id',
    );
  });

  it('is labelled "Export datasets" without a selection and counts the selected rows otherwise', async () => {
    await renderView();
    expect(exportButton('Export datasets')).toBeTruthy();

    fireEvent.click(screen.getByText('select rows'));
    expect(exportButton('Export selected (2)')).toBeTruthy();

    fireEvent.click(screen.getByText('clear selection'));
    expect(exportButton('Export datasets')).toBeTruthy();
  });

  it('opens the export modal instead of exporting right away', async () => {
    await renderView();

    fireEvent.click(exportButton('Export datasets'));

    expect(screen.getByText('confirm export')).toBeTruthy();
    expect(mockedPost).not.toHaveBeenCalled();
  });

  it('prepares the chosen format with the active grid filters when nothing is selected', async () => {
    await renderView();
    fireEvent.click(screen.getByText('apply filters'));

    confirmExport();

    await waitFor(() => expect(mockedPost).toHaveBeenCalledTimes(1));
    expect(mockedPost).toHaveBeenCalledWith(
      `${EXPORTS_PATH}?format=csv&include_validation=false&agency=WB&validation_status=INVALID&indexing_status=NEW`,
    );
    expect(screen.queryByText('confirm export')).toBeNull();
  });

  it('prepares exactly the selected rows by id and sends no filters', async () => {
    await renderView();
    fireEvent.click(screen.getByText('apply filters'));
    fireEvent.click(screen.getByText('select rows'));

    confirmExport('Export selected (2)');

    await waitFor(() => expect(mockedPost).toHaveBeenCalledTimes(1));
    expect(mockedPost).toHaveBeenCalledWith(
      `${EXPORTS_PATH}?format=csv&include_validation=false&id=1&id=2`,
    );
  });

  it('downloads the prepared snapshot, then replaces the loading toast with a success toast', async () => {
    await renderView();

    confirmExport();

    await waitFor(() =>
      expect(toastsOfType(NotificationType.success)).toHaveLength(1),
    );
    expect(mockedDownload).toHaveBeenCalledWith(
      `${EXPORTS_PATH}/abc/download`,
      'discovery_datasets.csv',
    );
    expect(toastsOfType(NotificationType.loading)).toHaveLength(1);
    expect(mockRemoveNotification).toHaveBeenCalledWith(EXPORT_LOADING_ID);
  });

  it('shows the backend error and does not download when the prepare call fails', async () => {
    mockedPost.mockResolvedValue({
      ok: false,
      error: { status: 400, message: 'Selected records cannot be exported' },
    });
    await renderView();

    confirmExport();

    await waitFor(() =>
      expect(toastsOfType(NotificationType.error)).toHaveLength(1),
    );
    expect(toastsOfType(NotificationType.error)[0].description).toBe(
      'Selected records cannot be exported',
    );
    expect(mockedDownload).not.toHaveBeenCalled();
    expect(toastsOfType(NotificationType.success)).toHaveLength(0);
    expect(mockRemoveNotification).toHaveBeenCalledWith(EXPORT_LOADING_ID);
  });

  it('shows the error and no success toast when the download fails', async () => {
    mockedDownload.mockResolvedValue({
      ok: false,
      error: { status: 410, message: 'Prepared download has expired.' },
    });
    await renderView();

    confirmExport();

    await waitFor(() =>
      expect(toastsOfType(NotificationType.error)).toHaveLength(1),
    );
    expect(toastsOfType(NotificationType.error)[0].description).toBe(
      'Prepared download has expired.',
    );
    expect(toastsOfType(NotificationType.success)).toHaveLength(0);
    expect(mockRemoveNotification).toHaveBeenCalledWith(EXPORT_LOADING_ID);
  });

  it('disables the export while another operation is running', async () => {
    const request = deferred<unknown>();
    mockedPost.mockReturnValue(request.promise);
    await renderView();

    confirmExport();

    await waitFor(() =>
      expect(exportButton('Export datasets').disabled).toBe(true),
    );
    fireEvent.mouseEnter(
      exportButton('Export datasets').parentElement as HTMLElement,
    );
    expect(screen.getByText('Another operation is in progress')).toBeTruthy();

    await act(async () => request.resolve({ ok: true, data: { id: 'abc' } }));
    await waitFor(() =>
      expect(exportButton('Export datasets').disabled).toBe(false),
    );
  });

  it('disables the export for more than 500 selected rows and explains the limit', async () => {
    await renderView();

    fireEvent.click(screen.getByText('select 501 rows'));

    const button = exportButton('Export selected (501)');
    expect(button.disabled).toBe(true);
    fireEvent.mouseEnter(button.parentElement as HTMLElement);
    expect(
      screen.getByText(
        'At most 500 selected datasets can be exported. Deselect some rows to export.',
      ),
    ).toBeTruthy();
  });
});
