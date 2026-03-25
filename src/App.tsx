import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';

type Habit = {
  id: string;
  name: string;
  category: string;
  notes: string;
  color: string;
  createdAt: string;
  completions: Record<string, boolean>;
};

type MoodEntry = {
  id: string;
  date: string;
  mood: number;
  note: string;
};

type SavedLocation = {
  name: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone?: string;
};

type AppState = {
  habits: Habit[];
  moods: MoodEntry[];
  location: SavedLocation | null;
};

type LocationResult = SavedLocation & {
  admin1?: string;
};

type ForecastDay = {
  date: string;
  weatherCode: number;
  tempMax: number;
  tempMin: number;
  precipitationChance: number;
};

type ForecastState = {
  loading: boolean;
  error: string;
  days: ForecastDay[];
  fetchedFor: string;
};

const STORAGE_KEY = 'habitforge-state-v1';
const todayKey = new Date().toISOString().slice(0, 10);
const moodLabels: Record<number, string> = {
  1: 'Drained',
  2: 'Low',
  3: 'Steady',
  4: 'Good',
  5: 'Charged',
};

const habitPalette = ['#58d68d', '#5dade2', '#f5b041', '#ec7063', '#af7ac5', '#48c9b0'];

const defaultState: AppState = {
  habits: [
    {
      id: crypto.randomUUID(),
      name: 'Morning stretch',
      category: 'Mobility',
      notes: 'Five minutes before breakfast.',
      color: habitPalette[0],
      createdAt: todayKey,
      completions: {},
    },
    {
      id: crypto.randomUUID(),
      name: 'Read 20 pages',
      category: 'Learning',
      notes: 'Any non-work book counts.',
      color: habitPalette[1],
      createdAt: todayKey,
      completions: {},
    },
  ],
  moods: [
    {
      id: crypto.randomUUID(),
      date: todayKey,
      mood: 4,
      note: 'Strong start after a focused morning block.',
    },
  ],
  location: {
    name: 'New York',
    country: 'United States',
    latitude: 40.7128,
    longitude: -74.006,
    timezone: 'America/New_York',
  },
};

function loadState(): AppState {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return defaultState;
  }

  try {
    const parsed = JSON.parse(raw) as AppState;
    return {
      habits: Array.isArray(parsed.habits) ? parsed.habits : defaultState.habits,
      moods: Array.isArray(parsed.moods) ? parsed.moods : defaultState.moods,
      location: parsed.location ?? defaultState.location,
    };
  } catch {
    return defaultState;
  }
}

function dateLabel(date: string) {
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
  }).format(new Date(`${date}T00:00:00`));
}

function weatherLabel(code: number) {
  if (code === 0) return 'Clear';
  if ([1, 2, 3].includes(code)) return 'Partly cloudy';
  if ([45, 48].includes(code)) return 'Fog';
  if ([51, 53, 55, 56, 57].includes(code)) return 'Drizzle';
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'Rain';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'Snow';
  if ([95, 96, 99].includes(code)) return 'Storm';
  return 'Mixed';
}

function coachAdvice(day: ForecastDay | undefined, habits: Habit[]) {
  if (!day) {
    return ['Search for a city to load a forecast and get a tailored daily plan.'];
  }

  const indoorHabits = habits.filter((habit) =>
    /(read|journal|meditat|study|plan|yoga|stretch)/i.test(`${habit.name} ${habit.category}`),
  );
  const outdoorHabits = habits.filter((habit) =>
    /(walk|run|bike|outdoor|garden|sunlight|hike)/i.test(`${habit.name} ${habit.category}`),
  );

  const tips: string[] = [];

  if (day.weatherCode === 0 && day.tempMax >= 68) {
    tips.push('Clear weather: front-load any outdoor habit while the conditions are easy.');
    if (outdoorHabits[0]) {
      tips.push(`Best fit habit: ${outdoorHabits[0].name}.`);
    }
  }

  if (day.precipitationChance >= 45 || [61, 63, 65, 80, 81, 82].includes(day.weatherCode)) {
    tips.push('Rain risk is elevated: switch to low-friction indoor habits and shorter routines.');
    if (indoorHabits[0]) {
      tips.push(`Fallback habit: ${indoorHabits[0].name}.`);
    }
  }

  if (day.tempMin <= 35) {
    tips.push('Cold start: pair movement with a warm-up block before deep work.');
  }

  if ([95, 96, 99].includes(day.weatherCode)) {
    tips.push('Storm conditions: keep the plan restorative and focus on consistency over volume.');
  }

  if (tips.length === 0) {
    tips.push('Conditions are moderate: keep your primary habit stack intact and aim for a clean streak day.');
  }

  return tips;
}

