import type { ApiResult } from '@/src/server/api';
import { parseApiError } from '@/src/server/api-error-parser';
import { withAuthRetry } from '@/src/utils/client/auth-retry';

const FILENAME_PATTERN = /filename="?([^";]+)"?/i;

const fetchBlob = async (
  url: string,
): Promise<ApiResult<{ blob: Blob; filename: string | null }>> => {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) {
      return { ok: false, error: await parseApiError(response) };
    }
    const disposition = response.headers.get('content-disposition');
    return {
      ok: true,
      data: {
        blob: await response.blob(),
        filename: disposition?.match(FILENAME_PATTERN)?.[1] ?? null,
      },
    };
  } catch {
    return { ok: false, error: { status: 0, message: 'Network error' } };
  }
};

/**
 * Downloads a same-origin file into memory and saves it through a temporary
 * anchor, so a failure comes back as a result instead of replacing the page
 * with the error body.
 * @param url - same-origin URL of the file
 * @param fallbackFilename - name used when the response has no Content-Disposition filename
 */
export const downloadBlob = async (
  url: string,
  fallbackFilename: string,
): Promise<ApiResult<void>> => {
  const result = await withAuthRetry(() => fetchBlob(url));
  if (!result.ok) {
    return result;
  }

  try {
    const objectUrl = URL.createObjectURL(result.data.blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = result.data.filename ?? fallbackFilename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  } catch {
    return {
      ok: false,
      error: { status: 0, message: 'Failed to save the file' },
    };
  }

  return { ok: true, data: undefined };
};
