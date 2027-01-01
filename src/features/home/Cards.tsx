import { router } from 'expo-router';
import { em, Rich } from '@/ui/Rich';
import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { daysBetween, fromKey } from '@/engine/dates';
import { stepsResetOnTheWay } from '@/engine/levels';
import { isEasyDay } from '@/engine/rhythm';
import { fmt, fmtDate, fmtHours, fmtShort, fmtWeekday, roundNice } from '@/engine/format';
import type { Dashboard } from '@/engine/summary';
import { wholeTemp } from '@/engine/units';
import { SHOWN_CHANCE, weatherWord } from '@/engine/weatherWords';
import { weatherIcon } from '@/features/shared/weatherIcon';
import { useApp, useShownWeather, useTempF } from '@/store/app';
import { useTheme } from '@/theme/theme';
import { DIFFICULTIES, type Difficulty } from '@/engine/difficulty';
import { DIFFICULTY_NAMES, DifficultyPill, difficultyColor } from '@/features/shared/Difficulty';
import { QUEST_ICON } from '@/features/shared/quest';
import { Card } from '@/ui/Card';
import { Icon, type IconName } from '@/ui/Icon';
import { useIdleClock } from '@/ui/idle';
import { IconChip } from '@/ui/IconChip';
import { BloomFlower } from '@/ui/skia/BloomFlower';
import { FlowerRow } from '@/ui/skia/FlowerRow';
import { GameNumber } from '@/ui/skia/GameNumber';
import { LevelBadge } from '@/ui/skia/LevelBadge';
import { mixHex } from '@/ui/skia/shapes';
import { Ring } from '@/ui/skia/Ring';
import { T } from '@/ui/T';
import { useT } from '@/i18n';
import { taskText } from '@/i18n/level-text';
import { shadow } from '@/ui/shadow';

/** Header: current level in the gold badge, the goal beneath. Tap for the level table. */
export function HomeHeader({ dash }: { dash: Dashboard }) {
  const { c } = useTheme();
  const { t, tn } = useT();
  const maxed = dash.phase === 'maxed';
  const goalDate = fmtDate(dash.goal.date);
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingTop: 4 }}>
      <View style={{ flexDirection: 'row', gap: 8, alignSelf: 'stretch', justifyContent: 'space-between' }}>
        <Pill icon="calendar-blank" text={`${fmtWeekday(dash.today)}, ${fmtShort(dash.today)}`} />
        <Pill icon="fire" text={dash.streak > 0 ? tn(dash.streak, '{n}-day streak', '{n}-day streak') : t('Start a streak')} tint={c.nectar} />
      </View>
      {/* The badge on the plan's flower, blooming and swaying as on the welcome page: white when the
          plan is easy, then yellow, red, and blue for the hardest. */}
      <View style={{ width: BLOOM, height: BLOOM_H, alignItems: 'center', justifyContent: 'center' }}>
        {dash.difficulty ? (
          <View pointerEvents="none" style={{ position: 'absolute', top: (BLOOM_H - BLOOM) / 2, left: 0 }}>
            <BloomFlower key={dash.difficulty.level} size={BLOOM} color={difficultyColor(c, dash.difficulty.level)} delay={250} edge />
          </View>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={t('Level {level}. Open the level table.', { level: dash.current.level })} onPress={() => router.push('/levels')} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.95 : 1 }] })}>
          <LevelBadge level={dash.current.level} size={118} />
        </Pressable>
      </View>
      <View
        accessible
        accessibilityLabel={maxed ? undefined : t('Goal: level {level} by {date}', { level: dash.goal.level, date: goalDate })}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.card, borderRadius: 999, paddingLeft: maxed ? 18 : 8, paddingRight: 18, paddingVertical: 6, ...shadow(`0px 4px 14px 0px ${c.shadow}`) }}
      >
        {/* The level you're going for, in its own badge, and when by. */}
        {maxed ? null : <LevelBadge level={dash.goal.level} size={38} />}
        <T v="h3" color={c.leafDeep}>
          {maxed ? t('Level {level}. The very top.', { level: dash.current.level }) : t('Goal by {date}', { date: goalDate })}
        </T>
      </View>
    </View>
  );
}

/** The plan's flower behind Home's badge: its petals show all round it, clear of the pills and the goal. */
const BLOOM = 210;
const BLOOM_H = 172;

