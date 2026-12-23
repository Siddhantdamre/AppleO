// Shared by eval.mjs and export.mjs.
export const CL = ["scab", "rust", "healthy"];

export function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
export const shuffle = (a, r) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function stats(rows) {
  const d = rows[0].x.length, mu = new Float64Array(d), sd = new Float64Array(d);
  for (const r of rows) for (let j = 0; j < d; j++) mu[j] += r.x[j] / rows.length;
  for (const r of rows) for (let j = 0; j < d; j++) sd[j] += (r.x[j] - mu[j]) ** 2 / rows.length;
  for (let j = 0; j < d; j++) sd[j] = Math.sqrt(sd[j]) + 1e-6;
  return { mu, sd };
}
export const norm = (x, st) => x.map((v, j) => (v - st.mu[j]) / st.sd[j]);

// Multinomial logistic regression, full-batch gradient descent with L2. Class-balanced loss weights.
export function fit(rows, { l2 = 1e-3, epochs = 300, lr = 0.5, st } = {}) {
  st = st || stats(rows);
  const X = rows.map((r) => norm(r.x, st)), y = rows.map((r) => CL.indexOf(r.label));
  const d = X[0].length, K = CL.length, W = Array.from({ length: K }, () => new Float64Array(d + 1));
  const cnt = CL.map((_, k) => y.filter((v) => v === k).length), wt = cnt.map((c) => (c ? rows.length / (K * c) : 0));
  for (let e = 0; e < epochs; e++) {
    const G = Array.from({ length: K }, () => new Float64Array(d + 1));
    for (let i = 0; i < X.length; i++) {
      const p = probs(W, X[i]);
      for (let k = 0; k < K; k++) { const g = wt[y[i]] * (p[k] - (k === y[i] ? 1 : 0)); const Gk = G[k]; for (let j = 0; j < d; j++) Gk[j] += g * X[i][j]; Gk[d] += g; }
    }
    for (let k = 0; k < K; k++) for (let j = 0; j <= d; j++) W[k][j] -= lr * (G[k][j] / X.length + (j < d ? l2 * W[k][j] : 0));
  }
  return { W, st };
}
export function probs(W, x) {
  const z = W.map((w) => { let s = w[x.length]; for (let j = 0; j < x.length; j++) s += w[j] * x[j]; return s; });
  const m = Math.max(...z), e = z.map((v) => Math.exp(v - m)), t = e.reduce((a, b) => a + b);
  return e.map((v) => v / t);
}
export const predict = (m, x, st = m.st) => probs(m.W, norm(x, st));
export const argmax = (p) => p.indexOf(Math.max(...p));

