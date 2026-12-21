// Aggregates for demo mode, computed from the seeded records in data.ts (nothing is hard-coded).
import { AnomalyDetection, DashboardStats, HealthReport, HealthTrends, TreeHealth } from '../../types';
import { DEMO_TODAY, DISEASES, DemoWorld } from './data';

const DAY = 86400000;
const monthKey = (s: string) => s.slice(0, 7);
const isDiseased = (h: TreeHealth) => h.health_status === 'disease_detected';

function lnChoose(n: number, k: number): number {
  let s = 0;
  for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
  return s;
}

/** P(X >= k) for X ~ Binomial(n, p). */
export function binomTail(k: number, n: number, p: number): number {
  if (k <= 0) return 1;
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  let s = 0;
  for (let i = k; i <= n; i++) s += Math.exp(lnChoose(n, i) + i * Math.log(p) + (n - i) * Math.log(1 - p));
  return Math.min(1, s);
}

export interface BlockMonthTest {
  orchard: number;
  block: string;
  month: string;
  diseased: number;
  inspected: number;
  baselineRate: number; // other blocks, same month
  p: number;
}

/**
 * Is any block's disease count in a month higher than its neighbours' in that same month?
 *
 * The baseline is cross-sectional (every other block in the same month), not the block's own past.
 * Disease is seasonal, so a block compared with its own yearly average would raise an alarm every
 * spring. Each (block, month) gets a one-sided exact binomial test; the threshold is Bonferroni-
 * corrected over all tests run, so the family-wise false-alarm rate stays at about `alpha`.
 */
export function blockMonthTests(world: DemoWorld, records: TreeHealth[], alpha = 0.01) {
  const treeOrchard = new Map(world.trees.map((t) => [t.id, t.orchard]));
  const cells = new Map<string, { orchard: number; block: string; month: string; d: number; n: number }>();
  const monthTotals = new Map<string, { d: number; n: number }>();
  for (const h of records) {
    const orchard = treeOrchard.get(h.tree)!;
    const block = world.blockOf.get(h.tree)!;
    const month = monthKey(h.last_checked);
    const key = `${orchard}|${block}|${month}`;
    const c = cells.get(key) ?? { orchard, block, month, d: 0, n: 0 };
    const mt = monthTotals.get(month) ?? { d: 0, n: 0 };
    c.n++; mt.n++;
    if (isDiseased(h)) { c.d++; mt.d++; }
    cells.set(key, c);
    monthTotals.set(month, mt);
  }
  const tests: BlockMonthTest[] = [];
  Array.from(cells.values()).forEach((c) => {
    const mt = monthTotals.get(c.month)!;
    const otherN = mt.n - c.n;
    if (otherN === 0) return;
    // Add-one smoothing so a month with zero cases elsewhere does not make a single case "impossible".
    const baselineRate = (mt.d - c.d + 1) / (otherN + 2);
    tests.push({ orchard: c.orchard, block: c.block, month: c.month, diseased: c.d, inspected: c.n, baselineRate, p: binomTail(c.d, c.n, baselineRate) });
  });
  const threshold = tests.length ? alpha / tests.length : alpha;
  return { tests, threshold, flagged: tests.filter((t) => t.p < threshold) };
}

/** The obvious alternative, for comparison: flag a block-month whose disease rate is above a fixed bar. */
export function naiveFlags(tests: BlockMonthTest[], bar = 0.2) {
  return tests.filter((t) => t.diseased / t.inspected > bar);
}

function filterRecords(world: DemoWorld, orchardId: number | undefined, sinceMs: number) {
  const inOrchard = orchardId ? new Set(world.trees.filter((t) => t.orchard === orchardId).map((t) => t.id)) : null;
  return world.health.filter((h) => (!inOrchard || inOrchard.has(h.tree)) && Date.parse(h.last_checked) >= sinceMs);
}

