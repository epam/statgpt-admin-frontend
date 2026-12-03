import { channelsApi } from '@/src/app/api/api';
import { getRequestToken } from '@/src/utils/auth/get-token';
import { guardDiscoveryDatasetsEnabled } from '@/src/server/feature-flag-guard';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; downloadId: string }> },
) {
  const disabled = guardDiscoveryDatasetsEnabled();
  if (disabled) return disabled;

  try {
    const params = await context.params;
    const token = await getRequestToken(req);
    return await channelsApi.downloadChannelDiscoveryDatasetsExport(
      params.id,
      params.downloadId,
      token,
    );
  } catch {
    return Response.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
