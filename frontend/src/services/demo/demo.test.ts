import fs from 'fs';
import path from 'path';
import { buildWorld, PLANTED_OUTBREAK } from './data';
import { anomalies, binomTail, blockMonthTests, naiveFlags, powerCurve, report, trends } from './analytics';
import { quality, vari, PixelImage } from './leaf';
import { answer, matchDisease } from './chat';

describe('seeded world', () => {
  it('is deterministic for a seed', () => {
    expect(JSON.stringify(buildWorld(7))).toEqual(JSON.stringify(buildWorld(7)));
    expect(JSON.stringify(buildWorld(7))).not.toEqual(JSON.stringify(buildWorld(8)));
  });
  it('has one inspection per tree per month for 12 months', () => {
    const w = buildWorld();
    expect(w.trees).toHaveLength(60);
    expect(w.health).toHaveLength(60 * 12);
  });
});

describe('binomial tail', () => {
  it('matches hand-computed values', () => {
    expect(binomTail(0, 10, 0.3)).toBe(1);
    expect(binomTail(10, 10, 0.5)).toBeCloseTo(1 / 1024, 12);
    // P(X >= 2 | n = 3, p = 0.5) = 4/8
    expect(binomTail(2, 3, 0.5)).toBeCloseTo(0.5, 12);
  });
});

describe('block-month outbreak detector', () => {
  it('finds the planted outbreak and nothing else (seed 7, the demo seed)', () => {
    const w = buildWorld(7);
    const { flagged } = blockMonthTests(w, w.health);
    expect(flagged.map((f) => `${f.orchard}${f.block}@${f.month}`)).toEqual([
      `${PLANTED_OUTBREAK.orchard}${PLANTED_OUTBREAK.block}@${PLANTED_OUTBREAK.month}`,
    ]);
  });

  it('power curve over 200 seeds matches the README table', () => {
    const rows = powerCurve((seed, rate) => buildWorld(seed, rate === null ? null : { ...PLANTED_OUTBREAK, rate }), [0.3, 0.5, 0.7, 0.8, 0.9], 200);
    expect(rows.map((r) => [r.rate, r.found, r.falseAlarms, r.naiveFound, r.naiveFalse])).toEqual([
      [0.3, 27, 3, 181, 531],
      [0.5, 104, 2, 198, 527],
      [0.7, 172, 4, 200, 510],
      [0.8, 189, 4, 200, 508],
      [0.9, 198, 4, 200, 522],
    ]);
  });

  it('on 200 seeds without an outbreak: 1 alarm in total, against 563 for a fixed 20% bar', () => {
    let ours = 0, naive = 0;
    for (let seed = 2000; seed < 2200; seed++) {
      const w = buildWorld(seed, null);
      const { tests, flagged } = blockMonthTests(w, w.health);
      ours += flagged.length;
      naive += naiveFlags(tests).length;
    }
    expect(ours).toBe(1);
    expect(naive).toBe(563);
  });

  it('is reported through the anomaly endpoint only when the window covers it', () => {
    const w = buildWorld();
    expect(anomalies(w, undefined, 365).anomaly_analysis.anomalies_detected).toBe(1);
    expect(anomalies(w, undefined, 90).anomaly_analysis.anomalies_detected).toBe(0);
    expect(anomalies(w, 2, 365).anomaly_analysis.anomalies_detected).toBe(0);
  });
});

describe('trends and report are computed from the records', () => {
  it('monthly counts add up', () => {
    const w = buildWorld();
    const t = trends(w, undefined, 12).trend_analysis;
    expect(t.monthly_trends).toHaveLength(12);
    expect(t.monthly_trends.reduce((a, m) => a + m.total_records, 0)).toBe(t.total_records);
  });
  it('report never invents a model confidence', () => {
    const r = report(buildWorld(), 1, 'comprehensive');
    Object.values(r.health_analysis.disease_analysis).forEach((d: any) => expect(d.avg_confidence).toBeNull());
    expect(r.summary.total_images_analyzed).toBe(0);
    expect(r.recommendations[0].category).toBe('Outbreak follow-up');
  });
});

function solid(w: number, h: number, f: (x: number, y: number) => [number, number, number]): PixelImage {
  const data: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.push(...f(x, y), 255);
  return { width: w, height: h, data };
}

describe('leaf image checks', () => {
  const textured = solid(64, 64, (x, y) => ((x * 7 + y * 13) % 5 < 2 ? [40, 150, 30] : [70, 190, 60]));
  it('accepts a textured green leaf', () => {
    const q = quality(textured);
    expect(q.greenCoverage).toBe(1);
    expect(q.accepted).toBe(true);
  });
  it('rejects a flat grey frame for coverage and blur', () => {
    const q = quality(solid(64, 64, () => [128, 128, 128]));
    expect(q.accepted).toBe(false);
    expect(q.problems).toHaveLength(2);
  });
  it('rejects a blown-out frame', () => {
    expect(quality(solid(64, 64, (x) => (x % 2 ? [255, 255, 255] : [0, 0, 0]))).problems.join()).toMatch(/blown out/);
  });
  it('VARI is positive for green and ignores non-green pixels', () => {
    const v = vari(textured);
    expect(v.mean).toBeGreaterThan(0.3);
    expect(vari(solid(8, 8, () => [128, 128, 128])).pixels).toBe(0);
  });
});

describe('demo assistant', () => {
  it('routes the most specific disease first', () => {
    expect(matchDisease('my cedar apple rust is spreading')).toBe('cedar_apple_rust');
    expect(matchDisease('How do I treat apple scab?')).toBe('apple_scab');
    expect(matchDisease('black rot on fruit')).toBe('black_rot');
  });
  it('refuses questions outside the treatment table', () => {
    expect(answer('what is the price of apples in Delhi?').answer).toMatch(/will not guess/);
  });
  it('cites sources from the table', () => {
    expect(answer('apple scab').answer).toMatch(/extension\.psu\.edu/);
  });
  it('uses the same treatment table as the ML code', () => {
    const here = fs.readFileSync(path.join(__dirname, 'treatments.json'), 'utf8');
    const ml = fs.readFileSync(path.join(__dirname, '../../../../ml/treatments.json'), 'utf8');
    expect(JSON.parse(here)).toEqual(JSON.parse(ml));
  });
});
