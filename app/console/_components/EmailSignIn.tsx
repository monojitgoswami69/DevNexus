import { useState, type FormEvent } from 'react';
import { signIn } from 'next-auth/react';
import { PASSWORD_PROVIDER_ID } from '@/lib/authProviders';
import { errorText } from '@/lib/wire';

export function EmailSignIn() {
  const [registering, setRegistering] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const credentials = { email: String(data.get('email')), password: String(data.get('password')) };
    setPending(true);
    setError('');
    try {
      if (registering) {
        const response = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(credentials),
        });
        if (!response.ok) {
          setError(errorText(await response.json().catch(() => null), 'Unable to register.'));
          return;
        }
        setRegistering(false);
      }
      const result = await signIn(PASSWORD_PROVIDER_ID, { ...credentials, redirect: false });
      if (!result?.ok || result.error) setError('Unable to sign in with that email and password.');
    } catch {
      setError('Sign-in is unavailable right now. Try again.');
    } finally {
      setPending(false);
    }
  }

  const fieldStyle = 'w-full rounded-lg border-2 border-black bg-white px-3 py-2 text-black shadow-neo-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';
  return (
    <form method="post" onSubmit={submit} className="grid w-full max-w-sm gap-3 text-left">
      <label className="grid gap-1 text-sm font-bold">
        Email
        <input className={fieldStyle} name="email" type="email" autoComplete="email" maxLength={254} required disabled={pending} />
      </label>
      <label className="grid gap-1 text-sm font-bold">
        Password
        <input
          className={fieldStyle}
          name="password"
          type="password"
          autoComplete={registering ? 'new-password' : 'current-password'}
          minLength={12}
          maxLength={1024}
          required
          disabled={pending}
        />
      </label>
      {registering && <p className="text-xs">Use at least 12 characters.</p>}
      {error && <p role="alert" className="text-sm font-bold text-red-700 dark:text-red-300">{error}</p>}
      <button type="submit" disabled={pending} className="rounded-xl border-2 border-black bg-[#FFE600] px-4 py-2.5 font-black text-black shadow-neo-sm disabled:opacity-60">
        {pending ? 'Please wait…' : registering ? 'Create account' : 'Sign in with email'}
      </button>
      <button type="button" disabled={pending} onClick={() => { setRegistering(!registering); setError(''); }} className="justify-self-center text-sm font-bold underline">
        {registering ? 'Already have an account? Sign in' : 'Create an email account'}
      </button>
    </form>
  );
}
