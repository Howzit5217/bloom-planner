import * as Haptics from 'expo-haptics';
import { em, Rich } from '@/ui/Rich';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { TextBox } from '@/ui/TextBox';

import { addDaysKey, fromKey, type DayKey } from '@/engine/dates';
import { isEasyDay } from '@/engine/rhythm';
import { fmt, fmtLongDay, roundNice } from '@/engine/format';
import { doneFromToGo, looksLikeLevelUp, missedDay, rebalanceNext, stateBefore, toGoAtDayEnd } from '@/engine/leftLog';
import { stepsStartOver } from '@/engine/levels';
import { questOf } from '@/engine/quest';
import type { Dashboard } from '@/engine/summary';
import type { DayEntry, OutMode } from '@/engine/types';
import type { DayVerdict } from '@/engine/weatherPlan';
import { dropDraft, draftFor, keepDraft } from '@/features/home/dayDrafts';
import { QUEST_ICON, questToGoLabel } from '@/features/shared/quest';
import { ScreenshotButton } from '@/features/shared/ScreenshotButton';
import { deleteQuietly, type ShotSource } from '@/services/pikmin';
import { useApp, useShownWeather } from '@/store/app';
import { useTheme } from '@/theme/theme';
import { font, radius } from '@/theme/tokens';
import { Card } from '@/ui/Card';
import { DateField } from '@/ui/DateField';
import { Icon, type IconName } from '@/ui/Icon';
import { NumberField } from '@/ui/NumberField';
import { PillButton } from '@/ui/PillButton';
import { Segmented } from '@/ui/Segmented';
import { PetalBurst } from '@/ui/skia/PetalBurst';
import { Stepper } from '@/ui/Stepper';
import { Reveal } from '@/ui/Reveal';
import { T } from '@/ui/T';
import { fmtClock } from '@/ui/TimeWheel';
import { Toggle } from '@/ui/Toggle';
import { useT } from '@/i18n';
import { taskText } from '@/i18n/level-text';

/** What keeps a day from being a full riding day. */
const RIDE_ICON: Partial<Record<DayVerdict, IconName>> = { hot: 'thermometer-high', cold: 'snowflake', wind: 'weather-windy', snow: 'weather-snowy', storm: 'weather-lightning-rainy', wet: 'weather-pouring', rain: 'weather-rainy' };

interface Props {
  dash: Dashboard;
  /** Open the editor with "I levelled up" switched on (from the "did you level up?" prompt). */
  levelUpRequest: number;
}

/** The primary interaction: log today (or fill in a missed day). */
export function TodayCard({ dash, levelUpRequest }: Props) {
  const [day, setDay] = useState<DayKey | null>(null);
  const date = day ?? dash.today;
  // A fresh editor for each day, filled from that day's entry.
  return <DayCard key={date} dash={dash} date={date} levelUpRequest={day ? 0 : levelUpRequest} onPickDay={(k) => setDay(k === dash.today ? null : k)} />;
}

/**
 * The log for one earlier day on its own, for the sheet that asks for a missed day: the same as the
 * card's (a screenshot or the numbers), without the card round it or the way to other days.
 */
export function DayLog({ dash, date, onSaved }: { dash: Dashboard; date: DayKey; onSaved?: () => void }) {
  return <DayCard dash={dash} date={date} levelUpRequest={0} onPickDay={() => {}} bare onSaved={onSaved} />;
}

