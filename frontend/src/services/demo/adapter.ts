// An axios adapter that answers the dashboard's API calls in the browser, so the UI can be shown
// without the backend (which is not in this repo). Enabled by building with REACT_APP_DEMO=true.
import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { buildWorld } from './data';
import { anomalies, dashboard, report, trends } from './analytics';
import { answer } from './chat';
import { decode, quality, vari } from './leaf';

const world = buildWorld();

const ok = (config: InternalAxiosRequestConfig, data: unknown, status = 200): AxiosResponse => ({
  data, status, statusText: 'OK', headers: {}, config,
});

function fail(config: InternalAxiosRequestConfig, status: number, data: unknown): never {
  const res = { data, status, statusText: 'Demo', headers: {}, config } as AxiosResponse;
  throw new AxiosError(`demo ${status}`, String(status), config, undefined, res);
}

const imageFrom = (data: unknown): Blob | null => (data instanceof FormData ? (data.get('image') as Blob | null) : null);

export async function demoAdapter(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  const method = (config.method ?? 'get').toLowerCase();
  const url = new URL(config.url ?? '/', 'http://demo.local');
  const p = url.pathname.replace(/\/+$/, '/');
  const q = url.searchParams;
  const orchardId = q.get('orchard_id') ? Number(q.get('orchard_id')) : undefined;
  await new Promise((r) => setTimeout(r, 150)); // let loading states render

  if (p === '/api/auth/login/' && method === 'post') {
    const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data ?? {};
    const username = String(body.username || 'demo');
    return ok(config, { token: 'demo-token', user: { username, demo: true } });
  }
  if (p === '/api/auth/logout/') return ok(config, {});
  if (p === '/api/health/') return ok(config, { status: 'ok', mode: 'demo' });
  if (p === '/api/dashboard/') return ok(config, dashboard());
  if (p === '/api/orchards/') return ok(config, world.orchards);
  if (p === '/api/trees/') return ok(config, world.trees);
  if (p === '/api/tree-health/') {
    // Newest first, as a dashboard would list them.
    return ok(config, [...world.health].sort((a, b) => b.last_checked.localeCompare(a.last_checked)));
  }
  if (p === '/api/anomaly-detection/') return ok(config, anomalies(world, orchardId, Number(q.get('days_back') ?? 30)));
  if (p === '/api/health-trends/') return ok(config, trends(world, orchardId, Number(q.get('months_back') ?? 6)));
  if (p === '/api/generate-report/') return ok(config, report(world, orchardId, q.get('type') ?? 'comprehensive'));
  if (p === '/api/chat/') {
    const msg = config.data instanceof FormData ? String(config.data.get('message') ?? '') : '';
    return ok(config, answer(msg));
  }
  if (p === '/api/predict/') {
    const file = imageFrom(config.data);
    if (!file) fail(config, 400, { message: 'No image received.' });
    const qr = quality(await decode(file!));
    const verdict = qr.accepted
      ? 'This photo passes the input checks, so a deployed model would be asked to classify it.'
      : `A deployed model should not be asked to classify this photo: ${qr.problems.join('; ')}.`;
    fail(config, 501, {
      demo: true,
      message:
        'Demo mode does not diagnose: the trained ResNet50 is not in this repository, and a made-up diagnosis would be worse than none. ' +
        `Input checks that did run: leaf-green ${(qr.greenCoverage * 100).toFixed(0)}% of frame, sharpness ${qr.sharpness.toFixed(0)}, ` +
        `clipped ${(qr.clipped * 100).toFixed(0)}%. ${verdict}`,
    });
  }
  if (p === '/api/ndvi-analysis/') {
    const file = imageFrom(config.data);
    if (!file) fail(config, 400, { error: 'No image received.' });
    const v = vari(await decode(file!));
    return ok(config, {
      index_name: 'VARI',
      ndvi_statistics: { mean: v.mean, std: v.std, min: v.min, max: v.max },
      health_assessment: v.pixels === 0 ? 'no leaf pixels found' : v.mean > 0.1 ? 'green canopy' : 'low greenness',
      message:
        'This is VARI, not NDVI. NDVI needs a near-infrared band and an RGB photo has none, so any "NDVI" computed from it would be mislabelled. ' +
        `VARI = (G - R) / (G + R - B), over ${v.pixels} leaf-green pixels. It tracks greenness, not plant health directly.`,
    });
  }
  fail(config, 404, { message: `Demo mode has no handler for ${method.toUpperCase()} ${p}`, error: `Not available in demo mode: ${p}` });
}
