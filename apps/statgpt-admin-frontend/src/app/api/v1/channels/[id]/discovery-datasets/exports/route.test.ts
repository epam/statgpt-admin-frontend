/**
 * @jest-environment node
 */
/* global describe, it, expect, jest, beforeEach */
import { channelsApi } from '@/src/app/api/api';
import { POST } from './route';

jest.mock('@/src/app/api/api', () => ({
  channelsApi: { prepareChannelDiscoveryDatasetsExport: jest.fn() },
}));
jest.mock('@/src/utils/auth/get-token', () => ({
  getRequestToken: jest.fn().mockResolvedValue(null),
}));
jest.mock('@/src/server/feature-flag-guard', () => ({
  guardDiscoveryDatasetsEnabled: () => undefined,
}));

const mockedPrepare =
  channelsApi.prepareChannelDiscoveryDatasetsExport as jest.Mock;

const callPrepare = (query: string) =>
  POST({ url: `http://localhost/exports?${query}` } as Request, {
    params: Promise.resolve({ id: '7' }),
  });

describe('POST /api/v1/channels/[id]/discovery-datasets/exports', () => {
  beforeEach(() => {
    mockedPrepare.mockReset();
    mockedPrepare.mockResolvedValue({ ok: true, data: { id: 'abc' } });
  });

  it('forwards the filters, the format, the validation flag and every id', async () => {
    await callPrepare(
      'agency=WB&validation_status=INVALID&indexing_status=NEW&format=xlsx&include_validation=true&id=3&id=5',
    );

    expect(mockedPrepare).toHaveBeenCalledWith('7', null, {
      agency: 'WB',
      validation_status: 'INVALID',
      indexing_status: 'NEW',
      format: 'xlsx',
      include_validation: 'true',
      ids: ['3', '5'],
    });
  });

  it('forwards nothing for absent parameters', async () => {
    await callPrepare('');

    expect(mockedPrepare).toHaveBeenCalledWith('7', null, {
      agency: undefined,
      validation_status: undefined,
      indexing_status: undefined,
      format: undefined,
      include_validation: undefined,
      ids: [],
    });
  });

  it('returns the prepared export as JSON', async () => {
    const response = await callPrepare('');

    expect(await response.json()).toEqual({ id: 'abc' });
  });

  it('relays a backend error status and message', async () => {
    mockedPrepare.mockResolvedValue({
      ok: false,
      error: { status: 400, message: 'Cannot export as xlsx' },
    });

    const response = await callPrepare('');

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Cannot export as xlsx' });
  });
});
