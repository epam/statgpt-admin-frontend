import { DiscoveryExportFormat } from '@/src/models/discovery-dataset';

export interface DiscoveryDatasetsRequestModel {
  limit: number;
  offset: number;
  agency?: string;
  validation_status?: string;
  indexing_status?: string;
}

export function mapDiscoveryDatasetsRequestToQueryString(
  params: DiscoveryDatasetsRequestModel,
): string {
  const searchParams = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      searchParams.set(key, String(value));
    }
  });

  return searchParams.toString();
}

export interface DiscoveryDatasetsExportOptions {
  format: DiscoveryExportFormat;
  includeValidation: boolean;
  ids: number[];
  filters: Pick<
    DiscoveryDatasetsRequestModel,
    'agency' | 'validation_status' | 'indexing_status'
  >;
}

/**
 * Builds the query string of the export prepare call. Selected ids replace the
 * grid filters because the backend answers 422 when both are sent.
 * @param options - export format, validation flag, selected ids and active grid filters
 */
export function buildDiscoveryDatasetsExportQuery({
  format,
  includeValidation,
  ids,
  filters,
}: DiscoveryDatasetsExportOptions): string {
  const searchParams = new URLSearchParams({
    format,
    include_validation: String(includeValidation),
  });

  if (ids.length > 0) {
    ids.forEach((id) => searchParams.append('id', String(id)));
  } else {
    Object.entries(filters).forEach(([key, value]) => {
      if (value) searchParams.set(key, value);
    });
  }

  return searchParams.toString();
}

/**
 * BFF URL of the export prepare call.
 * @param channelId - channel id
 */
export const discoveryDatasetsExportsUrl = (channelId: string): string =>
  `/api/v1/channels/${channelId}/discovery-datasets/exports`;

/**
 * BFF URL that downloads a prepared export snapshot.
 * @param channelId - channel id
 * @param downloadId - id returned by the prepare call
 */
export const discoveryDatasetsExportDownloadUrl = (
  channelId: string,
  downloadId: string,
): string => `${discoveryDatasetsExportsUrl(channelId)}/${downloadId}/download`;
