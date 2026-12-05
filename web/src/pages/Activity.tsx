// Activité : pas, indice de mouvement, minutes actives, inactivité, profil horaire.
import { useMemo } from 'react';
import { useDays, useStatus } from '@/lib/api';
import { PageHeader, Panel, PeriodPicker, Stat, SetupHint, usePeriod, rangeFor, COLORS } from '@/components/ui';
import { Bars, Lines } from '@/components/charts';
import { fmt, formatDuration } from '@/lib/format';
import { avgOf, series, streaks } from '@/lib/derive';
import { rolling } from '@shared/stats';

export function ActivityPage() {
  const { data: status } = useStatus();
  const [period, setPeriod] = usePeriod('activity', 30);
  const { from, to } = rangeFor(status?.today, period);
  const { data: days = [] } = useDays(from, to);
  const ring = days.filter((d) => d.has_ring);
  const goal = status?.profile.steps_goal ?? 7000;
  const complete = ring.filter((d) => d.date !== status?.today);
  const reached = complete.filter((d) => (d.steps ?? 0) >= goal).length;
  const streak = streaks(complete, (d) => (d.steps === null || d.steps === undefined ? null : d.steps >= goal));

  const hourly = useMemo(() => {
    const sums = new Array(24).fill(0);
    let n = 0;
    for (const d of complete) if (d.steps_hourly) { n++; d.steps_hourly.forEach((v, h) => (sums[h] += v)); }
    return n ? sums.map((s) => s / n) : null;
  }, [complete]);
  const dates = days.map((d) => d.date);
  const steps = series(days, 'steps');

  return (
    <div className="space-y-4">
      <PageHeader kicker="Module" title="Activité" right={<PeriodPicker value={period} onChange={setPeriod} />} />
      <SetupHint status={status} need={['ring']} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Moyenne de pas" value={fmt(avgOf(complete, 'steps'))} color={COLORS.activity} sub={`objectif ${fmt(goal)}`} />
        <Stat label="Objectif atteint" value={complete.length ? `${reached}/${complete.length}` : '—'} unit="jours" color={COLORS.activity} sub={`meilleure série : ${streak.best} j`} />
        <Stat label="Minutes actives / j" value={fmt(avgOf(complete, 'active_minutes'))} color={COLORS.activity} sub="recommandé : ~21 min (150/sem.)" />
        <Stat label="Inactivité / j" value={formatDuration(avgOf(complete, 'inactive_minutes'))} color={COLORS.activity} />
      </div>

      <Panel title="Pas par jour" accent={COLORS.activity}>
        <Bars data={days.map((d) => ({ date: d.date, value: d.steps ?? null }))} color="var(--activity)" goal={goal} format={(v) => fmt(v)} height={220} />
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Indice de mouvement" accent={COLORS.activity}>
          <Lines dates={dates} height={200} format={(v) => fmt(v)} domain={[0, 100]} series={[
            { key: 'm', label: 'Indice de mouvement', color: 'var(--activity)', values: series(days, 'movement_index') },
            { key: 'r', label: 'Moyenne 7 j', color: 'var(--activity)', values: rolling(series(days, 'movement_index'), 7), dashed: true },
          ]} />
        </Panel>
        <Panel title="Profil horaire moyen (pas / heure)" accent={COLORS.activity}>
          {hourly ? (
            <Bars data={hourly.map((v, h) => ({ date: String(h), value: v }))} xLabel={(h) => `${h}h`} tipLabel={(h) => `${h}h – ${Number(h) + 1}h`}
              color="var(--activity)" height={200} format={(v) => fmt(v)} />
          ) : <div className="text-sm text-muted">Pas encore de données.</div>}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Minutes actives" accent={COLORS.activity}>
          <Bars data={days.map((d) => ({ date: d.date, value: d.active_minutes ?? null }))} color="var(--activity)" goal={21} goalLabel="21 min" format={(v) => fmt(v)} />
        </Panel>
        <Panel title="Pas : tendance (moyenne 7 jours)" accent={COLORS.activity}>
          <Lines dates={dates} format={(v) => fmt(v)} series={[
            { key: 's', label: 'Pas', color: 'var(--activity)', values: steps },
            { key: 'r', label: 'Moyenne 7 j', color: 'var(--hud)', values: rolling(steps, 7) },
          ]} />
        </Panel>
      </div>
    </div>
  );
}
