import { DiscoveryExportFormat } from '@/src/models/discovery-dataset';
import {
  buildDiscoveryDatasetsExportQuery,
  discoveryDatasetsExportDownloadUrl,
  discoveryDatasetsExportsUrl,
  mapDiscoveryDatasetsRequestToQueryString,
} from './discovery-datasets';

describe('mapDiscoveryDatasetsRequestToQueryString', () => {
  it('includes limit and offset', () => {
    const query = mapDiscoveryDatasetsRequestToQueryString({
      limit: 100,
      offset: 0,
    });

    expect(query).toBe('limit=100&offset=0');
  });

  it('includes agency, validation_status and indexing_status when set', () => {
    const query = mapDiscoveryDatasetsRequestToQueryString({
      limit: 100,
      offset: 200,
      agency: 'World Bank',
      validation_status: 'VALID',
      indexing_status: 'INDEXED',
    });

    expect(query).toBe(
      'limit=100&offset=200&agency=World+Bank&validation_status=VALID&indexing_status=INDEXED',
    );
  });

  it('omits undefined and empty filter values', () => {
    const query = mapDiscoveryDatasetsRequestToQueryString({
      limit: 100,
      offset: 0,
      agency: undefined,
      validation_status: '',
      indexing_status: undefined,
    });

    expect(query).toBe('limit=100&offset=0');
  });
});

describe('buildDiscoveryDatasetsExportQuery', () => {
  const base = {
    format: DiscoveryExportFormat.Excel,
    includeValidation: true,
    ids: [] as number[],
    filters: {},
  };

  it('always sends the format and the validation flag explicitly', () => {
    expect(buildDiscoveryDatasetsExportQuery(base)).toBe(
      `format=xlsx&include_validation=true`,
    );
    expect(
      buildDiscoveryDatasetsExportQuery({
        ...base,
        format: DiscoveryExportFormat.Csv,
        includeValidation: false,
      }),
    ).toBe(`format=csv&include_validation=false`);
  });

  it('sends the active filters when nothing is selected', () => {
    const url = buildDiscoveryDatasetsExportQuery({
      ...base,
      filters: {
        agency: 'World Bank',
        validation_status: 'INVALID',
        indexing_status: 'NEW',
      },
    });

    expect(url).toBe(
      `format=xlsx&include_validation=true&agency=World+Bank&validation_status=INVALID&indexing_status=NEW`,
    );
  });

  it('omits empty filter values', () => {
    const url = buildDiscoveryDatasetsExportQuery({
      ...base,
      filters: { agency: '', validation_status: undefined },
    });

    expect(url).toBe(`format=xlsx&include_validation=true`);
  });

  it('sends one id parameter per selected row', () => {
    const url = buildDiscoveryDatasetsExportQuery({ ...base, ids: [3, 5, 8] });

    expect(url).toBe(`format=xlsx&include_validation=true&id=3&id=5&id=8`);
  });

  it('drops the filters when rows are selected, since the backend rejects id with filters', () => {
    const url = buildDiscoveryDatasetsExportQuery({
      ...base,
      ids: [3],
      filters: {
        agency: 'World Bank',
        validation_status: 'INVALID',
        indexing_status: 'NEW',
      },
    });

    expect(url).toBe(`format=xlsx&include_validation=true&id=3`);
  });
});

describe('discovery datasets export URLs', () => {
  it('points the prepare call at the exports BFF route', () => {
    expect(discoveryDatasetsExportsUrl('42')).toBe(
      '/api/v1/channels/42/discovery-datasets/exports',
    );
  });

  it('points the download at the prepared snapshot', () => {
    expect(discoveryDatasetsExportDownloadUrl('42', 'abc')).toBe(
      '/api/v1/channels/42/discovery-datasets/exports/abc/download',
    );
  });
});
