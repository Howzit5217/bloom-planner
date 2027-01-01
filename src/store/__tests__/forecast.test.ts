import { fetchPlanForecast } from '@/services/climateApi';
import { useForecast, type SavedForecast } from '../forecast';

jest.mock('@/services/climateApi', () => ({ fetchPlanForecast: jest.fn(), WEATHER_FRESH: 30 * 60_000, WEATHER_KEPT: 6 * 3600_000 }));
jest.mock('@/storage/db', () => ({ kvGet: jest.fn(async () => null), kvSet: jest.fn(async () => {}) }));

const fetchMock = fetchPlanForecast as jest.MockedFunction<typeof fetchPlanForecast>;
const place = { latitude: 40, longitude: -90 };
const day = (date: string, precipChance: number) => ({ date, precipChance, hours: {} }) as unknown as SavedForecast['days'][number];
const saved = (at: Date, days = [day('2026-11-11', 20)]): SavedForecast => ({ days, at: at.getTime(), latitude: place.latitude, longitude: place.longitude });

describe('the plan forecast', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(2026, 10, 11, 15, 0) });
    fetchMock.mockReset();
    useForecast.setState({ days: null, fresh: null, saved: null, loaded: false });
  });
  afterEach(() => jest.useRealTimers());

  it('is there from the start: the saved one comes with the rest of the app', () => {
    const s = saved(new Date(2026, 10, 11, 8, 0));
    useForecast.getState().seed(s, place);
    expect(useForecast.getState().days).toBe(s.days);
  });

  it("keeps the day's first forecast for the plan, and shows the latest", async () => {
    const s = saved(new Date(2026, 10, 11, 8, 0));
    const later = [day('2026-11-11', 30)];
    fetchMock.mockResolvedValue(later);
    useForecast.getState().seed(s, place);
    // The same weather for today's plan: the target holds still.
    await useForecast.getState().refresh(place, () => 'good good');
    expect(useForecast.getState().days).toBe(s.days);
    expect(useForecast.getState().fresh).toBe(later);
    // Asked for again only after half an hour.
    await useForecast.getState().refresh(place, () => 'good good');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    jest.setSystemTime(new Date(2026, 10, 11, 15, 31));
    await useForecast.getState().refresh(place, () => 'good good');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("takes the new forecast into the plan when today's weather has turned", async () => {
    const s = saved(new Date(2026, 10, 11, 8, 0));
    const turned = [day('2026-11-11', 90)];
    fetchMock.mockResolvedValue(turned);
    useForecast.getState().seed(s, place);
    await useForecast.getState().refresh(place, (d) => (d[0].precipChance! > 50 ? 'rain' : 'good'));
    expect(useForecast.getState().days).toBe(turned);
  });

  it('shows the plan\'s own forecast once the latest is too old to be the weather', () => {
    const s = { ...saved(new Date(2026, 10, 11, 7, 0)), fresh: [day('2026-11-11', 50)], freshAt: new Date(2026, 10, 11, 8, 0).getTime() };
    useForecast.getState().seed(s, place);
    expect(useForecast.getState().fresh).toBe(s.days);
  });

  it("fetches the day's forecast once, the last one standing in until then", async () => {
    const yesterday = saved(new Date(2026, 10, 10, 20, 0));
    const fresh = [day('2026-11-11', 70)];
    fetchMock.mockResolvedValue(fresh);
    useForecast.getState().seed(yesterday, place);
    expect(useForecast.getState().days).toBe(yesterday.days);
    await useForecast.getState().refresh(place);
    expect(useForecast.getState().days).toBe(fresh);
    await useForecast.getState().refresh(place);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('asks again soon when a forecast does not come through, a few times', async () => {
    fetchMock.mockRejectedValue(new Error('slow'));
    await useForecast.getState().refresh(place);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    for (const ms of [10_000, 30_000, 60_000, 600_000]) await jest.advanceTimersByTimeAsync(ms);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    // And it shows as soon as one does.
    const late = [day('2026-11-11', 10)];
    fetchMock.mockResolvedValue(late);
    await useForecast.getState().refresh(place);
    expect(useForecast.getState().fresh).toBe(late);
  });

  it('fetches again for a new place', async () => {
    useForecast.getState().seed(saved(new Date(2026, 10, 11, 8, 0)), place);
    fetchMock.mockResolvedValue([day('2026-11-11', 10)]);
    await useForecast.getState().refresh({ ...place, latitude: 41 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('lets go of a forecast more than two days old', () => {
    useForecast.getState().seed(saved(new Date(2026, 10, 8, 8, 0)), place);
    expect(useForecast.getState().days).toBeNull();
  });
});
