import { fetchAlertForecast, fetchCurrentWeather, fetchForecast, fetchPlanForecast, forgetWeather } from '../climateApi';

const times = (n: number) => Array.from({ length: n * 24 }, (_, i) => `2027-01-${String(1 + Math.floor(i / 24)).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}:00`);
const answer = (code: number) => ({
  current: { weather_code: code, cloud_cover: 50 },
  hourly: { time: times(16), weather_code: times(16).map(() => code), precipitation_probability: times(16).map(() => 80), precipitation: times(16).map(() => 1), is_day: times(16).map((t) => (Number(t.slice(11, 13)) > 7 && Number(t.slice(11, 13)) < 17 ? 1 : 0)) },
  daily: { time: Array.from({ length: 16 }, (_, i) => `2027-01-${String(1 + i).padStart(2, '0')}`), weather_code: Array(16).fill(code), temperature_2m_max: Array(16).fill(12.5), precipitation_probability_max: Array(16).fill(80) },
});

describe('the weather, asked for once for the whole app', () => {
  const asked: string[] = [];
  let code = 61;
  let online = true;
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(2027, 0, 1, 9, 0) });
    forgetWeather();
    asked.length = 0;
    code = 61;
    online = true;
    global.fetch = jest.fn(async (url: string) => {
      asked.push(url);
      if (!online) throw new Error('offline');
      return { ok: true, json: async () => answer(code) };
    }) as unknown as typeof fetch;
  });
  afterEach(() => jest.useRealTimers());

  it('answers the sky, the plan and the notifications from one request, as Skydial makes it', async () => {
    const [now, plan, alerts, soon] = await Promise.all([fetchCurrentWeather(41.8781, -87.6298), fetchPlanForecast(41.8781, -87.6298), fetchAlertForecast(41.8781, -87.6298), fetchForecast(41.8781, -87.6298)]);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('/v1/forecast?latitude=41.88&longitude=-87.63&');
    expect(asked[0]).toContain('&timezone=auto');
    expect([now.code, plan[0].code, alerts.days[0].code]).toEqual([61, 61, 61]);
    expect([plan.length, alerts.days.length, alerts.hours.length, soon.length]).toEqual([16, 3, 72, 3]);
    expect(plan[0].hours!.light).toHaveLength(14);
  });

  it('asks again after half an hour, or for another place', async () => {
    await fetchPlanForecast(41.88, -87.63);
    jest.advanceTimersByTime(29 * 60_000);
    await fetchPlanForecast(41.88, -87.63);
    expect(asked).toHaveLength(1);
    jest.advanceTimersByTime(2 * 60_000);
    code = 0;
    expect((await fetchPlanForecast(41.88, -87.63))[0].code).toBe(0);
    await fetchPlanForecast(25.76, -80.19);
    expect(asked).toHaveLength(3);
  });

  it('keeps the last answer up to six hours without a connection', async () => {
    await fetchCurrentWeather(41.88, -87.63);
    online = false;
    jest.advanceTimersByTime(3 * 3600_000);
    expect((await fetchCurrentWeather(41.88, -87.63)).code).toBe(61);
    jest.advanceTimersByTime(4 * 3600_000);
    await expect(fetchCurrentWeather(41.88, -87.63)).rejects.toThrow('offline');
  });
});
