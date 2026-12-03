/**
 * @jest-environment node
 */
/* global describe, it, expect, jest, beforeEach */
import { channelsApi } from '@/src/app/api/api';
import { GET } from './route';

jest.mock('@/src/app/api/api', () => ({
  channelsApi: { downloadChannelDiscoveryDatasetsExport: jest.fn() },
}));
jest.mock('@/src/utils/auth/get-token', () => ({
  getRequestToken: jest.fn().mockResolvedValue(null),
}));
jest.mock('@/src/server/feature-flag-guard', () => ({
  guardDiscoveryDatasetsEnabled: () => undefined,
}));

const mockedDownload =
  channelsApi.downloadChannelDiscoveryDatasetsExport as jest.Mock;

describe('GET /api/v1/channels/[id]/discovery-datasets/exports/[downloadId]/download', () => {
  beforeEach(() => mockedDownload.mockReset());

  it('streams the upstream response for the requested download id', async () => {
    const upstream = new Response('file');
    mockedDownload.mockResolvedValue(upstream);

    const response = await GET({ url: 'http://localhost/x' } as Request, {
      params: Promise.resolve({ id: '7', downloadId: 'abc' }),
    });

    expect(mockedDownload).toHaveBeenCalledWith('7', 'abc', null);
    expect(response).toBe(upstream);
  });

  it('answers 500 when the proxy throws', async () => {
    mockedDownload.mockRejectedValue(new Error('boom'));

    const response = await GET({ url: 'http://localhost/x' } as Request, {
      params: Promise.resolve({ id: '7', downloadId: 'abc' }),
    });

    expect(response.status).toBe(500);
  });
});
