'use client';

import { useActionState } from 'react';
import { login } from '@/app/actions.ts';

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <form action={action} className="login__form">
      <input type="hidden" name="next" value={next} />
      <label className="login__label" htmlFor="password">Password</label>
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
        {pending ? 'Checking...' : 'Sign in'}
      </button>
    </form>
  );
}
