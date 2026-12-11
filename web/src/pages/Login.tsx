import { useEffect, useState } from 'react';
import { api, explain, tokens, type Role } from '../api.ts';

export function Login({ role, onDone }: { role: Role; onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [msg, setMsg] = useState('');
  const [password, setPassword] = useState('');
  const [needPassword, setNeedPassword] = useState(false);
  useEffect(() => { if (role === 'admin') api('/auth/config').then((c) => setNeedPassword(c.adminPasswordRequired), () => {}); }, [role]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const r = mode === 'login'
        ? await api('/auth/login', { method: 'POST', body: { email, password: password || undefined } })
        : await api('/auth/signup', { method: 'POST', body: { email, name, role } });
      if (r.user.role !== role) return setMsg(`That account is not a ${role} account.`);
      tokens.set(role, r.token);
      onDone();
    } catch (err) { setMsg(explain(err)); }
  }

  return (
    <form className="card narrow" onSubmit={submit} data-testid={`${role}-login`}>
      <p className="eyebrow">{role === 'admin' ? 'Staff only' : 'Solo Market for sellers'}</p>
      <h1 className="display-sm">{role === 'admin' ? 'Admin sign in' : mode === 'login' ? 'Seller sign in' : 'Open your shop'}</h1>
      <p className="muted small">{role === 'admin' && needPassword ? 'Staff sign-in.' : 'Demo sign-in: email only, no password.'}{role === 'seller' && mode === 'login' && <> Try <code>seller1@market.test</code>.</>}{role === 'admin' && !needPassword && <> Use <code>admin@market.test</code>.</>}</p>
      <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} data-testid="login-email" /></label>
      {role === 'admin' && needPassword && (
        <label>Password<input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} data-testid="login-password" /></label>
      )}
      {mode === 'signup' && <label>Your name<input value={name} onChange={(e) => setName(e.target.value)} data-testid="login-name" /></label>}
      <button data-testid="login-submit">{mode === 'login' ? 'Sign in' : 'Create account'}</button>
      {role === 'seller' && (
        <button type="button" className="link" data-testid="toggle-signup" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
          {mode === 'login' ? 'New seller? Create an account' : 'Already selling? Sign in'}
        </button>
      )}
      {msg && <p className="error" data-testid="error">{msg}</p>}
    </form>
  );
}
