'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { navigationMatchMap, type BrowseNode } from '@/lib/grocery/navigation';
import styles from './GroceryNavigation.module.css';

type Props = {
  nodes: BrowseNode[];
  activePath: string;
  matchedPaths?: unknown;
  onNavigate: (path: string) => void;
};

function pathIds(path: string): string[] {
  const parts = path.split('|').filter(Boolean);
  return parts.map((_, index) => parts.slice(0, index + 1).join('|'));
}

const storageKey = 'bazariyaa.grocery.navigation.open.v1';

export default function GroceryNavigation({ nodes, activePath, matchedPaths, onNavigate }: Props) {
  const instanceId = useId();
  const sidebar = useRef<HTMLElement>(null);
  const matches = useMemo(()=>navigationMatchMap(nodes,matchedPaths),[nodes,matchedPaths]);
  const tree = useMemo(() => {
    const children = new Map<string, BrowseNode[]>();
    for (const node of nodes) {
      const siblings = children.get(node.parent) || [];
      siblings.push(node);
      children.set(node.parent, siblings);
    }
    for (const [parent, siblings] of children) {
      if (parent) siblings.sort((a, b) => a.label.localeCompare(b.label));
    }
    return children;
  }, [nodes]);

  const [open, setOpen] = useState<Set<string>>(() => new Set(pathIds(activePath)));

  const [visited, setVisited] = useState<Set<string>>(() => new Set(pathIds(activePath)));
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    let previous: string[] = [];
    try {
      const saved: unknown = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
      if (Array.isArray(saved)) previous = saved.filter((id): id is string => typeof id === 'string');
    } catch { /* Browsing remains functional without session storage. */ }
    setOpen(current => new Set([...current, ...previous]));
    setVisited(current => new Set([...current, ...previous]));
    setRestored(true);
  }, []);

  useEffect(() => {
    const ids = pathIds(activePath);
    setOpen(current => new Set([...current, ...ids]));
    setVisited(current => new Set([...current, ...ids]));
  }, [activePath]);

  useEffect(() => {
    if (!activePath) return;
    const timer = window.setTimeout(() => {
      const panel = sidebar.current;
      const selected = panel?.querySelector<HTMLButtonElement>('button[aria-current="true"]');
      if (!panel || !selected || selected.closest('[inert]')) return;
      const frame = panel.getBoundingClientRect();
      const row = selected.getBoundingClientRect();
      if (row.top < frame.top || row.bottom > frame.bottom) {
        const delta = row.top < frame.top ? row.top - frame.top - 8 : row.bottom - frame.bottom + 8;
        panel.scrollBy({ top: delta, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      }
    }, 270);
    return () => window.clearTimeout(timer);
  }, [activePath]);

  useEffect(() => {
    if (!restored) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify([...open].filter(id => tree.has(id))));
    } catch { /* Storage is optional. */ }
  }, [open, restored, tree]);

  function reveal(id: string) {
    const ids = pathIds(id);
    setOpen(current => new Set([...current, ...ids]));
    setVisited(current => new Set([...current, ...ids]));
  }

  function toggle(id: string) {
    setVisited(current => new Set([...current, id]));
    setOpen(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function renderNode(node: BrowseNode) {
    const children = tree.get(node.id) || [];
    const hasChildren = children.length > 0;
    const expanded = hasChildren && open.has(node.id);
    const selected = node.id === activePath;
    const match = matches?.get(node.id);
    const matchTitle = match
      ? `${match.count} result cards · ${match.strictCount} matching filters${match.count>match.strictCount?' · '+(match.count-match.strictCount)+' other cards':''}`
      : 'No result cards';
    const branchId = `${instanceId}-${encodeURIComponent(node.id)}`;

    return (
      <li key={node.id} className={styles.item}>
        <div className={styles.row} data-selected={selected}>
          <button
            type="button"
            className={`gs-cat ${styles.category}`}
            aria-current={selected}
            title={`${node.label} · ${node.count} retailer listings${matches?' · '+matchTitle:''}`}
            onClick={() => {
              if (hasChildren) reveal(node.id);
              onNavigate(node.id);
            }}
          >
            {node.icon && <span className="gs-cat__ic" aria-hidden="true">{node.icon}</span>}
            <span className={styles.label}>{node.label}</span>
            {matches
              ? match && <span className={styles.matchCount}
                    data-other-only={match.strictCount===0}
                    aria-label={matchTitle}>{match.count}</span>
              : <span className="gs-cat__n">{node.count || 'Soon'}</span>}
          </button>

          {hasChildren && (
            <button
              type="button"
              className={styles.toggle}
              aria-label={`${expanded ? 'Collapse' : 'Expand'} ${node.label}`}
              aria-expanded={expanded}
              aria-controls={branchId}
              onClick={() => toggle(node.id)}
            >
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true" className={styles.chevron}>
                <path d="m7 4 6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </div>
        {hasChildren && (
          <div
            id={branchId}
            className={styles.branch}
            data-open={expanded}
            aria-hidden={!expanded}
            inert={!expanded}
          >
            <div className={styles.branchContent}>
              {(visited.has(node.id) || expanded) && (
                <ul className={styles.children}>{children.map(renderNode)}</ul>
              )}
            </div>
          </div>
        )}
      </li>
    );
  }

  return (
    <aside ref={sidebar} className="gs-side" aria-label="Grocery categories">
      <div className="faint" style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', padding: '0 12px 10px' }}>
        Grocery
      </div>
      <button
        type="button"
        className={`gs-cat ${styles.all}`}
        aria-current={!activePath}
        onClick={() => onNavigate('')}
      >
        <span className="gs-cat__ic" aria-hidden="true">🛒</span>
        All groceries
      </button>
      <div className="faint" style={{ fontSize: 12, fontWeight: 600, padding: '8px 12px' }}>DEPARTMENTS</div>
      {matches && <div className={styles.matchLegend}>
        <span className={styles.legendDot} aria-hidden="true"/> Matching product cards
        {Array.from(matches.values()).some(m=>m.count>m.strictCount) &&
          <span className={styles.otherLegend}>Gray: other results only</span>}
      </div>}
      <ul className={styles.tree}>{(tree.get('') || []).map(renderNode)}</ul>
    </aside>
  );
}