function DayCard({ dash, date, levelUpRequest, onPickDay, bare, onSaved }: Props & { date: DayKey; onPickDay: (k: DayKey) => void; bare?: boolean; onSaved?: () => void }) {
  const { c } = useTheme();
  const { t } = useT();
  const save = useApp((s) => s.saveEntry);
  const profile = useApp((s) => s.profile);
  const updateProfile = useApp((s) => s.updateProfile);
  const entries = useApp((s) => s.entries);
  // The top level the game has right now (130 today; more as they're released).
  const maxLevel = useApp((s) => s.table.maxLevel);
  // What's Left: the numbers come from the game's level-up screen, not a step counter.
  const left = useApp((s) => s.settings.logMode) === 'left';
  const rhythmPrefs = useApp((s) => s.settings.plan);
  const deleteShots = useApp((s) => s.settings.deleteShots);
  const isToday = date === dash.today;
  const existing = isToday ? dash.todayEntry : (entries.find((e) => e.date === date) ?? null);
  // Where the log stood before this day, so editing a level-up day keeps the right baseline.
  const { state: before, taskToGo: taskBefore } = profile ? stateBefore(dash.replay, profile, date) : { state: dash.current, taskToGo: null };
  const baseLevel = before.level;

  // Anything typed earlier and not saved yet comes back (on the web a page out of sight lets go of it).
  const [draft] = useState(() => draftFor(date));
  const [editing, setEditing] = useState(!existing || !!draft);
  const [steps, setSteps] = useState<number | null>(draft ? draft.steps : (existing?.steps ?? null));
  const [flowers, setFlowers] = useState<number | null>(draft ? draft.flowers : (existing?.flowers ?? null));
  const [leveled, setLeveled] = useState(draft ? draft.leveled : (existing?.leveledUp ?? false));
  const [newLevel, setNewLevel] = useState(draft ? draft.newLevel : (existing?.newLevel ?? baseLevel + 1));
  const [more, setMore] = useState(false);
  const [minutes, setMinutes] = useState<number | null>(draft ? draft.minutes : (existing?.minutesOut ?? null));
  const [mode, setMode] = useState<OutMode>(draft ? draft.mode : (existing?.outMode ?? 'bike'));
  const [syncSteps, setSyncSteps] = useState<number | null>(draft ? draft.syncSteps : (existing?.gameStepsToGo ?? null));
  const [syncFlowers, setSyncFlowers] = useState<number | null>(draft ? draft.syncFlowers : (existing?.gameFlowersToGo ?? null));
  const [questLeft, setQuestLeft] = useState<number | null>(draft ? draft.questLeft : (existing?.gameTaskToGo ?? null));
  const [note, setNote] = useState(draft ? draft.note : (existing?.note ?? ''));
  // The screenshot the numbers were read from: once the day is logged it can go (Settings, Daily Log).
  const [shot, setShot] = useState<ShotSource | null>(draft?.shot ?? null);
  const [shotGone, setShotGone] = useState<boolean | null>(null);
  // Logging an earlier day from the game's numbers now: once today's walking is in them, today's
  // steps and flowers so far are taken back out, so they count for today alone.
  const [outToday, setOutToday] = useState(false);
  const [todaySteps, setTodaySteps] = useState<number | null>(null);
  const [todayFlowers, setTodayFlowers] = useState<number | null>(null);
  // While the log is open, what's in it is kept as the day's draft.
  useEffect(() => {
    if (editing) keepDraft(date, { steps, flowers, leveled, newLevel, minutes, mode, syncSteps, syncFlowers, questLeft, note, shot });
  }, [editing, date, steps, flowers, leveled, newLevel, minutes, mode, syncSteps, syncFlowers, questLeft, note, shot]);
  const [askLevelUp, setAskLevelUp] = useState(false);
  const [burst, setBurst] = useState(0);
  // Where the burst comes from: the log button's middle and upper part (bx, by) in the form, and the form's top (fy).
  const [at, setAt] = useState({ fy: 0, bx: 0, by: 0 });

  // 'Yes, leveled up' from the Home prompt: open the editor with the toggle on.
  const [seenRequest, setSeenRequest] = useState(levelUpRequest);
  if (levelUpRequest !== seenRequest) {
    setSeenRequest(levelUpRequest);
    if (levelUpRequest > 0) {
      setEditing(true);
      setLeveled(true);
      setNewLevel(baseLevel + 1);
    }
  }

  // The level the numbers to go are for: the next one, or the one after a level-up that day.
  const forLevel = (leveled ? newLevel : baseLevel) + 1;
  const forReq = dash.req(forLevel);
  const quest = questOf(forReq?.task);
  const leftMode = left && !!forReq;
  // This level's steps already cleared: the game shows nothing to go, so ask for the day's steps
  // instead (up to level 100 they pile up toward the next level). A level-up brings steps to go back.
  const stepsToday = leftMode && !leveled && !!forReq && forReq.steps > 0 && before.steps >= forReq.steps;
  // Every box filled (0 is fine); a seedling is a yes/no, so it is never empty.
  const questFilled = !quest || quest.kind === 'seedling' || questLeft != null;
  const canLog = (leftMode ? ((forReq?.steps ?? 0) <= 0 || (stepsToday ? steps != null : syncSteps != null)) && ((forReq?.flowers ?? 0) <= 0 || syncFlowers != null) : steps != null && flowers != null) && questFilled;
  // Numbers to go fit within this level or the next (the game may already be on the next one).
  const maxToGo = (kind: 'steps' | 'flowers') => Math.max(forReq?.[kind] ?? 0, dash.req(forLevel + 1)?.[kind] ?? 0);
  const missed = profile && isToday ? missedDay(entries, profile.startDate, dash.today, addDaysKey) : null;
  // What was still to go at the end of the day being logged: the game's numbers now, plus today's
  // walking where it's already in them.
  const outShown = !isToday && (leftMode || syncSteps != null || syncFlowers != null);
  const backOut = (toGo: number | null, soFar: number | null, kind: 'steps' | 'flowers') => (outShown && outToday ? toGoAtDayEnd(toGo, soFar, maxToGo(kind)) : toGo);
  const stepsToGo = backOut(syncSteps, todaySteps, 'steps');
  const flowersToGo = backOut(syncFlowers, todayFlowers, 'flowers');

  const submit = async (o: { check?: boolean } = {}) => {
    const up = leveled;
    if (!up && o.check !== false && looksLikeLevelUp(before, taskBefore, dash.req, { steps: stepsToday ? null : stepsToGo, flowers: flowersToGo, task: quest ? questLeft : null })) {
      setAskLevelUp(true);
      return;
    }
    const toLevel = up ? newLevel : baseLevel;
    // The setup day's log counts from the start of the day, like a step counter.
    const setupDay = date === profile?.startDate;
    const done = (kind: 'steps' | 'flowers', toGo: number | null, fallback: number) => (toGo == null ? fallback : doneFromToGo(before, toLevel, kind, toGo, dash.req) + (setupDay ? (kind === 'steps' ? profile.setupTodaySteps : profile.setupTodayFlowers) : 0));
    const entry: DayEntry = {
      date,
      steps: leftMode && !stepsToday ? done('steps', stepsToGo, existing?.steps ?? 0) : (steps ?? 0),
      flowers: leftMode ? done('flowers', flowersToGo, existing?.flowers ?? 0) : (flowers ?? 0),
      leveledUp: up,
      newLevel: up ? newLevel : null,
      note: note.trim() ? note.trim() : null,
      minutesOut: minutes,
      outMode: minutes ? mode : null,
      // Numbers to go belong to a next level; at the top level there is none.
      gameStepsToGo: forReq && !stepsToday ? stepsToGo : null,
      gameFlowersToGo: forReq ? flowersToGo : null,
      gameTaskToGo: questOf(dash.req(toLevel + 1)?.task) ? (questLeft ?? (quest?.kind === 'seedling' ? 1 : null)) : null,
    };
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setBurst((b) => b + 1);
    await save(entry);
    // A filled-in day takes its share out of the next logged day's worked-out steps and flowers.
    const next = leftMode && !isToday ? rebalanceNext(entries, entry, existing) : null;
    if (next) await save(next);
    setShot(null);
    setShotGone(null);
    if (shot && deleteShots) void deleteQuietly(shot).then(setShotGone);
    dropDraft(date);
    setAskLevelUp(false);
    setEditing(false);
    setMore(false);
    setOutToday(false);
    onSaved?.();
  };

  const tg = dash.target;
  const cg = dash.custom;
  // Today is one of the week's easy days: said before the target, so the lighter number makes sense.
  const easyToday = isToday && dash.phase === 'active' && isEasyDay(rhythmPrefs, fromKey(dash.today));
  const plainTarget =
    isToday && cg && !cg.reached && !cg.passed && !dash.loggedToday
      ? t("Today's target: {steps} steps · {flowers} flowers", { steps: em(fmt(roundNice(cg.stepsPerDay)), 'steps'), flowers: em(fmt(roundNice(cg.flowersPerDay)), 'flowers') })
      : isToday && tg.isToday && dash.phase === 'active' && dash.plan.status === 'ok'
        ? tg.flowersIfRiding > 0
          ? dash.rates.bikes
            ? t("Today's target: {steps} steps · {flowers} flowers if you ride", { steps: em(fmt(roundNice(tg.steps)), 'steps'), flowers: em(fmt(roundNice(tg.flowersIfRiding)), 'flowers') })
            : t("Today's target: {steps} steps · {flowers} flowers", { steps: em(fmt(roundNice(tg.steps)), 'steps'), flowers: em(fmt(roundNice(tg.flowersIfRiding)), 'flowers') })
          : t("Today's target: {steps} steps", { steps: em(fmt(roundNice(tg.steps)), 'steps') })
        : null;
  const targetLine = plainTarget && easyToday ? `${t('Easy day.')} ${plainTarget}` : plainTarget;
  // The forecast cut today down: say why, so a smaller target makes sense.
  const wt = dash.weather?.today;
  const rideBad = dash.rates.bikes && !!wt && wt.rideShare === 0;
  const ridePart = dash.rates.bikes && !!wt && wt.ride !== 'good' && !rideBad;
  // Rain with enough dry hours round it changes nothing asked: only when it comes is worth saying.
  const rain = useShownWeather()?.day[dash.today]?.hours?.rain ?? null;
  const spell = rain && rain[1] > new Date().getHours() ? rain : null;
  const weatherLine: { icon: IconName; text: string } | null = !wt
    ? null
    : wt.walk === 'severe'
      ? // With indoor walking a fair share of the steps stays; the flowers, planted out of doors, none.
        dash.rates.treadmillAvailable
        ? { icon: 'alert', text: t('Severe weather today. Stay in: the steps can be walked indoors, and the flowers move to better days.') }
        : { icon: 'alert', text: t('Severe weather today. Stay safe: the plan asks for very little, and other days make up the difference.') }
    : wt.walk === 'hot'
      ? { icon: 'thermometer-high', text: t('Too hot for a long walk today, so the plan asks for less.') }
      : wt.walk === 'cold'
        ? { icon: 'snowflake', text: t('Too cold for a long walk today, so the plan asks for less.') }
        : wt.walk === 'rain'
          ? { icon: 'weather-rainy', text: t('Rain is on the way today, so it asks for less walking. The other days make up the difference.') }
          : wt.walk !== 'good'
            ? { icon: 'weather-pouring', text: t('Rough weather today, so the plan asks for less walking.') }
          : rideBad
            ? { icon: RIDE_ICON[wt.ride] ?? 'weather-cloudy', text: t('Not a riding day: the flowers move to better days.') }
            : ridePart
              ? { icon: RIDE_ICON[wt.ride] ?? 'weather-cloudy', text: t('Only part of today is fit for a ride, so the plan asks for fewer flowers. The other days make up the difference.') }
              : spell
                ? { icon: 'weather-rainy', text: t('Rain is likely from about {from} to {to}. Head out before or after it.', { from: fmtClock(spell[0], 0), to: fmtClock(spell[1], 0) }) }
                : null;
  const shownQuest = questOf(dash.req((existing?.leveledUp ? (existing.newLevel ?? baseLevel + 1) : baseLevel) + 1)?.task);
  const questBox = existing?.gameTaskToGo != null && shownQuest && shownQuest.kind !== 'seedling' ? <Logged icon={QUEST_ICON[shownQuest.kind]} value={existing.gameTaskToGo} label={questToGoLabel(shownQuest.kind)} color={c.leafDeep} /> : null;

  const body = (
    <View>
      {bare ? null : (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
          <T v="h2" accessibilityRole="header" style={{ flexShrink: 1 }}>
            {isToday ? t('Today') : fmtLongDay(date)}
          </T>
          {/* Today's date is in the tile at the top already: the card names a day only when it's another one. */}
          {isToday ? null : (
            <Pressable accessibilityRole="button" onPress={() => onPickDay(dash.today)} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 }}>
              <Icon name="arrow-left" size={18} color={c.leafDeep} />
              <T v="smallBold" color={c.leafDeep}>
                {t('Back to Today')}
              </T>
            </Pressable>
          )}
        </View>
      )}
      {!editing && existing ? (
        <View style={{ gap: 12 }}>
          {left && (existing.gameStepsToGo != null || existing.gameFlowersToGo != null || existing.gameTaskToGo != null) ? (
            <View style={{ flexDirection: 'row', gap: 12 }}>
              {existing.gameStepsToGo != null ? <Logged icon="shoe-print" value={existing.gameStepsToGo} label={t('Steps to go')} color={c.teal} /> : <Logged icon="shoe-print" value={existing.steps} label={t('steps')} color={c.teal} />}
              {existing.gameFlowersToGo != null ? <Logged icon="flower" value={existing.gameFlowersToGo} label={t('Flowers to go')} color={c.petalRed} /> : null}
              {questBox}
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Logged icon="shoe-print" value={existing.steps} label={t('steps')} color={c.teal} />
              <Logged icon="flower" value={existing.flowers} label={t('flowers')} color={c.petalRed} />
              {questBox}
            </View>
          )}
          {existing.leveledUp ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon name="party-popper" size={20} color={c.nectar} />
              <T v="bodyBold">{t('Leveled up to {level}', { level: existing.newLevel ?? '' })}</T>
            </View>
          ) : null}
          {shotGone == null ? null : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon name={shotGone ? 'check-circle' : 'alert-circle'} size={18} color={shotGone ? c.leaf : c.alert} />
              <T v="small" soft style={{ flex: 1 }}>
                {shotGone ? t('Screenshot deleted.') : t("The screenshot couldn't be deleted. Delete it in your gallery instead.")}
              </T>
            </View>
          )}
          <PillButton label={isToday ? t('Edit today') : t('Edit this day')} variant="secondary" icon="pencil" size="md" onPress={() => setEditing(true)} />
        </View>
      ) : (
        <View style={{ gap: 14 }} onLayout={(e) => setAt((s) => ({ ...s, fy: e.nativeEvent.layout.y }))}>
          {/* A profile screenshot fills in what's left, and a level-up if the game is past the log. */}
          <ScreenshotButton
            name={profile?.playerName ?? null}
            onName={(n) => void updateProfile({ playerName: n })}
            req={dash.req}
            maxLevel={maxLevel}
            onDeleted={() => setShot(null)}
            onRead={(shot, source) => {
              setShot(source);
              if (shot.level != null && shot.level > baseLevel) {
                setLeveled(true);
                setNewLevel(Math.min(maxLevel, shot.level));
              }
              if (shot.stepsToGo != null && shot.stepsToGo > 0) setSyncSteps(shot.stepsToGo);
              if (shot.flowersToGo != null) setSyncFlowers(shot.flowersToGo);
              if (shot.quest) setQuestLeft(shot.quest.toGo);
              // The daily log keeps these under More, in Match the game.
              if (!left) setMore(true);
            }}
          />
          {!isToday && profile && !bare ? <DateField label={t('Day')} value={date} onChange={onPickDay} minimumDate={fromKey(profile.startDate)} maximumDate={fromKey(dash.today)} /> : null}
          {targetLine ? (
            <Rich v="small" soft>
              {targetLine}
            </Rich>
          ) : null}
          {isToday && weatherLine ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon name={weatherLine.icon} size={18} color={c.leafDeep} />
              <T v="small" soft style={{ flex: 1 }}>
                {weatherLine.text}
              </T>
            </View>
          ) : null}
          {leftMode && forReq ? (
            <>
              <T v="smallBold" soft>
                {t('Toward Level {level}', { level: forLevel })}
              </T>
              {forReq.steps > 0 ? (
                stepsToday ? (
                  <NumberField label={isToday ? t('Steps today') : t('Steps that day')} value={steps} onChange={setSteps} size="xl" />
                ) : (
                  <NumberField label={t('Steps to go')} value={syncSteps} onChange={setSyncSteps} size="xl" max={maxToGo('steps')} />
                )
              ) : null}
              {forReq.flowers > 0 ? <NumberField label={t('Flowers to go')} value={syncFlowers} onChange={setSyncFlowers} size="xl" max={maxToGo('flowers')} /> : null}
            </>
          ) : (
            <>
              <NumberField label={isToday ? t('Steps today') : t('Steps that day')} value={steps} onChange={setSteps} size="xl" />
              <NumberField label={isToday ? t('Flowers today') : t('Flowers that day')} value={flowers} onChange={setFlowers} size="xl" />
            </>
          )}
          {outShown ? (
            <>
              <Toggle label={t('Been Out Today Already')} value={outToday} onChange={setOutToday} hint={outToday ? undefined : t("Turn this on if you've walked or ridden today: the game's numbers then include today.")} />
              <Reveal open={outToday} gap={14}>
                <View style={{ gap: 10 }}>
                  <T v="caption" soft>
                    {t("Put in today's steps and flowers so far, from the game. They're taken back out of its numbers, so they count for today, not this day.")}
                  </T>
                  <NumberField label={t('Steps so far today')} value={todaySteps} onChange={setTodaySteps} size="md" />
                  <NumberField label={t('Flowers so far today')} value={todayFlowers} onChange={setTodayFlowers} size="md" />
                </View>
              </Reveal>
            </>
          ) : null}
          {/* The level's quest (mushrooms, expeditions, ...): the count the game shows still to go. */}
          {forReq && quest?.kind === 'seedling' ? (
            <Toggle label={questToGoLabel('seedling')} hint={taskText(forReq.task)} value={questLeft === 0} onChange={(b) => setQuestLeft(b ? 0 : 1)} />
          ) : forReq && quest ? (
            <NumberField label={questToGoLabel(quest.kind)} hint={taskText(forReq.task)} value={questLeft} onChange={setQuestLeft} size="lg" max={quest.count} />
          ) : null}
          <Toggle label={t('Leveled Up!')} value={leveled} onChange={setLeveled} hint={leveled ? t('The level the game shows now.') : undefined} />
          <Reveal open={leveled} gap={14}>
            <View style={{ gap: 8 }}>
              <Stepper label={t('New level')} value={newLevel} min={Math.min(maxLevel, baseLevel + 1)} max={maxLevel} onChange={setNewLevel} size={56} />
              <T v="caption" soft center>
                {stepsStartOver(dash.req, newLevel) ? t('Flowers start again from zero for the new level, and so do steps.') : t('Flowers start again from zero for the new level.')}
              </T>
            </View>
          </Reveal>
          <Pressable accessibilityRole="button" onPress={() => setMore((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 }}>
            <Icon name={more ? 'chevron-down' : 'chevron-right'} size={22} color={c.leafDeep} />
            <T v="smallBold" color={c.leafDeep}>
              {t('More (optional)')}
            </T>
          </Pressable>
          <Reveal open={more} gap={14}>
            <View style={{ gap: 14 }}>
              <NumberField label={t('Minutes out planting')} value={minutes} onChange={setMinutes} size="md" hint={t('Helps work out your real planting rate.')} max={1440} />
              <Reveal open={!!minutes} gap={14}>
                <Segmented
                  label={t('Mostly')}
                  value={mode}
                  onChange={setMode}
                  options={[
                    { key: 'bike', label: t('Mostly biking') },
                    { key: 'walk', label: t('Mostly walking') },
                  ]}
                />
              </Reveal>
              {/* Matching the game is the whole of the What's Left log; this is for the daily one. */}
              {leftMode ? null : (
                <Card variant="deep" style={{ gap: 10 }}>
                  <T v="smallBold">{t('Match the game')}</T>
                  <T v="caption" soft>
                    {leveled ? t('If your profile shows different numbers to go for Level {level}, enter them here to replace the estimate.', { level: newLevel + 1 }) : t('If your profile shows different numbers to go, enter them here to replace the estimate.')}
                  </T>
                  <NumberField label={t('Steps to go')} value={syncSteps} onChange={setSyncSteps} size="md" />
                  <NumberField label={t('Flowers to go')} value={syncFlowers} onChange={setSyncFlowers} size="md" />
                </Card>
              )}
              <View>
                <T v="label" soft style={{ marginBottom: 6 }}>
                  {t('Note')}
                </T>
                <TextBox
                  accessibilityLabel={t('Note')}
                  value={note}
                  onChangeText={setNote}
                  placeholder={t('Big Flower day, rainy walk…')}
                  placeholderTextColor={c.inkSoft + '99'}
                  multiline
                  maxLength={280}
                  style={{ minHeight: 52, borderRadius: radius.field, backgroundColor: c.canvasDeep, padding: 14, fontFamily: font.body, fontSize: 16, color: c.ink }}
                />
              </View>
            </View>
          </Reveal>
          {askLevelUp && !leveled ? (
            // The numbers to go went up: usually the game has moved on to the next level.
            <Card variant="deep" style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Icon name="party-popper" size={22} color={c.nectar} />
                <T v="bodyBold" style={{ flex: 1 }}>
                  {t('More to go than before. Did you level up?')}
                </T>
              </View>
              <PillButton
                label={t('Yes, leveled up')}
                icon="party-popper"
                size="md"
                onPress={() => {
                  setLeveled(true);
                  setNewLevel(baseLevel + 1);
                  setAskLevelUp(false);
                }}
              />
              <PillButton label={t('No, save as is')} variant="ghost" size="md" onPress={() => void submit({ check: false })} />
            </Card>
          ) : (
            <View onLayout={(e) => setAt((s) => ({ ...s, bx: e.nativeEvent.layout.x + e.nativeEvent.layout.width / 2, by: e.nativeEvent.layout.y + 20 }))}>
              <PillButton label={existing ? t('Save changes') : isToday ? t('Log today') : t('Log this day')} icon="sprout" onPress={() => void submit()} disabled={!canLog} haptic={false} />
            </View>
          )}
          {existing ? (
            <PillButton
              label={t('Cancel')}
              variant="ghost"
              size="sm"
              onPress={() => {
                dropDraft(date);
                setShot(null);
                setEditing(false);
              }}
            />
          ) : null}
        </View>
      )}
      {missed ? (
        <Pressable accessibilityRole="button" onPress={() => onPickDay(missed)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, marginTop: 6 }}>
          <Icon name="calendar-plus" size={20} color={c.leafDeep} />
          <T v="smallBold" color={c.leafDeep}>
            {entries.some((e) => e.date === missed) ? t('Edit an Earlier Day') : t('Fill In a Missed Day')}
          </T>
        </Pressable>
      ) : null}
    </View>
  );
  // The card's padding is round the body; a bare one has none.
  const pad = bare ? 0 : 18;
  const burstAt = <PetalBurst trigger={burst} originX={pad + at.bx} originY={pad + at.fy + at.by} />;
  return bare ? (
    <View>
      {body}
      {burstAt}
    </View>
  ) : (
    <Card style={{ overflow: 'visible' }}>
      {body}
      {burstAt}
    </Card>
  );
}

function Logged({ icon, value, label, color }: { icon: IconName; value: number; label: string; color: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.canvasDeep, borderRadius: 18, padding: 14, gap: 2 }}>
      <Icon name={icon} size={20} color={color} />
      <T v="h2" color={c.leafDeep}>
        {fmt(value)}
      </T>
      <T v="caption" soft>
        {label}
      </T>
    </View>
  );
}