function Pill({ icon, text, tint }: { icon: IconName; text: string; tint?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.card, borderRadius: 999, paddingHorizontal: 14, minHeight: 40, ...shadow(`0px 4px 12px 0px ${c.shadow}`) }}>
      <Icon name={icon} size={18} color={tint ?? c.leafDeep} />
      {/* One line, held together: at some screen zoom and text sizes Android drew the pill's text a
          hair wider than it measured, and its last word ("15" of "Tue, Dec 15") went missing. */}
      <T v="smallBold" numberOfLines={1}>
        {text.replace(/ /g, '\u00a0')}
      </T>
    </View>
  );
}

/** Steps and flowers into the current level. */
export function RingsCard({ dash }: { dash: Dashboard }) {
  const { c } = useTheme();
  const { t } = useT();
  const { steps, flowers } = dash.rings;
  const hitSteps = !!dash.todayEntry && dash.todayGoal.steps > 0 && dash.todayEntry.steps >= dash.todayGoal.steps;
  const hitFlowers = !!dash.todayEntry && dash.todayGoal.flowersIfRiding > 0 && dash.todayEntry.flowers >= dash.todayGoal.flowersIfRiding;
  const next = dash.current.level + 1;
  const one = (kind: 'steps' | 'flowers', d: typeof steps, colors: [string, string], hit: boolean, icon: IconName) => {
    const label = kind === 'steps' ? t('Steps') : t('Flowers');
    const pct = Math.floor(d.fraction * 100);
    const done = d.need === 0 || d.remaining === 0;
    return (
      <View style={{ flex: 1, alignItems: 'center', gap: 8 }}>
        <Ring
          fraction={d.fraction}
          size={142}
          thickness={16}
          colors={colors}
          celebrate={hit}
          accessibilityLabel={d.need === 0 ? (kind === 'steps' ? t('No steps needed for level {level}', { level: next }) : t('No flowers needed for level {level}', { level: next })) : t('{what}: {pct} percent, {n} to go', { what: label, pct, n: fmt(d.remaining) })}
        >
          <Icon name={icon} size={18} color={colors[0]} />
          <GameNumber value={pct} size={34} format={(n) => `${n}%`} outline={false} fill={c.leafDeep} />
        </Ring>
        <T v="smallBold" center>
          {d.need === 0 ? (kind === 'steps' ? t('No steps needed') : t('No flowers needed')) : done ? (kind === 'steps' ? t('Steps done!') : t('Flowers done!')) : t('{n} to go', { n: fmt(d.remaining) })}
        </T>
        <T v="caption" soft center>
          {d.need === 0 ? ' ' : kind === 'steps' ? t('of {n} steps', { n: fmt(d.need) }) : t('of {n} flowers', { n: fmt(d.need) })}
        </T>
      </View>
    );
  };
  return (
    <Card>
      <T v="h3" style={{ marginBottom: 12 }}>
        {t('Toward Level {level}', { level: next })}
      </T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {one('steps', steps, [c.leaf, c.teal], hitSteps, 'shoe-print')}
        {one('flowers', flowers, [c.petalRed, c.petalYellow], hitFlowers, 'flower')}
      </View>
      {dash.quest ? <QuestRow quest={dash.quest} /> : null}
    </Card>
  );
}

/** The level's quest (mushrooms, expeditions, ...): how far along, once the log has a count. */
function QuestRow({ quest }: { quest: NonNullable<Dashboard['quest']> }) {
  const { c } = useTheme();
  const { t } = useT();
  const fraction = quest.toGo == null ? null : Math.max(0, Math.min(1, (quest.count - quest.toGo) / Math.max(1, quest.count)));
  return (
    <View style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.canvasDeep, borderRadius: 18, padding: 12 }}>
      <IconChip name={QUEST_ICON[quest.kind]} />
      <View style={{ flex: 1, gap: 6 }}>
        <T v="smallBold">{taskText(quest.task)}</T>
        {fraction != null ? (
          <View style={{ height: 8, borderRadius: 4, backgroundColor: c.card, overflow: 'hidden' }}>
            <View style={{ width: `${fraction * 100}%`, height: '100%', borderRadius: 4, backgroundColor: c.leaf }} />
          </View>
        ) : null}
      </View>
      {quest.toGo === 0 ? (
        <Icon name="check-circle" size={26} color={c.leaf} />
      ) : quest.toGo != null ? (
        <T v="smallBold" color={c.leafDeep}>
          {t('{n} to go', { n: fmt(quest.toGo) })}
        </T>
      ) : null}
    </View>
  );
}

