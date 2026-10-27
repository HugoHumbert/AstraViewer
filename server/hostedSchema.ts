/**
 * Schéma de sortie pour les IA hébergées (Claude, OpenAI). Leur sortie structurée n'accepte pas
 * les bornes (`minimum`, `maximum`, `pattern`, tailles de listes) et exige, pour chaque objet,
 * `additionalProperties: false` et tous ses champs dans `required` (mode strict d'OpenAI).
 * Les bornes passent dans la description, que le modèle lit ; `sanitize` les fait respecter au retour.
 */
const DROPPED = ['minimum', 'maximum', 'pattern', 'minItems', 'maxItems', 'minLength', 'maxLength', 'multipleOf'];

export function hostedSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(hostedSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const src = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (DROPPED.includes(k)) continue;
    out[k] = k === 'properties' ? Object.fromEntries(Object.entries(v as object).map(([p, s]) => [p, hostedSchema(s)])) : hostedSchema(v);
  }
  const bounds: string[] = [];
  if (typeof src.minimum === 'number' && typeof src.maximum === 'number') bounds.push(`range ${src.minimum} to ${src.maximum}`);
  else if (typeof src.minimum === 'number') bounds.push(`at least ${src.minimum}`);
  else if (typeof src.maximum === 'number') bounds.push(`at most ${src.maximum}`);
  if (typeof src.maxItems === 'number') bounds.push(`at most ${src.maxItems} items`);
  if (bounds.length) out.description = [src.description, `(${bounds.join(', ')})`].filter(Boolean).join(' ');
  if (src.type === 'object' && src.properties) {
    out.additionalProperties = false;
    out.required = Object.keys(src.properties as object);
  }
  return out;
}
