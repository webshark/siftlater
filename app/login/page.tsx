import { Logo } from '@/app/_components/Logo.tsx';
import { LoginForm } from '@/app/_components/LoginForm.tsx';
import { Credit } from '@/app/_components/Credit.tsx';
import { safeNext } from '@/lib/auth.ts';
import { uiText } from '@/lib/session.ts';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const raw = (await searchParams).next;
  const next = safeNext(Array.isArray(raw) ? raw[0] : raw);
  const t = await uiText();
  return (
    <main className="login">
      <div className="login__card">
        <div className="brand">
          <Logo size={34} />
          <span className="brand__name">Sift<span>Later</span></span>
        </div>
        <p className="login__hint">{t.login.hint}</p>
        <LoginForm next={next} />
      </div>
      <Credit />
    </main>
  );
}
