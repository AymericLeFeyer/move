// Tâches de fond : synchronisations périodiques et rappel de pesée.
import { getSetting, logSync, setSetting } from './db.ts';
import { TZ } from './config.ts';
import { settings } from './settings.ts';
import { syncUltrahuman } from './ultrahuman.ts';
import { notify, syncPresence } from './homeassistant.ts';
import { status } from './days.ts';
import { localDate, localHour } from '../shared/time.ts';

const quiet = (p: Promise<unknown>) => p.catch(() => { /* déjà journalisé */ });

export async function weightReminder(now = Date.now()): Promise<boolean> {
  const s = settings();
  if (!s.ha_notify_service || !s.ha_url || !s.ha_token || s.weight_reminder_days <= 0) return false;
  const today = localDate(now, TZ);
  if (localHour(now, TZ) < s.reminder_hour || getSetting('reminder_sent') === today) return false;
  const w = status().weight;
  if (!w.due) return false;
  setSetting('reminder_sent', today);
  const msg = w.days_since === null ? 'Tu ne t’es encore jamais pesé dans Move. Monte sur la balance et note ton poids !'
    : `Dernière pesée il y a ${w.days_since} jours (${w.last!.kg} kg). Monte sur la balance et note ton poids dans Move.`;
  try {
    await notify(s.ha_notify_service, '⚖️ Pesée', msg, s);
    logSync('rappel', true, 'Rappel de pesée envoyé');
  } catch (e) { logSync('rappel', false, (e as Error).message); }
  return true;
}

export function startScheduler(): () => void {
  const ring = () => { if (settings().uh_token) quiet(syncUltrahuman()); };
  const presence = () => { const s = settings(); if (s.ha_url && s.ha_token && s.ha_person) quiet(syncPresence()); };
  const reminder = () => quiet(weightReminder());
  const first = setTimeout(() => { ring(); presence(); reminder(); }, 3000);
  const timers = [
    setInterval(ring, 30 * 60_000),
    setInterval(presence, 10 * 60_000),
    setInterval(reminder, 15 * 60_000),
  ];
  return () => { clearTimeout(first); timers.forEach(clearInterval); };
}