/** The verdict. */
export function PaceCard({ dash }: { dash: Dashboard }) {
  const { c, reduceMotion } = useTheme();
  const { t, tn } = useT();
  const st = dash.standing;
  const behind = dash.phase === 'active' && st.verdict === 'behind';
  // A continuous 0-1 clock while behind; the card breathes on a sine of it, so the loop is seamless
  // (moving on a few times less often than the screen redraws, and only while Home is in view).
  const breathe = useIdleClock(4400, { on: behind });
  const amp = useSharedValue(0);
  useEffect(() => {
    amp.value = withTiming(behind && !reduceMotion ? 1 : 0, { duration: 300 });
  }, [behind, reduceMotion, amp]);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.01 * amp.value * (1 - Math.cos(breathe.value * Math.PI * 2)) }] }));

  let icon: IconName = 'check-circle';
  let tone = c.leaf;
  let headline = t('Right on track.');
  let sub: string | null = null;
  const s = roundNice(dash.pace.stepsPerDay);
  const f = roundNice(dash.pace.flowersPerRideDay);
  if (dash.phase === 'goalReached') {
    icon = 'trophy';
    tone = c.nectar;
    const early = Math.max(0, daysBetween(dash.today, dash.goal.date));
    headline = t('You reached Level {level}!', { level: dash.current.level });
    sub = early > 0 ? tn(early, '{n} day before your goal date.', '{n} days before your goal date.') : null;
  } else if (dash.phase === 'maxed') {
    icon = 'crown';
    tone = c.nectar;
    headline = t('Level {level}. You finished the game.', { level: dash.current.level });
    sub = tn(dash.replay.days.length, '{n} day logged. Every step counted.', '{n} days logged. Every step counted.', { n: fmt(dash.replay.days.length) });
  } else if (dash.phase === 'datePassed') {
    icon = 'calendar-alert';
    tone = c.alert;
    headline = t('Your goal date has passed.');
    sub = t("You're at Level {level}.", { level: dash.current.level });
  } else if (dash.plan.status === 'noRideDays') {
    icon = 'weather-cloudy-alert';
    tone = c.alert;
    headline = t('No riding days left before the goal.');
    sub = t('Every month is set to 0% rideable. Adjust your months in Settings.');
  } else if (st.verdict === 'ahead') {
    icon = 'sprout';
    headline = tn(st.displayDays, "You're {n} day ahead. Blooming beautifully.", "You're {n} days ahead. Blooming beautifully.");
  } else if (st.verdict === 'behind') {
    icon = 'weather-partly-cloudy';
    tone = c.alert;
    headline = tn(st.displayDays, "You're {n} day behind.", "You're {n} days behind.");
    sub = t('{n} steps a day would catch you up.', { n: fmt(s) });
  } else if (dash.replay.days.length === 0) {
    icon = 'seed';
    headline = t('All planted and ready.');
    sub = t("Log your first day tonight to see how you're doing.");
  }
  const active = dash.phase === 'active' && dash.plan.status === 'ok';
  const note = [
    dash.pace.scale > 1.02
      ? stepsResetOnTheWay(dash.req, dash.current.level, dash.goal.level)
        ? t('Includes about {pct}% extra, because unused steps and flowers reset at each level-up.', { pct: Math.round((dash.pace.scale - 1) * 100) })
        : t('Includes about {pct}% extra, because unused flowers reset at each level-up.', { pct: Math.round((dash.pace.scale - 1) * 100) })
      : null,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <Animated.View style={anim}>
      <Card variant="panel">
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <IconChip name={icon} size="lg" bg={tone} fg="#FFFFFF" />
          <View style={{ flex: 1 }}>
            <T v="h2" color={c.onPanel} accessibilityRole="header">
              {headline}
            </T>
            {sub ? (
              <T v="small" color={c.onPanelSoft}>
                {sub}
              </T>
            ) : null}
          </View>
        </View>
        {active ? (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
            <Big value={s} label={t('steps a day')} />
            <Big value={f} label={dash.rates.bikes ? t('flowers per riding day') : t('flowers a day')} />
          </View>
        ) : null}
        {active && dash.difficulty ? (
          <View style={{ marginTop: 10 }}>
            <DifficultyPill d={dash.difficulty} onPanel wide />
            {/* The grade moves with how the days go: harder behind, easier ahead. */}
            {dash.difficultyShift ? (
              <T v="caption" color={c.onPanelSoft} style={{ marginTop: 6 }}>
                {dash.difficultyShift.way === 'harder'
                  ? t('It started as a {plan}. Falling behind made the days left busier.', { plan: t(DIFFICULTY_NAMES[dash.difficultyShift.from.level]) })
                  : t('It started as a {plan}. Being ahead made the days left lighter.', { plan: t(DIFFICULTY_NAMES[dash.difficultyShift.from.level]) })}
              </T>
            ) : null}
          </View>
        ) : null}
        {active && note ? (
          <T v="caption" color={c.onPanelSoft} style={{ marginTop: 10 }}>
            {note}
          </T>
        ) : null}
      </Card>
    </Animated.View>
  );
}

