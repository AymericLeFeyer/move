// Appels à l'API : JSON, erreurs lisibles, retour à l'écran de connexion si la session a expiré.
import { useQuery } from '@tanstack/react-query';
import type { Day } from '@shared/metrics';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export const AUTH_LOST = 'move:auth-lost';

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const isJson = r.headers.get('content-type')?.includes('json');
  const j = isJson ? await r.json().catch(() => ({})) : await r.text();
  if (r.status === 401 && path !== '/api/login') window.dispatchEvent(new Event(AUTH_LOST));
  if (!r.ok) throw new ApiError(r.status, (j as { error?: string }).error || `Erreur ${r.status}`);
  return j as T;
}

export interface Weight { id: number; date: string; kg: number; note: string }
export interface SyncLog { at: number; source: string; ok: number; message: string }
export interface Status {
  today: string;
  first_date: string;
  tz: string;
  home_state: string | null;
  weight: { last: Weight | null; days_since: number | null; reminder_days: number; due: boolean };
  profile: { height_cm: number | null; steps_goal: number; outside_goal_min: number; weight_goal_kg: number | null; birth_year: number | null };
  sync: { ultrahuman: SyncLog | null; home_assistant: SyncLog | null };
  logs: SyncLog[];
}
export interface Settings {
  uh_token: string; ha_url: string; ha_token: string; ha_person: string; ha_notify_service: string;
  anthropic_key: string; ai_model: string; ai_effort: string; ai_system_prompt: string; default_system_prompt: string;
  height_cm: number | null; birth_year: number | null; sex: string;
  steps_goal: number; outside_goal_min: number; weight_goal_kg: number | null;
  weight_reminder_days: number; reminder_hour: number; presence_min_outing: number; presence_merge_gap: number;
  locked: string[];
  configured: { ultrahuman: boolean; home_assistant: boolean; claude: boolean };
}

export const useStatus = () => useQuery({ queryKey: ['status'], queryFn: () => api<Status>('/api/status'), refetchInterval: 60_000 });
export const useDays = (from: string | undefined, to: string | undefined) =>
  useQuery({ queryKey: ['days', from, to], queryFn: () => api<Day[]>(`/api/days?from=${from}&to=${to}`), enabled: !!from && !!to, refetchInterval: 5 * 60_000 });
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => api<Settings>('/api/settings') });
export const useWeights = () => useQuery({ queryKey: ['weights'], queryFn: () => api<Weight[]>('/api/weights') });
