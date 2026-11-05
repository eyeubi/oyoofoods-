// Pure string lookup, kept free of React Native so it can be unit tested.
export type Dictionary = Record<string, string>;
export type Vars = Record<string, string | number>;

/**
 * Replaces {name} placeholders. With a numeric `count`, `key_one` / `key_other` variants are used
 * when present (Urdu and English both distinguish one from many).
 */
export function translate(
  dict: Dictionary,
  fallback: Dictionary,
  key: string,
  vars?: Vars,
): string {
  let k = key;
  if (vars && typeof vars.count === 'number') {
    const plural = vars.count === 1 ? `${key}_one` : `${key}_other`;
    if (plural in dict || plural in fallback) k = plural;
  }
  const template = dict[k] ?? fallback[k];
  if (template === undefined) {
    if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn(`Missing translation: ${key}`);
    return key;
  }
  return vars
    ? template.replace(/\{(\w+)\}/g, (m, name: string) => String(vars[name] ?? m))
    : template;
}