function Big({ value, label }: { value: number; label: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.panelTrack, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 12 }}>
      <GameNumber value={value} size={value >= 100000 ? 32 : 40} />
      <T v="smallBold" color={c.onPanelSoft}>
        {label}
      </T>
    </View>
  );
}

/** How much movement today's targets imply. */
/** Whether each Home card has anything to show: Home leaves out the rest, so the gaps stay even. */
export const showsWeekCard = (dash: Dashboard) => dash.week.length > 0;
export const showsTimeCard = (dash: Dashboard) => dash.phase === 'active' && dash.plan.status === 'ok';
export const showsMilestoneCard = (dash: Dashboard) => dash.phase === 'active' && (dash.replay.readyToLevel || (!!dash.nextMilestone && dash.plan.status === 'ok'));

export function TimeCard({ dash }: { dash: Dashboard }) {
  const { c } = useTheme();
  const { t } = useT();
  if (dash.phase !== 'active' || dash.plan.status !== 'ok') return null;
  const tc = dash.time;
  const today = dash.target.isToday;
  const walk = tc.walkHours > 0.01 ? (tc.walkWhere === 'indoor' ? t('{time} walking indoors', { time: em(fmtHours(tc.walkHours)) }) : t('{time} walking outside', { time: em(fmtHours(tc.walkHours)) })) : null;
  // A ride plants flowers but earns no steps, so the walking is the same either way.
  const ride =
    tc.bikeHours > 0.01
      ? walk
        ? t('About {bike} biking for the flowers, plus {walk} for the steps.', { bike: em(fmtHours(tc.bikeHours)), walk })
        : t('About {bike} biking for the flowers.', { bike: em(fmtHours(tc.bikeHours)) })
      : walk
        ? t('About {walk}.', { walk })
        : t('Nothing left to do.');
  // On foot (no bike, or not riding): only walking outside plants the flowers, and it counts steps
  // too; whatever steps are still to go after that come on top, indoors with a treadmill.
  const foot = tc.footDay;
  const outside = foot.outside > 0.01 ? t('{time} walking outside', { time: em(fmtHours(foot.outside)) }) : null;
  const onFoot =
    foot.total <= 0.01
      ? t('Nothing left to do.')
      : !outside
        ? t('About {walk}.', { walk: walk ?? em(fmtHours(foot.total)) })
        : foot.moreSteps <= 0.01
          ? t('About {walk}, for the steps and the flowers together.', { walk: outside })
          : tc.walkWhere === 'indoor'
            ? t('About {walk} for the flowers, plus {more} for the steps.', { walk: outside, more: t('{time} walking indoors', { time: em(fmtHours(foot.moreSteps)) }) })
            : t('About {walk} for the flowers, plus {more} more for the steps.', { walk: outside, more: em(fmtHours(foot.moreSteps)) });
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <IconChip name="clock" />
        <T v="h3">{today ? t('Time It Takes Today') : t('Time It Takes Tomorrow')}</T>
      </View>
      {dash.rates.bikes ? (
        <>
          <Row icon="bike" title={today ? t('If You Ride Today') : t('If You Ride Tomorrow')} text={ride} />
          <Row icon={outside || tc.walkWhere === 'outdoor' ? 'pine-tree' : 'walk'} title={t("If You Don't")} text={onFoot} />
        </>
      ) : (
        <Row icon={outside || tc.walkWhere === 'outdoor' ? 'pine-tree' : 'walk'} title={t('On Foot')} text={onFoot} />
      )}
      {tc.implausible ? (
        <View style={{ marginTop: 8, backgroundColor: c.alertPale, borderRadius: 14, padding: 12 }}>
          <T v="small">{t("That's more than 6 hours of moving. A later date would be a lot kinder.")}</T>
        </View>
      ) : null}
    </Card>
  );
}