export function anomalies(world: DemoWorld, orchardId: number | undefined, daysBack: number): AnomalyDetection {
  const since = DEMO_TODAY.getTime() - daysBack * DAY;
  // Baselines always use every orchard; only the reported cells are filtered.
  const { tests, threshold, flagged } = blockMonthTests(world, filterRecords(world, undefined, since));
  const records = filterRecords(world, orchardId, since);
  const diseased = records.filter(isDiseased).length;
  const shown = flagged.filter((f) => !orchardId || f.orchard === orchardId);
  const orchardName = (id: number) => world.orchards.find((o) => o.id === id)!.name.split(' ')[0];
  return {
    anomaly_analysis: {
      total_records: records.length,
      healthy_count: records.filter((h) => h.health_status === 'healthy').length,
      diseased_count: diseased,
      disease_rate: records.length ? diseased / records.length : 0,
      anomalies_detected: shown.length,
      anomalies: shown.map((f) => ({
        type: 'block_disease_cluster',
        severity: f.p < threshold / 100 ? 'high' : 'medium',
        description:
          `${orchardName(f.orchard)} block ${f.block}, ${f.month}: ${f.diseased} of ${f.inspected} trees diseased, ` +
          `against ${(f.baselineRate * 100).toFixed(1)}% in the other blocks that month ` +
          `(exact binomial p = ${f.p.toExponential(1)}; alarm threshold ${threshold.toExponential(1)} after correcting for ${tests.length} block-months tested).`,
        value: f.diseased / f.inspected,
      })),
    },
    period: `${daysBack} days to ${DEMO_TODAY.toISOString().slice(0, 10)} (sample data)`,
    orchard_id: orchardId ? String(orchardId) : undefined,
  };
}

export function trends(world: DemoWorld, orchardId: number | undefined, monthsBack: number): HealthTrends {
  const since = Date.UTC(DEMO_TODAY.getUTCFullYear(), DEMO_TODAY.getUTCMonth() - monthsBack, 1);
  const records = filterRecords(world, orchardId, since);
  const byMonth = new Map<string, TreeHealth[]>();
  for (const h of records) {
    const k = monthKey(h.last_checked);
    byMonth.set(k, [...(byMonth.get(k) ?? []), h]);
  }
  const monthly_trends = Array.from(byMonth.keys()).sort().map((month) => {
    const rs = byMonth.get(month)!;
    const count = (d: string) => rs.filter((h) => h.disease_type === d).length;
    const diseased = rs.filter(isDiseased).length;
    return {
      month,
      total_records: rs.length,
      healthy: rs.filter((h) => h.health_status === 'healthy').length,
      apple_scab: count('apple_scab'),
      black_rot: count('black_rot'),
      cedar_apple_rust: count('cedar_apple_rust'),
      stressed: rs.filter((h) => h.health_status === 'needs_attention').length,
      disease_rate: rs.length ? +(diseased / rs.length).toFixed(3) : 0,
    };
  });
  // Direction from the least-squares slope of the monthly disease rate.
  const ys = monthly_trends.map((m) => m.disease_rate);
  const n = ys.length;
  const xm = (n - 1) / 2;
  const ym = ys.reduce((a, b) => a + b, 0) / (n || 1);
  let sxy = 0, sxx = 0;
  ys.forEach((y, i) => { sxy += (i - xm) * (y - ym); sxx += (i - xm) ** 2; });
  const slope = sxx ? sxy / sxx : 0;
  return {
    trend_analysis: {
      period: `${monthsBack} months (sample data)`,
      total_records: records.length,
      trend_direction: Math.abs(slope) < 0.002 ? 'flat' : slope > 0 ? 'worsening' : 'improving',
      trend_magnitude: +slope.toFixed(4),
      monthly_trends,
    },
    orchard_id: orchardId ? String(orchardId) : undefined,
  };
}

