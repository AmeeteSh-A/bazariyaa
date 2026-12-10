import { normalizeText, parseGroceryQuery } from './query';

export type BrowseRow = {
  department: string;
  family: string;
  variant: string;
  group_key: string;
  count: number;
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
  ['staples', 'Rice, Flour & Pulses', '🌾'],
  ['meat-seafood', 'Meat & Seafood', '🥩'],
  ['bakery', 'Bakery', '🍞'],
  ['frozen', 'Frozen Foods', '🧊'],
  ['household', 'Household Essentials', '🧹'],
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
  'household essentials': 'household'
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

export function familyPath(row: BrowseRow) {
  return `${row.department}|${row.family}`;
}

export function variantPath(row: BrowseRow) {
  const family = familyPath(row);

  return row.family === row.variant
    ? family
    : `${family}|${row.variant}`;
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
      titleCase(row.department),
      count
    );

    add(
      familyPath(row),
      row.department,
      titleCase(row.family),
      count
    );

    if (row.variant !== row.family) {
      add(
        variantPath(row),
        familyPath(row),
        titleCase(row.variant),
        count
      );
    }
  }

  return Array.from(nodes.values()).filter(
    node => node.id !== 'other' || node.count > 0
  );
}

// Used only to infer the sidebar path.
// Does not modify the actual search algorithm.

function navigationWords(value: string) {
  return normalizeText(value)
    .split(' ')
    .filter(Boolean)
    .map(word => {
      if (word.endsWith('ies')) {
        return word.slice(0, -3) + 'y';
      }

      if (
        word.length > 3 &&
        word.endsWith('s') &&
        !word.endsWith('ss') &&
        !word.endsWith('us')
      ) {
        return word.slice(0, -1);
      }

      return word;
    });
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
  result: any
): string {

  // A category clicked explicitly takes priority.
  if (explicitPath) {
    return nodes.some(n => n.id === explicitPath)
      ? explicitPath
      : '';
  }

  // Autocomplete may already identify one product group.
  if (selectedType) {
    const paths = unique(
      rows
        .filter(r => r.group_key === selectedType)
        .map(variantPath)
    );

    if (paths.length === 1) {
      return paths[0];
    }
  }

  const effectiveQuery =
    result?.interpreted?.corrected_query || query;

  const parsed = parseGroceryQuery(effectiveQuery);

  if (parsed.error) return '';

  const text = parsed.text;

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

  if (!matchedRows.length) {
    return '';
  }

  const queryWords = navigationWords(text);
  const normalizedQuery = queryWords.join(' ');

  // "Apple" or "Apples" should open the family.
  const exactFamilies = unique(
    matchedRows
      .filter(row =>
        navigationWords(row.family).join(' ') ===
        normalizedQuery
      )
      .map(familyPath)
  );

  if (exactFamilies.length === 1) {
    return exactFamilies[0];
  }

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