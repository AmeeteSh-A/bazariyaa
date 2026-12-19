import { normalizeText, parseGroceryQuery, groceryWord } from './query';

export type BrowseRow = {
  department: string;
  family: string;
  variant: string;
  group_key: string;
  count: number;
  department_label?: string;
  family_label?: string;
};

export type BrowseNode = {
  id: string;
  parent: string;
  label: string;
  count: number;
  icon?: string;
};

const departments = [
  ['fruits', 'Fruits', '🍎'],
  ['vegetables', 'Vegetables', '🥦'],
  ['dairy-eggs', 'Dairy & Eggs', '🥛'],
  ['munchies', 'Munchies', '🍿'],
  ['beverages', 'Beverages', '🧃'],
  ['staples', 'Staples', '🌾'],
  ['meat-seafood', 'Meat & Seafood', '🥩'],
  ['bakery', 'Bakery', '🍞'],
  ['frozen', 'Frozen', '🧊'],
  ['household', 'Household', '🧹'],
  ['ready-to-eat', 'Ready-to-Eat & Deli', '🥗'],
  ['baby-care', 'Baby Care', '🍼'],
  ['personal-care', 'Personal Care & Health', '🧴'],
  ['other', 'Other Groceries', '🛒']
] as const;

const departmentAliases: Record<string, string> = {
  fruit: 'fruits',
  fruits: 'fruits',
  'fresh fruits': 'fruits',
  'seasonal fruits': 'fruits',

  vegetable: 'vegetables',
  vegetables: 'vegetables',
  veggies: 'vegetables',
  veg: 'vegetables',
  'fresh vegetables': 'vegetables',

  dairy: 'dairy-eggs',
  diary: 'dairy-eggs',
  'dairy eggs': 'dairy-eggs',
  'dairy and eggs': 'dairy-eggs',

  snacks: 'munchies',
  munchies: 'munchies',
  snack: 'munchies',

  drinks: 'beverages',
  beverages: 'beverages',

  staples: 'staples',
  'rice flour and pulses': 'staples',

  meat: 'meat-seafood',
  seafood: 'meat-seafood',
  'meat and seafood': 'meat-seafood',

  bakery: 'bakery',
  'frozen food': 'frozen',
  'frozen foods': 'frozen',

  household: 'household',
  'household essentials': 'household',
  frozen: 'frozen',
  'baby care': 'baby-care',
  'personal care': 'personal-care',
  'personal care and health': 'personal-care',
  'personal care health': 'personal-care',
  'ready to eat': 'ready-to-eat',
  'ready to eat and deli': 'ready-to-eat',
  'ready to eat deli': 'ready-to-eat',
  deli: 'ready-to-eat'
};

export function broadDepartment(
  query: string
): string | undefined {
  return departmentAliases[normalizeText(query)];
}

function titleCase(value: string) {
  return value.replace(
    /(^|\s)\p{L}/gu,
    char => char.toUpperCase()
  );
}

export function familyPath(row: Pick<BrowseRow, 'department' | 'family'>) {
  return `${row.department}|${row.family}`;
}

export function variantPath(row: Pick<BrowseRow, 'department' | 'family' | 'variant'>) {
  const family = familyPath(row);

  return normalizeText(row.family.replace(/-/g,' ')) === normalizeText(row.variant)
    ? family
    : `${family}|${row.variant}`;
}

// The SQL response includes rollups at department, family and variant levels.
 // Do not sum child counts: a group can have multiple retailer offers.
export type NavigationMatch = {count:number; strictCount:number};

export function navigationMatchMap(nodes: BrowseNode[], raw: unknown): Map<string, NavigationMatch> | null {
  if (!Array.isArray(raw)) return null; // compatible with pre-SQL68 and rollback
  const ids = new Set(nodes.map(n=>n.id));
  const matches = new Map<string,NavigationMatch>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const {department, family, variant, count, strict_count} = item;
    if (typeof department !== 'string' || !department ||
        (family !== null && (typeof family !== 'string' || !family)) ||
        (variant !== null && (typeof variant !== 'string' || !variant)) ||
        (family === null && variant !== null) ||
        !Number.isSafeInteger(count) || count < 1 ||
        !Number.isSafeInteger(strict_count) || strict_count < 0 || strict_count > count) continue;
    const familyId = family === null ? department : department+'|'+family;
    const id = variant === null ? familyId : variantPath({department,family,variant});
    // A variant with the same label as its family has no separate node.
    // Its exact count must never overwrite the whole-family rollup.
    if (variant !== null && id === familyId) continue;
    if (ids.has(id)) matches.set(id,{count,strictCount:strict_count});
  }
  return matches;
}