export function report(world: DemoWorld, orchardId: number | undefined, reportType: string): HealthReport {
  const orchard = orchardId ? world.orchards.find((o) => o.id === orchardId) : undefined;
  const trees = orchard ? orchard.trees : world.trees;
  const ids = new Set(trees.map((t) => t.id));
  const records = world.health.filter((h) => ids.has(h.tree));
  const last30 = records.filter((h) => Date.parse(h.last_checked) >= DEMO_TODAY.getTime() - 30 * DAY);
  const health_distribution: Record<string, number> = {};
  for (const h of records) health_distribution[h.health_status] = (health_distribution[h.health_status] ?? 0) + 1;
  const disease_analysis: Record<string, { count: number; trees_affected: number; avg_confidence: number | null }> = {};
  for (const d of DISEASES) {
    const rs = records.filter((h) => h.disease_type === d);
    disease_analysis[d] = { count: rs.length, trees_affected: new Set(rs.map((h) => h.tree)).size, avg_confidence: null };
  }
  const healthyShare = (health_distribution.healthy ?? 0) / (records.length || 1);
  const { flagged } = blockMonthTests(world, world.health);
  const recs: HealthReport['recommendations'] = flagged
    .filter((f) => !orchardId || f.orchard === orchardId)
    .map((f) => ({
      priority: 'high',
      category: 'Outbreak follow-up',
      recommendation: `Block ${f.block} (${f.month}) had a disease cluster well above the other blocks. Check drainage and canopy airflow there, and see the treatment sources in ml/treatments.json.`,
    }));
  const top = DISEASES.map((d) => [d, disease_analysis[d].count] as const).sort((a, b) => b[1] - a[1])[0];
  recs.push({ priority: 'medium', category: 'Seasonal plan', recommendation: `Most frequent finding: ${top[0].replace(/_/g, ' ')} (${top[1]} inspections). Time preventive sprays to its season.` });
  recs.push({ priority: 'low', category: 'Data', recommendation: 'These are synthetic scouting records. Connect the backend to see your own orchard.' });
  return {
    report_info: {
      generated_at: DEMO_TODAY.toISOString(),
      report_type: reportType,
      orchard: orchard ? { id: orchard.id, name: orchard.name, location: orchard.location } : { name: 'All orchards (sample data)', location: 'Himachal Pradesh' },
    },
    summary: {
      total_trees: trees.length,
      total_health_records: records.length,
      total_images_analyzed: 0,
      recent_activity: { health_records_last_30_days: last30.length, images_analyzed_last_30_days: 0 },
    },
    health_analysis: { health_distribution, disease_analysis, overall_health_score: Math.round(healthyShare * 100) },
    recommendations: recs,
  };
}

export function dashboard(): DashboardStats {
  // No model runs in demo mode, so there are no analyses and no accuracy to report.
  return { stats: { total_analyses: 0, active_alerts: 0, processing_time: 0 }, recent_analyses: [] };
}

/**
 * Detection power on the seeded world: for each planted outbreak rate, how many of `seeds` worlds
 * flag the planted block-month, and how many other block-months are flagged (false alarms), for
 * this detector and for the fixed-bar alternative. Deterministic; the README table comes from it.
 */
export function powerCurve(build: (seed: number, rate: number | null) => DemoWorld, rates: number[], seeds: number, firstSeed = 1000) {
  const P = { orchard: 1, block: 'B', month: '2026-05' };
  const isPlanted = (f: BlockMonthTest) => f.orchard === P.orchard && f.block === P.block && f.month === P.month;
  const rows = rates.map((rate) => {
    let found = 0, falseAlarms = 0, naiveFound = 0, naiveFalse = 0;
    for (let s = firstSeed; s < firstSeed + seeds; s++) {
      const w = build(s, rate);
      const { tests, flagged } = blockMonthTests(w, w.health);
      const nv = naiveFlags(tests);
      if (flagged.some(isPlanted)) found++;
      falseAlarms += flagged.filter((f) => !isPlanted(f)).length;
      if (nv.some(isPlanted)) naiveFound++;
      naiveFalse += nv.filter((f) => !isPlanted(f)).length;
    }
    return { rate, found, falseAlarms, naiveFound, naiveFalse };
  });
  return rows;
}
