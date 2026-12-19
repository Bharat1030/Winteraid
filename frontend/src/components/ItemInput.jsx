import { useId } from 'react';
import { itemLabel } from '../format';

export const toSlug = (v) => v.trim().toLowerCase().replace(/\s+/g, '-');
export const validSlug = (v) => /^[a-z][a-z0-9-]{1,29}$/.test(v);

// Free-text item name with suggestions: new categories need no code change.
export default function ItemInput({ value, onChange, options = [], label = 'Item', required = false }) {
  const listId = useId();
  return (
    <label className="field">
      <span>{label}</span>
      <input list={listId} value={value} onChange={(e) => onChange(e.target.value)}
             placeholder="e.g. blanket" required={required} autoComplete="off" maxLength={30} />
      <datalist id={listId}>
        {options.map((t) => <option key={t} value={t}>{itemLabel(t)}</option>)}
      </datalist>
    </label>
  );
}