import type { RefreshStatus } from '@/core/types';

export const dynamic = 'force-dynamic';

// TODO Track A (1A.6): real single-flight refresh. This stub keeps the UI from getting 404s.
const stub = (): RefreshStatus => ({
  state: 'done',
  step: 'stub',
  startedAt: null,
  finishedAt: null,
  error: null,
  dataAsOf: { US: null, MY: null },
});

export async function GET() {
  return Response.json(stub());
}

export async function POST() {
  return Response.json(stub(), { status: 202 });
}
