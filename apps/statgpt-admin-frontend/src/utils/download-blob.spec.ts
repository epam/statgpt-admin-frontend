/* global describe, it, expect, jest, beforeEach, afterEach */
import { downloadBlob } from './download-blob';

const okResponse = (disposition?: string) => ({
  ok: true,
  status: 200,
  headers: {
    get: (name: string) =>
      name.toLowerCase() === 'content-disposition'
        ? (disposition ?? null)
        : null,
  },
  blob: () => Promise.resolve(new Blob(['data'])),
});

const jsonError = (status: number, detail: string) => ({
  ok: false,
  status,
  headers: {
    get: (name: string) =>
      name.toLowerCase() === 'content-type' ? 'application/json' : null,
  },
  json: () => Promise.resolve({ detail }),
});

describe('downloadBlob', () => {
  let clicked: HTMLAnchorElement[];
  let fetchMock: jest.Mock;

  beforeEach(() => {
    clicked = [];
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    URL.createObjectURL = jest.fn(() => 'blob:x');
    URL.revokeObjectURL = jest.fn();
    jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clicked.push(this);
      });
  });

  afterEach(() => jest.restoreAllMocks());

  it('saves the file under the name from Content-Disposition', async () => {
    fetchMock.mockResolvedValue(
      okResponse('attachment; filename="discovery_datasets.xlsx"'),
    );

    const result = await downloadBlob('/dl', 'fallback.csv');

    expect(result.ok).toBe(true);
    expect(clicked).toHaveLength(1);
    expect(clicked[0].download).toBe('discovery_datasets.xlsx');
  });

  it('revokes the object URL only after the click has been handled', async () => {
    jest.useFakeTimers();
    fetchMock.mockResolvedValue(okResponse());

    await downloadBlob('/dl', 'fallback.csv');
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    jest.runAllTimers();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
    jest.useRealTimers();
  });

  it('returns an error instead of throwing when saving the file fails', async () => {
    fetchMock.mockResolvedValue(okResponse());
    (URL.createObjectURL as jest.Mock).mockImplementation(() => {
      throw new Error('out of memory');
    });

    const result = await downloadBlob('/dl', 'fallback.csv');

    expect(result).toEqual({
      ok: false,
      error: { status: 0, message: 'Failed to save the file' },
    });
    expect(clicked).toHaveLength(0);
  });

  it('falls back to the given name when the header is missing', async () => {
    fetchMock.mockResolvedValue(okResponse());

    await downloadBlob('/dl', 'fallback.csv');

    expect(clicked[0].download).toBe('fallback.csv');
  });

  it('returns the backend message and saves nothing on an error status', async () => {
    fetchMock.mockResolvedValue(
      jsonError(410, 'Prepared download has expired. Prepare a new export.'),
    );

    const result = await downloadBlob('/dl', 'fallback.csv');

    expect(result).toEqual({
      ok: false,
      error: expect.objectContaining({
        status: 410,
        message: 'Prepared download has expired. Prepare a new export.',
      }),
    });
    expect(clicked).toHaveLength(0);
  });

  it('returns a network error and saves nothing when fetch rejects', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));

    const result = await downloadBlob('/dl', 'fallback.csv');

    expect(result).toEqual({
      ok: false,
      error: { status: 0, message: 'Network error' },
    });
    expect(clicked).toHaveLength(0);
  });
});
