import { FormEvent, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';

import { ApiError } from './api';
import { useAuth } from './auth';

export default function LoginPage() {
  const { admin, loading, login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!loading && admin) {
    return <Navigate to="/" replace />;
  }

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setMessage('กำลังเข้าสู่ระบบ...');
    try {
      await login(username, password);
      navigate('/', { replace: true });
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10 text-white">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-md space-y-5 rounded-[2rem] border border-white/10 bg-white/5 p-8 shadow-2xl shadow-cyan-950/30"
      >
        <header>
          <p className="text-xs uppercase tracking-[0.35em] text-cyan-300">Dragon Gym</p>
          <h1 className="mt-3 text-3xl font-semibold">เข้าสู่ระบบแอดมิน</h1>
          <p className="mt-2 text-sm text-slate-400">ใช้บัญชีพนักงานเพื่อจัดการสมาชิกและระบบฟิตเนส</p>
        </header>

        <label className="block space-y-2">
          <span className="text-sm text-slate-300">ชื่อผู้ใช้</span>
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            className="w-full rounded-2xl border border-white/10 bg-slate-900 px-4 py-3 outline-none focus:border-cyan-400"
            required
          />
        </label>

        <label className="block space-y-2">
          <span className="text-sm text-slate-300">รหัสผ่าน</span>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            className="w-full rounded-2xl border border-white/10 bg-slate-900 px-4 py-3 outline-none focus:border-cyan-400"
            required
          />
        </label>

        <button
          type="submit"
          disabled={submitting || loading}
          className="w-full rounded-2xl bg-cyan-400 px-5 py-3 font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:opacity-50"
        >
          {submitting ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
        </button>

        <p className="text-center text-sm text-slate-300">{message}</p>
      </form>
    </main>
  );
}
