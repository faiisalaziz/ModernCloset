'use client';

import { useActionState, useEffect, useState } from 'react';
import { deleteAddressAction, saveAddressAction, setDefaultAddressAction, type FormResult } from '@/app/(shop)/account/actions';
import styles from './account.module.css';

export type BookAddress = { id: string; fullName: string; phone: string; line1: string; line2: string | null; landmark: string | null; city: string; state: string; pincode: string; isDefault: boolean };

const EMPTY: Omit<BookAddress, 'id' | 'isDefault'> = { fullName: '', phone: '', line1: '', line2: '', landmark: '', city: '', state: '', pincode: '' };

function AddressForm({ initial, states, onDone }: { initial: BookAddress | null; states: string[]; onDone: () => void }) {
  const [state, action, pending] = useActionState<FormResult, FormData>(saveAddressAction, {});
  const v = { ...(initial ?? { ...EMPTY, id: '', isDefault: false }), ...(state.values ?? {}) };
  const err = (k: string) => state.fields?.[k];

  useEffect(() => {
    if (state.ok && state.at) onDone();
  }, [state, onDone]);

  const field = (name: keyof typeof EMPTY, label: string, opts: { full?: boolean; type?: string; auto?: string; optional?: boolean; inputMode?: 'numeric' | 'tel' } = {}) => (
    <div className={`${styles.field} ${opts.full ? styles.full : ''}`}>
      <label htmlFor={`a-${name}`}>{label}</label>
      <input
        id={`a-${name}`}
        name={name}
        className={styles.input}
        defaultValue={v[name] ?? ''}
        type={opts.type ?? 'text'}
        autoComplete={opts.auto}
        inputMode={opts.inputMode}
        required={!opts.optional}
        maxLength={name === 'pincode' ? 6 : 120}
        aria-invalid={!!err(name)}
        aria-describedby={err(name) ? `a-${name}-err` : undefined}
      />
      {err(name) && (
        <p id={`a-${name}-err`} className={styles.err}>
          {err(name)}
        </p>
      )}
    </div>
  );

  return (
    <form key={state.at ?? 0} action={action} className={`${styles.section} ${styles.form}`} aria-label={initial ? 'Edit address' : 'New address'}>
      <div className={styles.sectionHead}>
        <h2>{initial ? 'Edit address' : 'New address'}</h2>
      </div>
      {initial && <input type="hidden" name="id" value={initial.id} />}
      <div className={styles.grid2}>
        {field('fullName', 'Full name', { auto: 'name' })}
        {field('phone', 'Phone', { type: 'tel', auto: 'tel', inputMode: 'tel' })}
        {field('line1', 'House no., building, street', { full: true, auto: 'address-line1' })}
        {field('line2', 'Area, locality (optional)', { auto: 'address-line2', optional: true })}
        {field('landmark', 'Landmark (optional)', { optional: true })}
        {field('city', 'City', { auto: 'address-level2' })}
        <div className={styles.field}>
          <label htmlFor="a-state">State</label>
          <select id="a-state" name="state" className={styles.input} defaultValue={v.state} required aria-invalid={!!err('state')} aria-describedby={err('state') ? 'a-state-err' : undefined}>
            <option value="">Choose…</option>
            {states.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          {err('state') && (
            <p id="a-state-err" className={styles.err}>
              {err('state')}
            </p>
          )}
        </div>
        {field('pincode', 'Pincode', { auto: 'postal-code', inputMode: 'numeric' })}
      </div>
      {!initial?.isDefault && (
        <label className={styles.check}>
          <input type="checkbox" name="isDefault" /> Make this my default address
        </label>
      )}
      {state.message && !state.ok && (
        <p className={styles.err} role="alert">
          {state.message}
        </p>
      )}
      <div className={styles.actions}>
        <button type="submit" className="btn btn--solid" disabled={pending}>
          {pending ? 'Saving…' : 'Save address'}
        </button>
        <button type="button" className={`btn ${styles.small}`} onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function AddressBook({ addresses, states, max }: { addresses: BookAddress[]; states: string[]; max: number }) {
  const [editing, setEditing] = useState<BookAddress | 'new' | null>(null);
  const done = () => setEditing(null);

  return (
    <>
      {editing && <AddressForm key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? null : editing} states={states} onDone={done} />}
      {!editing && (
        <div className={styles.actions} style={{ marginBottom: 16 }}>
          <button type="button" className="btn btn--solid" onClick={() => setEditing('new')} disabled={addresses.length >= max}>
            + Add an address
          </button>
          {addresses.length >= max && <span className={styles.hint}>You can save up to {max} addresses.</span>}
        </div>
      )}
      {addresses.length === 0 ? (
        !editing && <p className={styles.hint}>No saved addresses yet. Addresses you save at checkout appear here too.</p>
      ) : (
        <div className={styles.addresses}>
          {addresses.map((a) => (
            <div key={a.id} className={styles.address} data-default={a.isDefault}>
              <address>
                {a.isDefault && (
                  <span className={styles.status} style={{ marginBottom: 6 }}>
                    Default
                  </span>
                )}
                <br />
                <b>{a.fullName}</b> · {a.phone}
                <br />
                {[a.line1, a.line2, a.landmark].filter(Boolean).join(', ')}
                <br />
                {a.city}, {a.state} {a.pincode}
              </address>
              <div className={styles.actions}>
                <button type="button" className={styles.link} onClick={() => setEditing(a)}>
                  Edit
                </button>
                {!a.isDefault && (
                  <form action={setDefaultAddressAction}>
                    <input type="hidden" name="id" value={a.id} />
                    <button type="submit" className={styles.link}>
                      Set as default
                    </button>
                  </form>
                )}
                <form
                  action={deleteAddressAction}
                  onSubmit={(e) => {
                    if (!window.confirm('Delete this address?')) e.preventDefault();
                  }}
                >
                  <input type="hidden" name="id" value={a.id} />
                  <button type="submit" className={`${styles.link} ${styles.danger}`}>
                    Delete
                  </button>
                </form>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