function Row({ icon, title, text }: { icon: IconName; title: string; text: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 6 }}>
      <IconChip name={icon} size="sm" />
      <View style={{ flex: 1 }}>
        <T v="smallBold">{title}</T>
        <Rich v="small" soft>
          {text}
        </Rich>
      </View>
    </View>
  );
}

/** Consecutive days logged: a row of small flowers. */
export function StreakCard({ dash }: { dash: Dashboard }) {
  const { c } = useTheme();
  const { t, tn } = useT();
  // A day that hit its target wears the plan's own flower; one that fell short, the grade of the day
  // as it went, never the plan's (so the hits stand out), and on an easy plan a faded white.
  const plan = dash.difficulty?.level ?? null;
  const rank = (d: Difficulty) => DIFFICULTIES.indexOf(d);
  const faded = mixHex(c.petalWhite, c.inkSoft, 0.55);
  const flowerOf = (d: Dashboard['recent'][number]): string | null => {
    if (!d.logged) return null;
    if (d.hit && plan) return difficultyColor(c, plan);
    if (!d.did) return faded;
    if (!plan || d.hit == null) return difficultyColor(c, d.did);
    const below = rank(d.did) >= rank(plan) ? DIFFICULTIES[rank(plan) - 1] : d.did;
    return below ? difficultyColor(c, below) : faded;
  };
  const logged = dash.recent.filter((d) => d.logged).length;
  const hits = dash.recent.filter((d) => d.hit).length;
  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <T v="h3">{t('Streak')}</T>
        <T v="smallBold" color={c.leafDeep}>
          {tn(dash.streak, '{n} day', '{n} days')}
        </T>
      </View>
      <FlowerRow
        accessibilityLabel={`${t('Logged {n} of the last {total} days', { n: logged, total: dash.recent.length })} ${t('Hit the target on {n} of them.', { n: hits })}`}
        items={dash.recent.map(flowerOf)}
      />
      {plan && logged > 0 ? (
        <T v="caption" soft style={{ marginTop: 8 }}>
          {t("Flowers in your plan's color are days you hit the target. Other colors show how big the day was.")}
        </T>
      ) : null}
    </Card>
  );
}

const kNum = (n: number) => (n >= 9500 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(Math.round(n / 10) * 10));

