/**
 * Search query expansion: case-insensitive, singular/plural, compound terms,
 * and common typo tolerance for mobile accessory categories & brands.
 */

const BASE_VOCABULARY = [
  'charger',
  'chargers',
  'adapter',
  'adapters',
  'cable',
  'cables',
  'earbuds',
  'earbud',
  'handfree',
  'handsfree',
  'headphone',
  'headphones',
  'neckband',
  'neckbands',
  'battery',
  'batteries',
  'powerbank',
  'speaker',
  'speakers',
  'tempered',
  'protector',
  'holder',
  'mount',
  'smartwatch',
  'cutting',
  'machine',
  'wireless',
  'magsafe',
  'samsung',
  'iphone',
  'apple',
  'anker',
  'baseus',
  'ugreen',
  'audionic',
  'xiaomi',
  'realme',
  'joyroom',
  'ronin',
  'spigen',
  'sony',
  'jbl',
];

const SYNONYM_MAP: Record<string, string[]> = {
  handfree: ['handsfree', 'hands-free', 'earphone', 'earphones'],
  handsfree: ['handfree', 'hands-free', 'earphone', 'earphones'],
  earbud: ['earbuds', 'earburds', 'tws', 'airpods'],
  earbuds: ['earbud', 'earburds', 'tws', 'airpods'],
  earburds: ['earbuds', 'earbud', 'tws'],
  powerbank: ['power bank', 'power-bank'],
  datacable: ['data cable', 'data-cable', 'cable'],
  charger: ['chargers', 'adapter', 'adapters'],
  adapter: ['adapters', 'charger', 'chargers'],
  headphone: ['headphones', 'headset'],
  headphones: ['headphone', 'headset'],
};

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

function getSingularPluralVariants(word: string): string[] {
  const out: string[] = [];
  if (word.length < 3) return out;
  if (word.endsWith('ies') && word.length > 4) {
    out.push(word.slice(0, -3) + 'y');
  } else if (word.endsWith('es') && word.length > 4) {
    out.push(word.slice(0, -2));
    out.push(word.slice(0, -1));
  } else if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) {
    out.push(word.slice(0, -1));
  } else {
    if (word.endsWith('y') && !/[aeiou]y$/.test(word)) {
      out.push(word.slice(0, -1) + 'ies');
    }
    out.push(word + 's');
  }
  return out;
}

/**
 * Expands a raw search query into token groups (AND across groups, OR within each group).
 * Capped to 5 tokens and 6 variants per token to keep SQL queries bounded and fast.
 */
export function expandSearchTermGroups(rawQuery: string, extraVocab: string[] = []): string[][] {
  const normalized = (rawQuery || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (normalized.length < 2) return [];

  const vocab = Array.from(
    new Set([
      ...BASE_VOCABULARY,
      ...extraVocab
        .flatMap((v) => String(v || '').toLowerCase().split(/[\s\-_/]+/))
        .filter((w) => w.length >= 3),
    ])
  );

  // If the full phrase has a joined compound equivalent (e.g. "power bank" -> "powerbank"),
  // return a single group containing both the phrase and compound forms when appropriate.
  const joined = normalized.replace(/\s+/g, '');
  if (normalized.includes(' ') && SYNONYM_MAP[joined]) {
    const group = Array.from(new Set([normalized, joined, ...SYNONYM_MAP[joined]])).slice(0, 6);
    return [group];
  }

  const tokens = normalized.split(' ').filter((t) => t.length >= 2).slice(0, 5);
  if (tokens.length === 0) return [[normalized]];

  return tokens.map((token) => {
    const variants = new Set<string>([token]);

    for (const sp of getSingularPluralVariants(token)) {
      variants.add(sp);
    }

    if (SYNONYM_MAP[token]) {
      for (const syn of SYNONYM_MAP[token]) {
        variants.add(syn);
      }
    }

    if (token.length >= 4) {
      const maxDist = token.length >= 6 ? 2 : 1;
      for (const candidate of vocab) {
        if (variants.size >= 6) break;
        if (Math.abs(candidate.length - token.length) > maxDist) continue;
        if (levenshtein(token, candidate) <= maxDist) {
          variants.add(candidate);
          for (const sp of getSingularPluralVariants(candidate)) {
            if (variants.size < 6) variants.add(sp);
          }
        }
      }
    }

    return Array.from(variants).slice(0, 6);
  });
}

/**
 * In-memory matcher for dev/fallback mode mirroring SQL search fields.
 */
export function matchesSearchGroups(
  product: {
    name?: string | null;
    sku?: string | null;
    brand?: string | null;
    category?: string | null;
    categorySlug?: string | null;
    description?: string | null;
    tags?: string[] | null;
    models?: Array<{ name?: string | null; sku?: string | null }> | null;
  },
  groups: string[][]
): boolean {
  if (groups.length === 0) return true;
  const haystack = [
    product.name,
    product.sku,
    product.brand,
    product.category,
    product.categorySlug,
    product.description,
    ...(Array.isArray(product.tags) ? product.tags : []),
    ...(Array.isArray(product.models) ? product.models.flatMap((m) => [m.name, m.sku]) : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return groups.every((variants) => variants.some((v) => haystack.includes(v)));
}

