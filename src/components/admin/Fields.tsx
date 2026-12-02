import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import styles from './ui.module.css';

// Form fields for admin forms: label, control, hint and error message, wired together
// for screen readers (aria-invalid + aria-describedby). Work in server and client components.

type Base = { name: string; label: string; error?: string; hint?: ReactNode };

function ids(name: string, error?: string, hint?: ReactNode) {
  const id = `field-${name}`;
  const describedBy = [error ? `${id}-error` : null, hint && !error ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined;
  return { id, describedBy };
}

function Frame({ id, label, required, error, hint, children }: { id: string; label: string; required?: boolean; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {required && (
          <span className={styles.required} aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

export function TextField({ name, label, error, hint, ...rest }: Base & Omit<InputHTMLAttributes<HTMLInputElement>, 'name'>) {
  const { id, describedBy } = ids(name, error, hint);
  return (
    <Frame id={id} label={label} required={rest.required} error={error} hint={hint}>
      <input id={id} name={name} className={styles.control} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...rest} />
    </Frame>
  );
}

export function NumberField(props: Base & Omit<InputHTMLAttributes<HTMLInputElement>, 'name' | 'type'>) {
  return <TextField type="number" inputMode="decimal" {...props} />;
}

export function SelectField({
  name,
  label,
  error,
  hint,
  options,
  placeholder,
  ...rest
}: Base & { options: { value: string; label: string }[]; placeholder?: string } & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'name'>) {
  const { id, describedBy } = ids(name, error, hint);
  return (
    <Frame id={id} label={label} required={rest.required} error={error} hint={hint}>
      <select id={id} name={name} className={styles.control} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...rest}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Frame>
  );
}

export function TextareaField({ name, label, error, hint, ...rest }: Base & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'name'>) {
  const { id, describedBy } = ids(name, error, hint);
  return (
    <Frame id={id} label={label} required={rest.required} error={error} hint={hint}>
      <textarea id={id} name={name} className={styles.control} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...rest} />
    </Frame>
  );
}

export function CheckboxField({ name, label, error, hint, ...rest }: Base & Omit<InputHTMLAttributes<HTMLInputElement>, 'name' | 'type'>) {
  // Several checkboxes can share a name (e.g. tags), so the value makes each id unique.
  const { id, describedBy } = ids(rest.value === undefined ? name : `${name}-${String(rest.value)}`, error, hint);
  return (
    <div className={styles.field}>
      <label className={styles.checkbox} htmlFor={id}>
        <input id={id} name={name} type="checkbox" aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...rest} />
        {label}
      </label>
      {hint && !error && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

export function Button({
  variant = 'primary',
  className = '',
  ...rest
}: { variant?: 'primary' | 'secondary' | 'danger' } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className={`${styles.button} ${styles[variant]} ${className}`} {...rest} />;
}