function streakStats(habit: Habit) {
  const completedDates = Object.keys(habit.completions)
    .filter((date) => habit.completions[date])
    .sort();
  const completedSet = new Set(completedDates);

  let current = 0;
  const cursor = new Date(`${todayKey}T00:00:00`);
  while (completedSet.has(cursor.toISOString().slice(0, 10))) {
    current += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  let longest = 0;
  let running = 0;
  let previous: Date | null = null;

  completedDates.forEach((date) => {
    const currentDate = new Date(`${date}T00:00:00`);
    if (!previous) {
      running = 1;
    } else {
      const diff = Math.round((currentDate.getTime() - previous.getTime()) / 86400000);
      running = diff === 1 ? running + 1 : 1;
    }
    longest = Math.max(longest, running);
    previous = currentDate;
  });

  return { current, longest };
}

function App() {
  const [state, setState] = useState<AppState>(() => loadState());
  const [habitDraft, setHabitDraft] = useState({
    id: '',
    name: '',
    category: '',
    notes: '',
  });
  const [moodDraft, setMoodDraft] = useState({
    date: todayKey,
    mood: 3,
    note: '',
  });
  const [locationQuery, setLocationQuery] = useState(state.location?.name ?? 'New York');
  const [locationResults, setLocationResults] = useState<LocationResult[]>([]);
  const [searchStatus, setSearchStatus] = useState('Search for a city to tailor the daily coach.');
  const [forecast, setForecast] = useState<ForecastState>({
    loading: false,
    error: '',
    days: [],
    fetchedFor: '',
  });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  useEffect(() => {
    if (!state.location) return;

    void fetchForecast(state.location);
  }, [state.location]);

  async function searchLocation() {
    if (!locationQuery.trim()) {
      setSearchStatus('Enter a city, region, or country.');
      return;
    }

    setSearchStatus('Searching locations...');
    try {
      const response = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
          locationQuery,
        )}&count=5&language=en&format=json`,
      );
      if (!response.ok) {
        throw new Error('Location search failed.');
      }
      const data = (await response.json()) as { results?: LocationResult[] };
      const results = data.results ?? [];
      setLocationResults(results);
      setSearchStatus(results.length ? 'Select a result to load the forecast.' : 'No matches found.');
    } catch (error) {
      setSearchStatus(error instanceof Error ? error.message : 'Unable to search locations.');
    }
  }

  async function fetchForecast(location: SavedLocation) {
    setForecast({
      loading: true,
      error: '',
      days: [],
      fetchedFor: `${location.name}, ${location.country}`,
    });

    try {
      const response = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${location.latitude}&longitude=${location.longitude}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=3&timezone=auto`,
      );
      if (!response.ok) {
        throw new Error('Forecast request failed.');
      }
      const data = (await response.json()) as {
        daily?: {
          time: string[];
          weather_code: number[];
          temperature_2m_max: number[];
          temperature_2m_min: number[];
          precipitation_probability_max: number[];
        };
      };
      if (!data.daily) {
        throw new Error('Forecast payload was incomplete.');
      }

      const days = data.daily.time.map((date, index) => ({
        date,
        weatherCode: data.daily?.weather_code[index] ?? 0,
        tempMax: data.daily?.temperature_2m_max[index] ?? 0,
        tempMin: data.daily?.temperature_2m_min[index] ?? 0,
        precipitationChance: data.daily?.precipitation_probability_max[index] ?? 0,
      }));

      setForecast({
        loading: false,
        error: '',
        days,
        fetchedFor: `${location.name}, ${location.country}`,
      });
    } catch (error) {
      setForecast({
        loading: false,
        error: error instanceof Error ? error.message : 'Unable to load forecast.',
        days: [],
        fetchedFor: `${location.name}, ${location.country}`,
      });
    }
  }

  function upsertHabit() {
    if (!habitDraft.name.trim() || !habitDraft.category.trim()) {
      return;
    }

    setState((current) => {
      if (habitDraft.id) {
        return {
          ...current,
          habits: current.habits.map((habit) =>
            habit.id === habitDraft.id
              ? {
                  ...habit,
                  name: habitDraft.name.trim(),
                  category: habitDraft.category.trim(),
                  notes: habitDraft.notes.trim(),
                }
              : habit,
          ),
        };
      }

      return {
        ...current,
        habits: [
          {
            id: crypto.randomUUID(),
            name: habitDraft.name.trim(),
            category: habitDraft.category.trim(),
            notes: habitDraft.notes.trim(),
            color: habitPalette[current.habits.length % habitPalette.length],
            createdAt: todayKey,
            completions: {},
          },
          ...current.habits,
        ],
      };
    });

    setHabitDraft({ id: '', name: '', category: '', notes: '' });
  }

  function editHabit(habit: Habit) {
    setHabitDraft({
      id: habit.id,
      name: habit.name,
      category: habit.category,
      notes: habit.notes,
    });
  }

  function deleteHabit(id: string) {
    setState((current) => ({
      ...current,
      habits: current.habits.filter((habit) => habit.id !== id),
    }));
  }

  function toggleHabit(id: string, date: string = todayKey) {
    setState((current) => ({
      ...current,
      habits: current.habits.map((habit) =>
        habit.id === id
          ? {
              ...habit,
              completions: {
                ...habit.completions,
                [date]: !habit.completions[date],
              },
            }
          : habit,
      ),
    }));
  }

  function addMoodEntry() {
    if (!moodDraft.note.trim()) {
      return;
    }

    setState((current) => ({
      ...current,
      moods: [
        {
          id: crypto.randomUUID(),
          date: moodDraft.date,
          mood: moodDraft.mood,
          note: moodDraft.note.trim(),
        },
        ...current.moods,
      ]
        .sort((a, b) => (a.date < b.date ? 1 : -1))
        .slice(0, 30),
    }));
    setMoodDraft({ date: todayKey, mood: 3, note: '' });
  }

  function deleteMood(id: string) {
    setState((current) => ({
      ...current,
      moods: current.moods.filter((entry) => entry.id !== id),
    }));
  }

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `habitforge-export-${todayKey}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function importData(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as AppState;
        setState({
          habits: Array.isArray(parsed.habits) ? parsed.habits : [],
          moods: Array.isArray(parsed.moods) ? parsed.moods : [],
          location: parsed.location ?? null,
        });
      } catch {
        window.alert('Import failed. Please select a valid HabitForge export.');
      } finally {
        event.target.value = '';
      }
    };
    reader.readAsText(file);
  }

  const completionRate = useMemo(() => {
    if (!state.habits.length) return 0;
    const completedToday = state.habits.filter((habit) => habit.completions[todayKey]).length;
    return Math.round((completedToday / state.habits.length) * 100);
  }, [state.habits]);

  const moodAverage = useMemo(() => {
    if (!state.moods.length) return 0;
    return state.moods.reduce((sum, entry) => sum + entry.mood, 0) / state.moods.length;
  }, [state.moods]);

  const moodSummary = useMemo(() => {
    return [1, 2, 3, 4, 5].map((value) => ({
      value,
      count: state.moods.filter((entry) => entry.mood === value).length,
    }));
  }, [state.moods]);

  const recentMoodBars = useMemo(() => {
    return [...state.moods]
      .sort((a, b) => (a.date > b.date ? 1 : -1))
      .slice(-7);
  }, [state.moods]);

  const primaryAdvice = coachAdvice(forecast.days[0], state.habits);

  return (
    <div className="app-shell">
      <header className="hero-panel">
        <div>
          <p className="eyebrow">Nightshift Build 040</p>
          <h1>HabitForge</h1>
          <p className="hero-copy">
            Forge daily routines, track mood drift, and adapt your plan to the weather before the day
            gets away from you.
          </p>
        </div>
        <div className="hero-stats">
          <article className="stat-card">
            <span>Today&apos;s completion</span>
            <strong>{completionRate}%</strong>
          </article>
          <article className="stat-card">
            <span>Average mood</span>
            <strong>{moodAverage ? moodAverage.toFixed(1) : '--'}</strong>
          </article>
          <article className="stat-card">
            <span>Tracked habits</span>
            <strong>{state.habits.length}</strong>
          </article>
        </div>
      </header>

      <main className="dashboard-grid">
        <section className="panel panel-wide">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Capability 1</p>
              <h2>Habit tracker</h2>
            </div>
            <button className="ghost-button" onClick={() => setHabitDraft({ id: '', name: '', category: '', notes: '' })}>
              Clear form
            </button>
          </div>
          <div className="habit-composer">
            <input
              value={habitDraft.name}
              onChange={(event) => setHabitDraft((current) => ({ ...current, name: event.target.value }))}
              placeholder="Habit name"
            />
            <input
              value={habitDraft.category}
              onChange={(event) => setHabitDraft((current) => ({ ...current, category: event.target.value }))}
              placeholder="Category"
            />
            <textarea
              value={habitDraft.notes}
              onChange={(event) => setHabitDraft((current) => ({ ...current, notes: event.target.value }))}
              placeholder="Why this habit matters"
              rows={3}
            />
            <button className="primary-button" onClick={upsertHabit}>
              {habitDraft.id ? 'Save changes' : 'Add habit'}
            </button>
          </div>

          <div className="habit-list">
            {state.habits.map((habit) => {
              const stats = streakStats(habit);
              return (
                <article className="habit-card" key={habit.id}>
                  <div className="habit-color" style={{ background: habit.color }} />
                  <div className="habit-main">
                    <div className="habit-title-row">
                      <div>
                        <h3>{habit.name}</h3>
                        <p>{habit.category}</p>
                      </div>
                      <button
                        className={habit.completions[todayKey] ? 'toggle-button active' : 'toggle-button'}
                        onClick={() => toggleHabit(habit.id)}
                      >
                        {habit.completions[todayKey] ? 'Completed today' : 'Mark today'}
                      </button>
                    </div>
                    <p className="habit-notes">{habit.notes || 'No notes yet.'}</p>
                    <div className="habit-meta">
                      <span>Current streak {stats.current}d</span>
                      <span>Longest streak {stats.longest}d</span>
                      <span>Started {dateLabel(habit.createdAt)}</span>
                    </div>
                    <div className="week-strip">
                      {Array.from({ length: 7 }).map((_, index) => {
                        const date = new Date(`${todayKey}T00:00:00`);
                        date.setDate(date.getDate() - (6 - index));
                        const key = date.toISOString().slice(0, 10);
                        return (
                          <button
                            key={key}
                            className={habit.completions[key] ? 'day-pill active' : 'day-pill'}
                            onClick={() => toggleHabit(habit.id, key)}
                            title={key}
                          >
                            {date.toLocaleDateString('en', { weekday: 'short' }).slice(0, 1)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="habit-actions">
                    <button className="ghost-button" onClick={() => editHabit(habit)}>
                      Edit
                    </button>
                    <button className="danger-button" onClick={() => deleteHabit(habit.id)}>
                      Delete
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Capability 2</p>
              <h2>Mood timeline</h2>
            </div>
          </div>
          <div className="mood-composer">
            <input
              type="date"
              value={moodDraft.date}
              onChange={(event) => setMoodDraft((current) => ({ ...current, date: event.target.value }))}
            />
            <select
              value={moodDraft.mood}
              onChange={(event) => setMoodDraft((current) => ({ ...current, mood: Number(event.target.value) }))}
            >
              {Object.entries(moodLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {value} - {label}
                </option>
              ))}
            </select>
            <textarea
              rows={4}
              value={moodDraft.note}
              onChange={(event) => setMoodDraft((current) => ({ ...current, note: event.target.value }))}
              placeholder="Capture what shaped your day"
            />
            <button className="primary-button" onClick={addMoodEntry}>
              Log mood
            </button>
          </div>

          <div className="chart-panel">
            <div className="chart-header">
              <h3>7-day pulse</h3>
              <span>{state.moods.length} entries</span>
            </div>
            <div className="spark-bars">
              {recentMoodBars.map((entry) => (
                <div key={entry.id} className="spark-bar-wrap">
                  <div className="spark-bar" style={{ height: `${entry.mood * 18}%` }}>
                    <span>{entry.mood}</span>
                  </div>
                  <small>{dateLabel(entry.date)}</small>
                </div>
              ))}
            </div>
            <div className="summary-grid">
              {moodSummary.map((item) => (
                <div key={item.value} className="summary-chip">
                  <span>{moodLabels[item.value]}</span>
                  <strong>{item.count}</strong>
                </div>
              ))}
            </div>
          </div>

          <div className="timeline">
            {state.moods.map((entry) => (
              <article key={entry.id} className="timeline-entry">
                <div>
                  <p className="timeline-date">{dateLabel(entry.date)}</p>
                  <h3>
                    {entry.mood}/5 {moodLabels[entry.mood]}
                  </h3>
                  <p>{entry.note}</p>
                </div>
                <button className="danger-button" onClick={() => deleteMood(entry.id)}>
                  Delete
                </button>
              </article>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Capability 3</p>
              <h2>Weather-aware coach</h2>
            </div>
          </div>
          <div className="weather-search">
            <input
              value={locationQuery}
              onChange={(event) => setLocationQuery(event.target.value)}
              placeholder="Search location"
            />
            <button className="primary-button" onClick={searchLocation}>
              Search
            </button>
          </div>
          <p className="helper-copy">{searchStatus}</p>
          <div className="location-results">
            {locationResults.map((location) => (
              <button
                key={`${location.latitude}-${location.longitude}`}
                className="result-button"
                onClick={() => {
                  setState((current) => ({
                    ...current,
                    location: {
                      name: location.name,
                      country: location.country,
                      latitude: location.latitude,
                      longitude: location.longitude,
                      timezone: location.timezone,
                    },
                  }));
                  setLocationResults([]);
                  setSearchStatus(`Forecast loaded for ${location.name}, ${location.country}.`);
                }}
              >
                {location.name}, {location.admin1 ? `${location.admin1}, ` : ''}
                {location.country}
              </button>
            ))}
          </div>

          <div className="forecast-panel">
            <div className="chart-header">
              <h3>{forecast.fetchedFor || 'Forecast'}</h3>
              <span>{forecast.loading ? 'Loading...' : state.location?.timezone ?? 'Local time'}</span>
            </div>
            {forecast.error ? <p className="error-text">{forecast.error}</p> : null}
            <div className="forecast-days">
              {forecast.days.map((day) => (
                <article key={day.date} className="forecast-card">
                  <p>{dateLabel(day.date)}</p>
                  <h4>{weatherLabel(day.weatherCode)}</h4>
                  <strong>
                    {Math.round(day.tempMax)} / {Math.round(day.tempMin)} deg
                  </strong>
                  <span>{day.precipitationChance}% rain chance</span>
                </article>
              ))}
            </div>
            <div className="coach-list">
              {primaryAdvice.map((tip) => (
                <p key={tip}>{tip}</p>
              ))}
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Capability 4</p>
              <h2>Data portability</h2>
            </div>
          </div>
          <p className="helper-copy">
            Export your current state as JSON or import a saved snapshot back into HabitForge.
          </p>
          <div className="data-actions">
            <button className="primary-button" onClick={exportData}>
              Export JSON
            </button>
            <button className="ghost-button" onClick={() => fileInputRef.current?.click()}>
              Import JSON
            </button>
            <input ref={fileInputRef} hidden type="file" accept="application/json" onChange={importData} />
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
