import { useEffect, useState, type FormEvent } from 'react';
import { Route, Routes } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, AUTH_LOST } from '@/lib/api';
import { Layout } from '@/components/Layout';
import { Dashboard } from '@/pages/Dashboard';
import { ActivityPage } from '@/pages/Activity';
import { OutingsPage } from '@/pages/Outings';
import { SleepPage } from '@/pages/Sleep';
import { WeightPage } from '@/pages/Weight';
import { CorrelationsPage } from '@/pages/Correlations';
import { AnalysisPage } from '@/pages/Analysis';
import { SettingsPage } from '@/pages/Settings';

export function App() {
  const qc = useQueryClient();
  const session = useQuery({ queryKey: ['session'], queryFn: () => api<{ auth_required: boolean; authenticated: boolean }>('/api/session') });
  useEffect(() => {
    const lost = () => qc.invalidateQueries({ queryKey: ['session'] });
    window.addEventListener(AUTH_LOST, lost);
    return () => window.removeEventListener(AUTH_LOST, lost);
  }, [qc]);

  if (session.isLoading) return <div className="flex min-h-dvh items-center justify-center"><span className="label pulse">initialisation…</span></div>;
  if (session.data && !session.data.authenticated) return <Login onDone={() => qc.invalidateQueries()} />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="activite" element={<ActivityPage />} />
        <Route path="sorties" element={<OutingsPage />} />
        <Route path="sommeil" element={<SleepPage />} />
        <Route path="poids" element={<WeightPage />} />
        <Route path="correlations" element={<CorrelationsPage />} />
        <Route path="analyse" element={<AnalysisPage />} />
        <Route path="reglages" element={<SettingsPage />} />
        <Route path="*" element={<div className="label">Page introuvable</div>} />
      </Route>
    </Routes>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await api('/api/login', 'POST', { password: pw }); onDone(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <form onSubmit={submit} className="panel w-full max-w-sm space-y-4 p-6">
        <div className="flex items-center gap-3">
          <img src="/move.svg" alt="" className="h-10 w-10" />
          <div>
            <div className="font-display text-xl font-semibold glow">MOVE</div>
            <div className="label">accès restreint</div>
          </div>
        </div>
        <label className="block space-y-1.5">
          <span className="label">Mot de passe</span>
          <input type="password" autoFocus autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} className="w-full" />
        </label>
        {err && <div className="text-sm text-bad">{err}</div>}
        <button className="btn btn-primary w-full" disabled={busy || !pw}>Entrer</button>
      </form>
    </div>
  );
}
