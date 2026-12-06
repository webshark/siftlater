'use client';

import { useActionState } from 'react';
import { login } from '@/app/actions.ts';
import { useText } from './Lang.tsx';

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(login, undefined);
  const t = useText().login;
  return (
    <form action={action} className="login__form">
      <input type="hidden" name="next" value={next} />
      <label className="login__label" htmlFor="password">{t.password}</label>
      <input
        id="password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        className="field field--tall"
        aria-describedby={state?.error ? 'login-error' : undefined}
        aria-invalid={state?.error ? true : undefined}
      />
      {state?.error && (
        <p id="login-error" role="alert" className="error">
          {state.error}
        </p>
      )}
      <button type="submit" className="btn btn--dark btn--block" disabled={pending}>
        {pending ? t.checking : t.signIn}
      </button>
    </form>
  );
}
