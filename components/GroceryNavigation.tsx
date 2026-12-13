'use client';

import type {
  BrowseNode
} from '@/lib/grocery/navigation';

type Props = {
  nodes: BrowseNode[];
  activePath: string;
  onNavigate: (path: string) => void;
};

export default function GroceryNavigation({
  nodes,
  activePath,
  onNavigate
}: Props) {

  const levels = activePath
    ? activePath.split('|')
    : [];

  const ancestors = levels
    .map((_, index) => {
      const id = levels
        .slice(0, index + 1)
        .join('|');

      return nodes.find(node => node.id === id);
    })
    .filter(
      (node): node is BrowseNode => Boolean(node)
    );

  const parentPath = levels
    .slice(0, -1)
    .join('|');

  const children = nodes
    .filter(node => node.parent === activePath);

  // Preserve department order on the home page.
  if (activePath) {
    children.sort(
      (a, b) => a.label.localeCompare(b.label)
    );
  }

  return (
    <aside
      className="gs-side"
      aria-label="Grocery categories"
    >
      <div
        className="faint"
        style={{
          fontSize: 12,
          fontWeight: 600,
          textTransform: 'uppercase',
          padding: '0 12px 10px'
        }}
      >
        Grocery
      </div>

      {activePath && (
        <button
          type="button"
          className="gs-cat gs-nav-back"
          onClick={() => onNavigate(parentPath)}
        >
          <span aria-hidden="true">←</span>
          Back
        </button>
      )}

      <div className="gs-nav-path">

        <button
          type="button"
          className="gs-cat"
          aria-current={!activePath}
          onClick={() => onNavigate('')}
        >
          <span className="gs-cat__ic">🛒</span>
          All groceries
        </button>

        {ancestors.map((node, index) => (
          <button
            key={node.id}
            type="button"
            className="gs-cat"
            aria-current={node.id === activePath}
            onClick={() => onNavigate(node.id)}
            style={{
              paddingLeft: 12 + index * 12
            }}
          >
            <span className="gs-cat__ic">
              {node.icon || '›'}
            </span>

            {node.label}
          </button>
        ))}
      </div>

      {children.length > 0 && (
        <div
          className="faint"
          style={{
            fontSize: 12,
            fontWeight: 600,
            padding: '8px 12px'
          }}
        >
          {levels.length === 0
            ? 'DEPARTMENTS'
            : levels.length === 1
              ? 'PRODUCTS'
              : 'TYPES'}
        </div>
      )}

      {children.map(node => {
        const hasChildren = nodes.some(
          child => child.parent === node.id
        );

        return (
          <button
            key={node.id}
            type="button"
            className="gs-cat gs-nav-child"
            onClick={() => onNavigate(node.id)}
            title={`${node.count} retailer listings`}
          >
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                minWidth: 0
              }}
            >
              {node.icon && (
                <span className="gs-cat__ic">
                  {node.icon}
                </span>
              )}

              {node.label}
            </span>

            <span className="gs-cat__n">
              {node.count||'Soon'}
            </span>

            {hasChildren && (
              <span aria-hidden="true">›</span>
            )}
          </button>
        );
      })}

      {children.length === 0 && activePath && (
        <div
          className="muted"
          style={{
            padding: '12px',
            fontSize: 12
          }}
        >
          {ancestors.at(-1)?.count
            ? 'Showing available product options.'
            : 'No products available in this category yet.'}
        </div>
      )}
    </aside>
  );
}