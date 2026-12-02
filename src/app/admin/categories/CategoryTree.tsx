/* eslint-disable @next/next/no-img-element -- Cloudinary thumbnails */
'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type DragEvent } from 'react';
import { useToast } from '@/components/admin/Toast';
import { imageUrl } from '@/lib/catalog/image-rules';
import styles from '../manage.module.css';
import { reorderCategoriesAction, setCategoryActiveAction } from './actions';

export type TreeCategory = {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  isActive: boolean;
  imageUrl: string | null;
  products: number;
  depth: number;
  children: TreeCategory[];
};

/** The whole tree; each level can be reordered on its own. */
export function CategoryTree({ tree }: { tree: TreeCategory[] }) {
  return <Level parentId={null} items={tree} />;
}

function Level({ parentId, items: initial }: { parentId: string | null; items: TreeCategory[] }) {
  const toast = useToast();
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  async function persist(next: TreeCategory[]) {
    const previous = items;
    setItems(next);
    const r = await reorderCategoriesAction(
      parentId,
      next.map((c) => c.id),
    );
    if (!r.ok) {
      setItems(previous);
      toast.show(('message' in r && r.message) || 'Could not save the order.', 'error');
      return;
    }
    toast.show('Order saved.');
    router.refresh();
  }

  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    void persist(next);
  };

  async function toggle(c: TreeCategory, isActive: boolean) {
    setItems((list) => list.map((x) => (x.id === c.id ? { ...x, isActive } : x)));
    const r = await setCategoryActiveAction(c.id, isActive);
    if (!r.ok) {
      setItems((list) => list.map((x) => (x.id === c.id ? { ...x, isActive: !isActive } : x)));
      toast.show(('message' in r && r.message) || 'Could not update.', 'error');
    } else toast.show(`${c.name} is now ${isActive ? 'active' : 'hidden'}.`);
  }

  // Drag only within this level: the drop target must be a sibling.
  const onDragOver = (id: string) => (e: DragEvent) => {
    if (!dragId || !items.some((c) => c.id === dragId)) return;
    e.preventDefault();
    e.stopPropagation();
    setOverId(id);
  };
  const onDrop = (index: number) => (e: DragEvent) => {
    if (!dragId) return;
    e.preventDefault();
    e.stopPropagation();
    const from = items.findIndex((c) => c.id === dragId);
    setDragId(null);
    setOverId(null);
    if (from >= 0) move(from, index);
  };

  return (
    <ul className={styles.tree}>
      {items.map((c, i) => (
        <li key={c.id}>
          <div
            className={styles.node}
            data-dragging={dragId === c.id || undefined}
            data-drop={overId === c.id && dragId !== c.id ? true : undefined}
            onDragOver={onDragOver(c.id)}
            onDragLeave={() => setOverId(null)}
            onDrop={onDrop(i)}
          >
            <span
              className={styles.handle}
              draggable
              onDragStart={(e) => {
                e.stopPropagation();
                setDragId(c.id);
              }}
              onDragEnd={() => setDragId(null)}
              title="Drag to reorder"
              aria-hidden="true"
            >
              ⋮⋮
            </span>
            {c.imageUrl ? <img className={styles.nodeThumb} src={imageUrl(c.imageUrl, 'w_80,h_80,c_fill')} alt="" /> : <span className={styles.nodeThumb} />}
            <span className={styles.nodeName}>
              <Link href={`/admin/categories/${c.id}`}>{c.name}</Link>
              <span className={styles.muted}>
                /{c.slug} · {c.products} product{c.products === 1 ? '' : 's'}
                {c.children.length ? ` · ${c.children.length} sub` : ''}
              </span>
            </span>
            {!c.isActive && <span className={`${styles.badge} ${styles.badgeOff}`}>Hidden</span>}
            <label className={styles.switch}>
              <input type="checkbox" checked={c.isActive} onChange={(e) => void toggle(c, e.target.checked)} />
              Active
            </label>
            <span>
              <button type="button" className={styles.iconButton} onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move ${c.name} up`}>
                ↑
              </button>
              <button type="button" className={styles.iconButton} onClick={() => move(i, i + 1)} disabled={i === items.length - 1} aria-label={`Move ${c.name} down`}>
                ↓
              </button>
            </span>
          </div>
          {c.children.length > 0 && <Level parentId={c.id} items={c.children} />}
        </li>
      ))}
    </ul>
  );
}
