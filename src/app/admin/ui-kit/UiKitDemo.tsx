'use client';

import { useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { EmptyState } from '@/components/admin/EmptyState';
import { Button, CheckboxField, NumberField, SelectField, TextField, TextareaField } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import styles from '../admin.module.css';

export function UiKitDemo() {
  const toast = useToast();
  const [errors, setErrors] = useState<Record<string, string>>({});

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const next: Record<string, string> = {};
    if (!String(data.get('name') ?? '').trim()) next.name = 'Enter a product name.';
    if (Number(data.get('price')) <= 0) next.price = 'Price must be more than ₹0.';
    setErrors(next);
    if (Object.keys(next).length) toast.show('Fix the highlighted fields.', 'error');
    else toast.show('Looks good! (Nothing was saved.)');
  }

  return (
    <div className={styles.stack}>
      <section className={styles.card}>
        <h2 className={styles.cardLabel}>Toasts & confirm dialog</h2>
        <div className={styles.row}>
          <Button onClick={() => toast.show('Product saved.')}>Success toast</Button>
          <Button variant="secondary" onClick={() => toast.show('Could not reach the server.', 'error')}>
            Error toast
          </Button>
          <ConfirmDialog
            title="Archive this product?"
            description="It disappears from the store. Past orders keep their copy. You can restore it later."
            confirmLabel="Archive"
            tone="danger"
            onConfirm={async () => {
              await new Promise((r) => setTimeout(r, 600));
              toast.show('Archived (demo only).');
            }}
            trigger={(open) => (
              <Button variant="danger" onClick={open}>
                Open confirm dialog
              </Button>
            )}
          />
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardLabel}>Form fields with errors</h2>
        <form onSubmit={submit} noValidate className={styles.stack} style={{ gap: 16 }}>
          <TextField name="name" label="Product name" required error={errors.name} />
          <NumberField name="price" label="Price (₹)" required min={0} step="0.01" hint="Including GST" error={errors.price} />
          <SelectField
            name="fit"
            label="Fit"
            placeholder="Choose a fit"
            options={[
              { value: 'slim', label: 'Slim' },
              { value: 'regular', label: 'Regular' },
              { value: 'relaxed', label: 'Relaxed' },
            ]}
          />
          <TextareaField name="care" label="Care instructions" />
          <CheckboxField name="publish" label="Publish now" />
          <div>
            <Button type="submit">Check form</Button>
          </div>
        </form>
      </section>

      <section className={styles.card}>
        <EmptyState title="No products yet" description="Add your first product to start selling." action={<Button>Add product</Button>} />
      </section>
    </div>
  );
}
