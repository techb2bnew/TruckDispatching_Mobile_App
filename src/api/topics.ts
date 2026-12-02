/**
 * Mandatory-information checklist (read from the server, the point count may change).
 * The server computes it with keyword matching; web and mobile must show the same result.
 * The spec does not describe the item object, so read the common field names defensively.
 */
export interface TopicItem {
  id: string;
  label: string;
  covered: boolean;
  /** Optional points never block confirming or assigning. */
  required: boolean;
  /** A question the student can ask to cover this point. */
  suggestion?: string;
}

export interface Topics {
  items: TopicItem[];
  /** Required points only. */
  requiredCount: number;
  coveredCount: number;
  pending: TopicItem[];
}

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
const str = (...v: unknown[]) => v.find((x): x is string => typeof x === 'string' && x.length > 0);

export function parseTopics(raw: unknown): Topics {
  const t = obj(raw);
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(t?.checklist) ? t.checklist
    : Array.isArray(t?.items) ? t.items
    : [];
  const items = list
    .map((x, i): TopicItem | null => {
      const o = obj(x);
      if (!o) return typeof x === 'string' ? { id: x, label: x, covered: false, required: true } : null;
      const status = str(o.status, o.state)?.toLowerCase();
      return {
        id: str(o.id, o.key, o.topic, o.slug) ?? `t${i}`,
        label: str(o.label, o.title, o.name, o.topic, o.id) ?? '',
        covered: o.covered === true || o.done === true || o.complete === true || status === 'covered' || status === 'done',
        required: o.required !== false,
        suggestion: str(o.suggestion, o.question, o.prompt, o.hint),
      };
    })
    .filter((x): x is TopicItem => !!x && !!x.label);
  const required = items.filter((x) => x.required);
  return {
    items,
    requiredCount: required.length,
    coveredCount: required.filter((x) => x.covered).length,
    pending: items.filter((x) => !x.covered),
  };
}
