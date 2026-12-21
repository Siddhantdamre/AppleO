// Seeded sample orchard for demo mode. Everything here is synthetic and labelled as such in the UI.
//
// The records are scouting inspections (a person looked at the tree), not model predictions, so
// they carry no model confidence. One outbreak is planted on purpose, so the anomaly detector in
// analytics.ts has something real to find: apple scab in the Riverside "B" block in May 2026,
// after a wet spring. Tests check that it is found and that nothing else is.
import { Orchard, Tree, TreeHealth } from '../../types';

export const DEMO_TODAY = new Date('2026-12-01T00:00:00Z');

export const DISEASES = ['apple_scab', 'black_rot', 'cedar_apple_rust'] as const;
export type Disease = (typeof DISEASES)[number];

// Mulberry32: small, fast, and identical in every JS engine.
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Monthly background chance that an inspection finds each disease (rough seasonality:
// scab in spring, rust in early summer, black rot in late summer). Index 0 = January.
const SEASON: Record<Disease, number[]> = {
  apple_scab: [0.01, 0.01, 0.02, 0.05, 0.06, 0.05, 0.03, 0.02, 0.02, 0.01, 0.01, 0.01],
  cedar_apple_rust: [0, 0, 0.01, 0.02, 0.04, 0.05, 0.03, 0.01, 0.01, 0, 0, 0],
  black_rot: [0, 0, 0, 0.01, 0.01, 0.02, 0.04, 0.05, 0.04, 0.02, 0.01, 0],
};

export interface Outbreak {
  orchard: number;
  block: string;
  month: string; // YYYY-MM
  disease: Disease;
  rate: number;
}

export const PLANTED_OUTBREAK: Outbreak = { orchard: 1, block: 'B', month: '2026-05', disease: 'apple_scab', rate: 0.55 };

export interface DemoWorld {
  orchards: Orchard[];
  trees: Tree[];
  health: TreeHealth[];
  blockOf: Map<number, string>;
}

const iso = (d: Date) => d.toISOString();
const monthKey = (d: Date) => d.toISOString().slice(0, 7);

export function buildWorld(seed = 7, outbreak: Outbreak | null = PLANTED_OUTBREAK): DemoWorld {
  const r = rng(seed);
  const created = '2024-03-01T00:00:00Z';
  const orchardDefs = [
    { id: 1, name: 'Riverside (sample data)', location: 'Shimla district, HP', size: 4.2, blocks: ['A', 'B', 'C'], varieties: ['Royal Delicious', 'Golden Delicious', 'Red Chief'] },
    { id: 2, name: 'Hillcrest (sample data)', location: 'Kullu district, HP', size: 2.8, blocks: ['A', 'B'], varieties: ['Gala', 'Granny Smith'] },
  ];
  const trees: Tree[] = [];
  const blockOf = new Map<number, string>();
  let tid = 1;
  for (const o of orchardDefs) {
    for (const block of o.blocks) {
      for (let i = 1; i <= 12; i++) {
        const age = 4 + Math.floor(r() * 12);
        const planted = new Date(Date.UTC(2026 - age, 2, 15));
        trees.push({
          id: tid,
          name: `${o.name.split(' ')[0]} ${block}-${String(i).padStart(2, '0')}`,
          species: o.varieties[Math.floor(r() * o.varieties.length)],
          age,
          location: `Block ${block}, row ${Math.ceil(i / 4)}`,
          planted_date: planted.toISOString().slice(0, 10),
          orchard: o.id,
          created_at: created,
          updated_at: created,
        });
        blockOf.set(tid, block);
        tid++;
      }
    }
  }

  // One inspection per tree per month for the 12 months before DEMO_TODAY.
  const health: TreeHealth[] = [];
  let hid = 1;
  for (let m = 12; m >= 1; m--) {
    const when = new Date(Date.UTC(DEMO_TODAY.getUTCFullYear(), DEMO_TODAY.getUTCMonth() - m, 10));
    const mk = monthKey(when);
    const mi = when.getUTCMonth();
    for (const t of trees) {
      const day = new Date(when.getTime() + Math.floor(r() * 15) * 86400000);
      let found: Disease | null = null;
      const inOutbreak = outbreak && outbreak.orchard === t.orchard && outbreak.block === blockOf.get(t.id) && outbreak.month === mk;
      if (inOutbreak && r() < outbreak!.rate) found = outbreak!.disease;
      for (const d of DISEASES) {
        if (!found && r() < SEASON[d][mi]) found = d;
      }
      const stressed = !found && r() < 0.03;
      const sev = r();
      health.push({
        id: hid++,
        tree: t.id,
        health_status: found ? 'disease_detected' : stressed ? 'needs_attention' : 'healthy',
        disease_type: found ?? undefined,
        severity_level: !found && !stressed ? 'low' : sev < 0.5 ? 'low' : sev < 0.85 ? 'medium' : 'high',
        notes: found ? `Scouted: ${found.replace(/_/g, ' ')} lesions on leaves` : stressed ? 'Leaf curl / water stress, no lesions' : undefined,
        last_checked: iso(day),
        created_at: iso(day),
        updated_at: iso(day),
      });
    }
  }

  const orchards: Orchard[] = orchardDefs.map((o) => ({
    id: o.id,
    name: o.name,
    location: o.location,
    size: o.size,
    owner: 'demo',
    created_at: created,
    updated_at: created,
    trees: trees.filter((t) => t.orchard === o.id),
  }));
  return { orchards, trees, health, blockOf };
}