/** The week ahead: each day's weather and what the plan asks of it, so a lighter or heavier day makes sense. */
export function WeekCard({ dash }: { dash: Dashboard }) {
  const { c } = useTheme();
  const { t } = useT();
  const bikes = dash.rates.bikes;
  // The weather shown is the latest forecast, the same Skydial shows; the steps and flowers are the plan's.
  const weather = useShownWeather();
  const placed = useApp((s) => !!s.location);
  const hasWeather = !!weather && dash.week.some((d) => weather.day[d.date]);
  const anyRain = dash.week.some((d) => (weather?.day[d.date]?.precipChance ?? 0) >= SHOWN_CHANCE);
  const f = useTempF();
  const rhythm = useApp((s) => s.settings.plan);
  return (
    <Card style={{ gap: 12 }}>
      <T v="h3">{t('The Week Ahead')}</T>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {dash.week.map((d, i) => {
          const w = weather?.day[d.date];
          const why = weather?.why[d.date];
          // What makes it a lighter day is in the alert color: its temperature, or its weather.
          const verdict = why && why.walk === 'good' && bikes ? why.ride : why?.walk;
          const temp = verdict === 'hot' || verdict === 'cold';
          const poor = !!verdict && verdict !== 'good' && verdict !== 'dark' && !temp;
          const chance = Math.round(w?.precipChance ?? 0);
          return (
            <View key={d.date} style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 6, borderRadius: 14, backgroundColor: i === 0 ? c.leafPale : 'transparent' }}>
              <T v="caption" soft={i !== 0} style={i === 0 ? { color: c.leafDeep, fontWeight: '800' } : undefined}>
                {fmtWeekday(d.date)}
              </T>
              {/* An easy day: a leaf, and less asked of it. */}
              {isEasyDay(rhythm, fromKey(d.date)) ? (
                <View style={{ height: 12, justifyContent: 'center' }} accessible accessibilityLabel={t('Easy day')}>
                  <Icon name="leaf" size={12} color={c.leaf} />
                </View>
              ) : (
                <View style={{ height: 12 }} />
              )}
              {hasWeather ? (
                <View accessible accessibilityLabel={w ? weatherWord(w.code, t) : undefined}>
                  <Icon name={weatherIcon(w?.code ?? null)} size={22} color={poor ? c.alert : c.leafDeep} />
                </View>
              ) : null}
              {hasWeather ? (
                <T v="caption" soft={!temp} color={temp ? c.alert : undefined}>
                  {w?.tmax != null ? `${wholeTemp(w.tmax, f)}°` : ' '}
                </T>
              ) : null}
              {/* The chance of rain, from 10% up. */}
              {hasWeather && anyRain ? (
                <T v="caption" color={c.rain} accessibilityLabel={chance >= SHOWN_CHANCE ? t('{n}% chance of rain', { n: chance }) : undefined}>
                  {chance >= SHOWN_CHANCE ? `${chance}%` : ' '}
                </T>
              ) : null}
              {d.logged ? <Icon name="check-circle" size={18} color={c.leaf} /> : null}
              <T v="smallBold" color={c.teal}>
                {kNum(d.steps)}
              </T>
              {d.flowers >= 1 || (bikes && w) ? (
                <T v="caption" color={c.petalRed}>
                  {d.flowers >= 1 ? kNum(d.flowers) : '–'}
                </T>
              ) : null}
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Icon name="shoe-print" size={14} color={c.teal} />
          <T v="caption" soft>
            {t('steps')}
          </T>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Icon name="flower" size={14} color={c.petalRed} />
          <T v="caption" soft>
            {t('flowers')}
          </T>
        </View>
        {/* What the leaf over a day means, when the week has one. */}
        {dash.week.some((d) => isEasyDay(rhythm, fromKey(d.date))) ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Icon name="leaf" size={14} color={c.leaf} />
            <T v="caption" soft>
              {t('easy day')}
            </T>
          </View>
        ) : null}
      </View>
      {hasWeather ? null : placed ? (
        <T v="caption" soft center>
          {t("The weather hasn't come through yet. It shows here as soon as it does.")}
        </T>
      ) : (
        <Pressable accessibilityRole="button" onPress={() => router.push('/location')} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40 }}>
          <Icon name="weather-partly-cloudy" size={18} color={c.leafDeep} />
          <T v="smallBold" color={c.leafDeep}>
            {t('Add where you play to see its weather here')}
          </T>
        </Pressable>
      )}
    </Card>
  );
}

/** "Level 111 in about 12 days." */
export function MilestoneCard({ dash }: { dash: Dashboard }) {
  const { t, tn } = useT();
  if (dash.phase !== 'active') return null;
  const next = dash.current.level + 1;
  let text: string;
  let sub: string | null = null;
  if (dash.replay.readyToLevel) {
    text = t('Level {level} is ready: everything is cleared.', { level: next });
    sub = t("Claim it in the game, then mark it in today's log.");
  } else if (dash.nextMilestone && dash.plan.status === 'ok') {
    const days = Math.max(0, daysBetween(dash.today, dash.nextMilestone.date));
    text = days === 0 ? t('Level {level} could land today.', { level: next }) : tn(days, 'Level {level} in about {n} day.', 'Level {level} in about {n} days.', { level: next });
    sub = t('Around {date}, at the planned pace.', { date: em(fmtDate(dash.nextMilestone.date)) });
  } else return null;
  return (
    <Card>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <IconChip name="flag-variant" size="lg" />
        <View style={{ flex: 1 }}>
          <T v="h3">{text}</T>
          {sub ? (
            <Rich v="small" soft>
              {sub}
            </Rich>
          ) : null}
        </View>
      </View>
    </Card>
  );
}
