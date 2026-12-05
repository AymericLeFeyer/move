// Sorties : temps passé hors de chez soi (Home Assistant), calendrier, frises horaires, jours de semaine.
import { useMemo } from 'react';
import { useDays, useStatus } from '@/lib/api';
import { PageHeader, Panel, PeriodPicker, Stat, SetupHint, usePeriod, rangeFor, Empty, COLORS } from '@/components/ui';
import { Bars, DayStrip, Heatmap } from '@/components/charts';
import { dayLabel, fmt, formatDuration } from '@/lib/format';
import { avgOf, streaks } from '@/lib/derive';
import { weekday } from '@shared/time';
import { mean } from '@shared/stats';

const WD = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

export function OutingsPage() {
  const { data: status } = useStatus();
  const [period, setPeriod] = usePeriod('outings', 30);
  const { from, to } = rangeFor(status?.today, Math.max(period, 7));
  const { data: days = [] } = useDays(from, to);
  const { data: year = [] } = useDays(rangeFor(status?.today, 182).from, status?.today);
  const known = days.filter((d) => d.outside_min !== null);
  const complete = known.filter((d) => d.date !== status?.today);
  const goal = status?.profile.outside_goal_min || 60;
  const stay = streaks(year.filter((d) => d.date !== status?.today), (d) => (d.outside_min === null ? null : d.outside_min === 0));
  const out = streaks(year.filter((d) => d.date !== status?.today), (d) => (d.outside_min === null ? null : d.outside_min > 0));

  const byWeekday = useMemo(() => WD.map((_, i) => mean(complete.filter((d) => weekday(d.date) === i).map((d) => d.outside_min!)) ), [complete]);
  const firstKnown = year.findIndex((d) => d.outside_min !== null);
  const heat = firstKnown >= 0 ? year.slice(Math.min(firstKnown, Math.max(0, year.length - 84))) : year.slice(-84);

  return (
    <div className="space-y-4">
      <PageHeader kicker="Module" title="Sorties" right={<PeriodPicker value={period} onChange={setPeriod} />} />
      <SetupHint status={status} need={['presence']} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Temps dehors / jour" value={formatDuration(avgOf(complete, 'outside_min'))} color={COLORS.outside} sub={`objectif ${formatDuration(goal)}`} />
        <Stat label="Jours sans sortir" value={complete.length ? `${complete.filter((d) => d.outside_min === 0).length}/${complete.length}` : '—'} color={COLORS.outside}
          sub={complete.length ? `${Math.round((complete.filter((d) => d.outside_min === 0).length / complete.length) * 100)} % des jours` : undefined} />
        <Stat label="Enfermement record" value={stay.best ? `${stay.best} j` : '—'} color={COLORS.outside} sub={stay.current ? `en cours : ${stay.current} j sans sortir` : 'série en cours : 0'} />
        <Stat label="Série de sorties" value={out.current ? `${out.current} j` : '0 j'} color={COLORS.outside} sub={`record : ${out.best} j`} />
      </div>

      <Panel title="Calendrier des sorties (6 mois)" accent={COLORS.outside}>
        <Heatmap cells={heat.map((d) => ({ date: d.date, value: d.outside_min, known: d.outside_min !== null }))} color="var(--outside)" max={goal * 2}
          format={(c) => (c.value ? `${formatDuration(c.value)} dehors` : 'pas sorti')} legend={['pas sorti', `${formatDuration(goal * 2)} +`]} />
      </Panel>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Panel title="Minutes dehors par jour" accent={COLORS.outside}>
          <Bars data={days.map((d) => ({ date: d.date, value: d.outside_min }))} color="var(--outside)" goal={goal} format={(v) => formatDuration(v)} height={220} />
        </Panel>
        <Panel title="Par jour de la semaine" accent={COLORS.outside}>
          <Bars data={byWeekday.map((v, i) => ({ date: String(i), value: v }))} xLabel={(i) => WD[Number(i)]} tipLabel={(i) => `${WD[Number(i)]} (moyenne)`}
            color="var(--outside)" format={(v) => formatDuration(v)} height={220} />
        </Panel>
      </div>

      <Panel title="Frise des journées" accent={COLORS.outside} right={<span className="flex items-center gap-3 text-[11px] text-muted">
        <span className="flex items-center gap-1"><span className="inline-block h-2 w-3 rounded-sm bg-outside" />dehors</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2 w-3 rounded-sm bg-sleep/40" />sommeil</span></span>}>
        {known.length ? (
          <div className="space-y-1.5">
            {[...days].reverse().slice(0, 45).map((d) => {
              const sleep: { start: number; end: number }[] = [];
              if (d.wake_hour !== null) sleep.push({ start: 0, end: d.wake_hour });
              const next = days.find((x) => x.date > d.date);
              if (next?.bedtime_hour !== null && next?.bedtime_hour !== undefined && next.bedtime_hour < 24) sleep.push({ start: next.bedtime_hour, end: 24 });
              return (
                <div key={d.date} className="grid grid-cols-[88px_1fr_64px] items-center gap-3">
                  <span className="num text-[11px] capitalize text-muted">{dayLabel(d.date)}</span>
                  {d.outside_min === null ? <div className="h-3.5 rounded-sm border border-dashed border-line-soft" /> : <DayStrip segments={d.segments} sleep={sleep} />}
                  <span className="num text-right text-[11px]">{d.outside_min === null ? '—' : d.outside_min ? formatDuration(d.outside_min) : <span className="text-faint">0</span>}</span>
                </div>
              );
            })}
            <div className="grid grid-cols-[88px_1fr_64px] gap-3"><span /><DayStrip segments={[]} height={0} hours /><span /></div>
          </div>
        ) : <Empty>Aucune donnée de présence sur cette période.</Empty>}
      </Panel>
      <p className="text-xs text-faint">Sorties de moins de quelques minutes ignorées et retours éclair fusionnés (réglable). Données de position du téléphone via Home Assistant : {fmt(known.length)} jours couverts sur la période.</p>
    </div>
  );
}
