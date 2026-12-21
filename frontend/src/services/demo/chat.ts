// Demo-mode assistant: answers only from ml/treatments.json (copied here as treatments.json; a test
// keeps the two identical) and says so when a question is outside it. No language model is called.
import treatments from './treatments.json';

type Entry = {
  treatments: { name: string; description: string; long_term_effectiveness?: string; sources: string[] }[];
  general_advice: { advice: string; links: string[] }[];
};
const DB = treatments as unknown as Record<string, Entry>;

const ALIASES: Record<string, string[]> = {
  apple_scab: ['scab', 'venturia'],
  black_rot: ['black rot', 'frogeye', 'frog-eye', 'botryosphaeria'],
  cedar_apple_rust: ['rust', 'cedar', 'gymnosporangium'],
  healthy: ['healthy', 'prevent', 'prevention', 'general care'],
};

export function matchDisease(message: string): string | null {
  const m = message.toLowerCase();
  // Most specific first: "cedar apple rust" mentions "apple" but is not scab.
  for (const key of ['cedar_apple_rust', 'black_rot', 'apple_scab', 'healthy']) {
    if (m.includes(key.replace(/_/g, ' ')) || ALIASES[key].some((a) => m.includes(a))) return key;
  }
  return null;
}

export function answer(message: string): { answer: string; agentic_action?: string } {
  const key = matchDisease(message);
  if (!key || !DB[key]) {
    return {
      answer:
        'Demo mode answers only from the treatment table in ml/treatments.json, which covers apple scab, black rot, ' +
        'cedar apple rust and general care for healthy trees. I could not match your question to one of those, so I ' +
        'will not guess. Try "How do I treat apple scab?"',
    };
  }
  const e = DB[key];
  const title = key.replace(/_/g, ' ');
  const lines = [`From ml/treatments.json, ${title}:`];
  for (const t of e.treatments) {
    lines.push(`- ${t.name}: ${t.description}${t.long_term_effectiveness ? ` (long-term: ${t.long_term_effectiveness})` : ''} [${t.sources.join(', ')}]`);
  }
  for (const g of e.general_advice) lines.push(`- ${g.advice} [${g.links.join(', ')}]`);
  lines.push('Follow the product label and local extension advice; this is a lookup, not a diagnosis.');
  return { answer: lines.join('\n'), agentic_action: `lookup:treatments.json#${key}` };
}
