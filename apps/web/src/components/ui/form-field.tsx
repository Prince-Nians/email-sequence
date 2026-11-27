'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useId, useState, type InputHTMLAttributes } from 'react';
import { Input } from './input';
import { Label } from './field';

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  error?: string;
  hint?: string;
}

/** Label, input, hint and error wired together with the right aria attributes. */
export function FormField({ label, error, hint, ...input }: FieldProps) {
  const id = useId();
  const describedBy = [error ? `${id}-err` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className="h-10" {...input} />
      {hint && !error && <p id={`${id}-hint`} className="mt-1.5 text-xs text-ink-3">{hint}</p>}
      {error && <p id={`${id}-err`} className="mt-1.5 text-sm text-danger">{error}</p>}
    </div>
  );
}

export function PasswordField({ label, error, hint, ...input }: FieldProps) {
  const id = useId();
  const [show, setShow] = useState(false);
  const describedBy = [error ? `${id}-err` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input id={id} type={show ? 'text' : 'password'} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className="h-10 pr-10" {...input} />
        <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'}
          className="absolute right-1 top-1 grid size-8 place-items-center rounded-md text-ink-3 transition-colors hover:bg-sunken hover:text-ink">
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {hint && !error && <p id={`${id}-hint`} className="mt-1.5 text-xs text-ink-3">{hint}</p>}
      {error && <p id={`${id}-err`} className="mt-1.5 text-sm text-danger">{error}</p>}
    </div>
  );
}
