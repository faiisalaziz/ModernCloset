'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button, CheckboxField, SelectField, TextField } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { useUnsavedChanges } from '@/components/admin/useUnsavedChanges';
import { descendantsOf, depthOf, MAX_CATEGORY_DEPTH, subtreeHeight, type TreeNode } from '@/lib/catalog/category-tree';
import { slugify } from '@/lib/slug';
import styles from '../manage.module.css';
import { deleteCategoryAction, saveCategoryAction, type CategoryFormState } from './actions';

type Option = TreeNode & { name: string };

export function CategoryForm({
  initial,
  categories,
  blockers,
}: {
  initial: { id?: string; name: string; slug: string; parentId: string | null; isActive: boolean; nonReturnable: boolean };
  categories: Option[];
  /** Why it can't be deleted (products / subcategories), shown before trying. */
  blockers: string[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [state, action, pending] = useActionState<CategoryFormState, FormData>(saveCategoryAction, {});
  const [name, setName] = useState(initial.name);
  const [slug, setSlug] = useState(initial.slug);
  const [slugTouched, setSlugTouched] = useState(Boolean(initial.id));
  const [parentId, setParentId] = useState(initial.parentId ?? '');
  const [isActive, setIsActive] = useState(initial.isActive);
  const [nonReturnable, setNonReturnable] = useState(initial.nonReturnable);

  const dirty = name !== initial.name || slug !== initial.slug || parentId !== (initial.parentId ?? '') || isActive !== initial.isActive || nonReturnable !== initial.nonReturnable;
  useUnsavedChanges(dirty && !pending);

  useEffect(() => {
    if (!state.message) return;
    toast.show(state.message, state.ok ? 'success' : 'error');
    if (state.ok) router.refresh();
  }, [state, toast, router]);

  // Parents it may go under: not itself, not its own subcategories, not too deep.
  const own = initial.id ? descendantsOf(initial.id, categories) : new Set<string>();
  const height = initial.id ? subtreeHeight(initial.id, categories) : 1;
  const parentOptions = categories
    .filter((c) => c.id !== initial.id && !own.has(c.id) && depthOf(c.id, categories) + height <= MAX_CATEGORY_DEPTH)
    .map((c) => ({ value: c.id, label: `${'— '.repeat(depthOf(c.id, categories) - 1)}${c.name}` }));

  const errors = state.ok ? {} : (state.errors ?? {});

  return (
    <form action={action} className={styles.panel} noValidate>
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <div className={styles.grid2}>
        <TextField
          name="name"
          label="Name"
          required
          maxLength={80}
          value={name}
          error={errors.name}
          onChange={(e) => {
            setName(e.target.value);
            if (!slugTouched) setSlug(slugify(e.target.value));
          }}
        />
        <TextField
          name="slug"
          label="URL slug"
          maxLength={80}
          value={slug}
          error={errors.slug}
          hint={initial.id ? `/category/${slug || '…'}` : 'Filled in from the name. If taken, a number is added (jeans-2).'}
          onChange={(e) => {
            setSlugTouched(true);
            setSlug(e.target.value.toLowerCase());
          }}
        />
        <SelectField name="parentId" label="Parent category" placeholder="None (top level)" options={parentOptions} value={parentId} onChange={(e) => setParentId(e.target.value)} error={errors.parentId} />
      </div>
      <CheckboxField name="isActive" label="Active (shown in the store)" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
      <CheckboxField name="nonReturnable" label="Final sale: items in this category (and its subcategories) can’t be returned or exchanged" checked={nonReturnable} onChange={(e) => setNonReturnable(e.target.checked)} />
      <div className={styles.spread}>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : initial.id ? 'Save category' : 'Create category'}
        </Button>
        {initial.id && (
          <ConfirmDialog
            title={`Delete “${initial.name}”?`}
            tone="danger"
            confirmLabel="Delete"
            description={blockers.length ? `It can’t be deleted yet: it still has ${blockers.join(' and ')}.` : 'This can’t be undone.'}
            onConfirm={async () => {
              if (blockers.length) throw new Error(`Move or delete its ${blockers.join(' and ')} first.`);
              const r = await deleteCategoryAction(initial.id!);
              if (r && !r.ok) throw new Error(r.message ?? 'Could not delete.');
            }}
            trigger={(open) => (
              <Button type="button" variant="secondary" onClick={open}>
                Delete category
              </Button>
            )}
          />
        )}
      </div>
    </form>
  );
}