export function buildBrowseNodes(
  rows: BrowseRow[]
): BrowseNode[] {

  const nodes = new Map<string, BrowseNode>();

  for (const [id, label, icon] of departments) {
    nodes.set(id, {
      id,
      parent: '',
      label,
      icon,
      count: 0
    });
  }

  function add(
    id: string,
    parent: string,
    label: string,
    count: number
  ) {
    const existing = nodes.get(id);

    if (existing) {
      existing.count += count;
      if (!parent && label) existing.label = label;
    } else {
      nodes.set(id, {
        id,
        parent,
        label,
        count
      });
    }
  }

  for (const row of rows) {
    const count = Number(row.count) || 0;

    add(
      row.department,
      '',
      row.department_label || nodes.get(row.department)?.label || titleCase(row.department.replace(/-/g,' ')),
      count
    );

    add(
      familyPath(row),
      row.department,
      row.family_label || titleCase(row.family.replace(/-/g,' ')),
      count
    );

    if (variantPath(row) !== familyPath(row)) {
      add(
        variantPath(row),
        familyPath(row),
        titleCase(row.variant),
        count
      );
    }
  }

  return Array.from(nodes.values()).filter(
    node => node.count > 0
  );
}

// Used only to infer the sidebar path.
// Does not modify the actual search algorithm.

function navigationWords(value: string) {
  return normalizeText(value.replace(/-/g,' '))
    .split(' ')
    .filter(Boolean)
    .map(groceryWord);
}

function unique(values: string[]) {
  return [...new Set(values)];
}

export function resolveBrowsePath(
  rows: BrowseRow[],
  nodes: BrowseNode[],
  query: string,
  explicitPath: string,
  selectedType: string,
  result: any,
  expandedKey = ''
): string {

  // An expanded product reflects its actual catalogue path, even under a
  // broader category. Do not change the filter or issue another search.
  for(const key of [expandedKey,selectedType]) {
    if(!key)continue;
    const path=groupBrowsePath(rows,key);
    if(path&&(!explicitPath||path===explicitPath||path.startsWith(explicitPath+'|')))return path;
  }
  if(explicitPath&&nodes.some(n=>n.id===explicitPath))return explicitPath;

  const effectiveQuery =
    result?.interpreted?.corrected_query || query;

  const parsed = parseGroceryQuery(effectiveQuery);

  if (parsed.error) return '';

  const text = typeof result?.interpreted?.product_query==='string'?result.interpreted.product_query:parsed.text;

  if (!text) return '';

  // Broad query: fruits, vegetables, munchies, etc.
  const department = broadDepartment(text);

  if (department) {
    return department;
  }

  // Use full-result facets, not just the visible page.
  const matchedKeys = new Set<string>(
    (result?.facets?.type || []).map(
      (type: any) => String(type.value)
    )
  );

  const matchedRows = rows.filter(
    r => matchedKeys.has(r.group_key)
  );

  const queryWords = navigationWords(text);
  const normalizedQuery = [...queryWords].sort().join(' ');
  const sameWords=(value:string)=>navigationWords(value).sort().join(' ')===normalizedQuery;

  // "Apple" or "Apples" should open the family.
  const exactFamilies = unique(
    rows
      .filter(row => sameWords(row.family))
      .map(familyPath)
  );

  if (exactFamilies.length === 1) {
    return exactFamilies[0];
  }

  // An exact variety is preferred to a shared ancestor or a broad facet.
  const literalVariants=unique(rows.filter(row=>sameWords(row.variant)).map(variantPath));
  if(literalVariants.length===1)return literalVariants[0];
  if(!matchedRows.length)return '';

  // "Gala apples" can identify "Royal Gala Apple".
  const exactVariants = unique(
    matchedRows
      .filter(row => {
        const words = navigationWords(row.variant);

        return queryWords.every(
          word => words.includes(word)
        );
      })
      .map(variantPath)
  );

  if (exactVariants.length === 1) {
    return exactVariants[0];
  }

  // Ambiguous variants, but one product family.
  const families = unique(
    matchedRows.map(familyPath)
  );

  if (families.length === 1) {
    return families[0];
  }

  // Different families within a common department.
  const roots = unique(
    matchedRows.map(row => row.department)
  );

  return roots.length === 1 ? roots[0] : '';
}
export function groupBrowsePath(rows:BrowseRow[], key:string) {
  const paths=unique(rows.filter(r=>r.group_key.toLowerCase()===key.toLowerCase()).map(variantPath));
  if(paths.length===1)return paths[0];
  const families=unique(rows.filter(r=>r.group_key.toLowerCase()===key.toLowerCase()).map(familyPath));
  return families.length===1?families[0]:'';
}
