const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000';

export default function App() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <section className="mx-auto flex min-h-screen max-w-5xl items-center px-6 py-16">
        <div className="w-full rounded-3xl border border-white/10 bg-white/5 p-8 shadow-2xl shadow-cyan-950/30 backdrop-blur">
          <p className="text-sm uppercase tracking-[0.35em] text-cyan-300">Foundation ready</p>
          <h1 className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">
            Fitness Management Platform
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-slate-300">
            Multi-tenant web application foundation for fitness businesses. Frontend, backend,
            environment setup, linting, formatting, and MySQL connection scaffolding are ready.
          </p>

          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5">
              <p className="text-sm text-slate-400">Frontend</p>
              <p className="mt-2 text-lg font-semibold">React + Vite + TypeScript + Tailwind</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5">
              <p className="text-sm text-slate-400">Backend</p>
              <p className="mt-2 text-lg font-semibold">Node.js + Express + TypeScript + MySQL</p>
            </div>
          </div>

          <div className="mt-8 rounded-2xl border border-cyan-400/20 bg-cyan-400/10 p-5 text-sm text-cyan-100">
            API base URL: <span className="font-mono">{apiBaseUrl}</span>
          </div>
        </div>
      </section>
    </main>
  );
}
