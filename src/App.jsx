import { useMemo, useState } from "react";
import {
  BarChart3,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Flame,
  Minus,
  Plus,
  Target,
  Trash2,
  Trophy,
  X
} from "lucide-react";

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const HABIT_STATUS = ["done", "missed", "skip"];
const STORAGE_KEY = "daily-wins-state-v1";

const COLORS = [
  { name: "Fresh green", value: "#7bd027" },
  { name: "Bright teal", value: "#1c9aa9" },
  { name: "Deep blue", value: "#263f8c" },
  { name: "Warm coral", value: "#f15b45" },
  { name: "Gold", value: "#f0a830" }
];

function localISO(date) {
  const copy = new Date(date);
  copy.setMinutes(copy.getMinutes() - copy.getTimezoneOffset());
  return copy.toISOString().slice(0, 10);
}

function fromISO(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function mondayIndex(date) {
  return (date.getDay() + 6) % 7;
}

function startOfWeek(date) {
  return addDays(date, -mondayIndex(date));
}

function getWeekDays(weekStart) {
  return Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
}

function formatMonthDay(date) {
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatWeekRange(weekStart) {
  const weekEnd = addDays(weekStart, 6);
  return `${formatMonthDay(weekStart)} - ${formatMonthDay(weekEnd)}`;
}

function isFuture(date) {
  return localISO(date) > localISO(new Date());
}

function uid(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function buildSeedRecords(frequency, offset = 0) {
  const records = {};
  const today = new Date();

  for (let daysAgo = 26; daysAgo >= 0; daysAgo -= 1) {
    const date = addDays(today, -daysAgo);
    const dayIndex = mondayIndex(date);
    if (!frequency.includes(dayIndex)) {
      continue;
    }

    const rhythm = (daysAgo + offset) % 9;
    records[localISO(date)] = rhythm === 0 ? "missed" : rhythm === 4 ? "skip" : "done";
  }

  return records;
}

function createInitialState() {
  const today = new Date();
  const createdAt = localISO(addDays(today, -26));

  return {
    habits: [
      {
        id: "habit-morning-walk",
        title: "Morning walk",
        details: "Move before checking your phone.",
        frequency: [0, 1, 2, 3, 4],
        color: "#7bd027",
        createdAt,
        records: buildSeedRecords([0, 1, 2, 3, 4], 1)
      },
      {
        id: "habit-read",
        title: "Read 20 minutes",
        details: "Books, learning, or anything that makes you sharper.",
        frequency: [0, 1, 2, 3, 4, 5, 6],
        color: "#1c9aa9",
        createdAt,
        records: buildSeedRecords([0, 1, 2, 3, 4, 5, 6], 3)
      },
      {
        id: "habit-plan",
        title: "Plan tomorrow",
        details: "Pick the three wins that would make tomorrow count.",
        frequency: [0, 1, 2, 3, 6],
        color: "#263f8c",
        createdAt,
        records: buildSeedRecords([0, 1, 2, 3, 6], 5)
      }
    ],
    goals: [
      {
        id: "goal-first-week",
        title: "Complete a full tracking week",
        notes: "Mark every scheduled habit for seven days.",
        completed: false,
        createdAt: localISO(today),
        completedAt: null
      },
      {
        id: "goal-stretch",
        title: "Build a 10 day streak",
        notes: "Keep one habit alive long enough to feel automatic.",
        completed: true,
        createdAt: localISO(addDays(today, -12)),
        completedAt: localISO(addDays(today, -2))
      }
    ]
  };
}

function loadState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : createInitialState();
  } catch {
    return createInitialState();
  }
}

function saveState(nextState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
}

function isScheduled(habit, date) {
  return habit.frequency.includes(mondayIndex(date));
}

function scheduledDatesSince(habit, endDate = new Date()) {
  const dates = [];
  let cursor = fromISO(habit.createdAt);
  const endISO = localISO(endDate);

  while (localISO(cursor) <= endISO) {
    if (isScheduled(habit, cursor)) {
      dates.push(new Date(cursor));
    }
    cursor = addDays(cursor, 1);
  }

  return dates;
}

function getHabitStats(habit) {
  const scheduledDates = scheduledDatesSince(habit);
  let done = 0;
  let missed = 0;
  let skipped = 0;

  scheduledDates.forEach((date) => {
    const iso = localISO(date);
    const status = habit.records[iso];
    if (status === "done") {
      done += 1;
    } else if (status === "missed") {
      missed += 1;
    } else if (status === "skip") {
      skipped += 1;
    } else if (iso < localISO(new Date())) {
      missed += 1;
    }
  });

  const counted = done + missed;
  const overall = counted === 0 ? 0 : Math.round((done / counted) * 100);

  return {
    done,
    missed,
    skipped,
    overall,
    streak: getHabitStreak(habit)
  };
}

function getHabitStreak(habit) {
  let streak = 0;
  let cursor = new Date();
  const createdAt = localISO(fromISO(habit.createdAt));

  while (localISO(cursor) >= createdAt) {
    if (!isScheduled(habit, cursor)) {
      cursor = addDays(cursor, -1);
      continue;
    }

    const iso = localISO(cursor);
    const status = habit.records[iso];

    if (status === "done") {
      streak += 1;
    } else if (status === "skip") {
      cursor = addDays(cursor, -1);
      continue;
    } else if (iso === localISO(new Date()) && !status) {
      cursor = addDays(cursor, -1);
      continue;
    } else {
      break;
    }

    cursor = addDays(cursor, -1);
  }

  return streak;
}

function getDayScore(habits, date) {
  let done = 0;
  let total = 0;

  habits.forEach((habit) => {
    if (!isScheduled(habit, date)) {
      return;
    }

    const status = habit.records[localISO(date)];
    if (status === "skip") {
      return;
    }

    if (status === "done") {
      done += 1;
    }

    if (status === "done" || status === "missed" || localISO(date) < localISO(new Date())) {
      total += 1;
    }
  });

  return total === 0 ? 0 : Math.round((done / total) * 100);
}

function getTodaySummary(habits) {
  const today = new Date();
  const scheduled = habits.filter((habit) => isScheduled(habit, today));
  const done = scheduled.filter((habit) => habit.records[localISO(today)] === "done").length;
  const missed = scheduled.filter((habit) => habit.records[localISO(today)] === "missed").length;
  const skipped = scheduled.filter((habit) => habit.records[localISO(today)] === "skip").length;
  const open = scheduled.length - done - missed - skipped;

  return { scheduled: scheduled.length, done, missed, skipped, open };
}

function getLongestStreak(habits) {
  return habits.reduce((best, habit) => Math.max(best, getHabitStats(habit).streak), 0);
}

function App() {
  const [state, setState] = useState(loadState);
  const [activeView, setActiveView] = useState("habits");
  const [weekStart, setWeekStart] = useState(startOfWeek(new Date()));
  const [isHabitModalOpen, setIsHabitModalOpen] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState("");
  const [newGoalNotes, setNewGoalNotes] = useState("");

  const weekDays = useMemo(() => getWeekDays(weekStart), [weekStart]);
  const habitStats = useMemo(
    () => Object.fromEntries(state.habits.map((habit) => [habit.id, getHabitStats(habit)])),
    [state.habits]
  );
  const chartDays = useMemo(
    () =>
      Array.from({ length: 14 }, (_, index) => {
        const date = addDays(new Date(), index - 13);
        return {
          iso: localISO(date),
          label: date.toLocaleDateString(undefined, { weekday: "short" }).slice(0, 2),
          score: getDayScore(state.habits, date)
        };
      }),
    [state.habits]
  );
  const todaySummary = useMemo(() => getTodaySummary(state.habits), [state.habits]);
  const completedGoals = state.goals.filter((goal) => goal.completed).length;
  const longestStreak = getLongestStreak(state.habits);

  function updateState(updater) {
    setState((current) => {
      const next = typeof updater === "function" ? updater(current) : updater;
      saveState(next);
      return next;
    });
  }

  function addHabit(formData) {
    const habit = {
      id: uid("habit"),
      title: formData.title.trim(),
      details: formData.details.trim(),
      frequency: formData.frequency,
      color: formData.color,
      createdAt: localISO(new Date()),
      records: {}
    };

    updateState((current) => ({
      ...current,
      habits: [habit, ...current.habits]
    }));
    setIsHabitModalOpen(false);
  }

  function deleteHabit(habitId) {
    updateState((current) => ({
      ...current,
      habits: current.habits.filter((habit) => habit.id !== habitId)
    }));
  }

  function cycleHabitStatus(habitId, date) {
    if (isFuture(date)) {
      return;
    }

    const iso = localISO(date);
    updateState((current) => ({
      ...current,
      habits: current.habits.map((habit) => {
        if (habit.id !== habitId || !isScheduled(habit, date) || iso < habit.createdAt) {
          return habit;
        }

        const currentStatus = habit.records[iso];
        const currentIndex = HABIT_STATUS.indexOf(currentStatus);
        const nextStatus = currentIndex === -1 ? "done" : HABIT_STATUS[currentIndex + 1];
        const records = { ...habit.records };

        if (nextStatus) {
          records[iso] = nextStatus;
        } else {
          delete records[iso];
        }

        return { ...habit, records };
      })
    }));
  }

  function addGoal(event) {
    event.preventDefault();
    const title = newGoalTitle.trim();
    if (!title) {
      return;
    }

    updateState((current) => ({
      ...current,
      goals: [
        {
          id: uid("goal"),
          title,
          notes: newGoalNotes.trim(),
          completed: false,
          createdAt: localISO(new Date()),
          completedAt: null
        },
        ...current.goals
      ]
    }));
    setNewGoalTitle("");
    setNewGoalNotes("");
  }

  function toggleGoal(goalId) {
    updateState((current) => ({
      ...current,
      goals: current.goals.map((goal) =>
        goal.id === goalId
          ? {
              ...goal,
              completed: !goal.completed,
              completedAt: goal.completed ? null : localISO(new Date())
            }
          : goal
      )
    }));
  }

  function deleteGoal(goalId) {
    updateState((current) => ({
      ...current,
      goals: current.goals.filter((goal) => goal.id !== goalId)
    }));
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar__content">
          <div>
            <p className="eyebrow">Private tracker</p>
            <h1>Daily Wins</h1>
          </div>
          <button
            className="icon-button icon-button--light"
            type="button"
            aria-label="Create habit"
            title="Create habit"
            onClick={() => setIsHabitModalOpen(true)}
          >
            <Plus aria-hidden="true" />
          </button>
        </div>

        <div className="summary-strip" aria-label="Today summary">
          <SummaryPill icon={<CalendarDays />} label="Today" value={`${todaySummary.done}/${todaySummary.scheduled}`} />
          <SummaryPill icon={<Flame />} label="Best streak" value={`${longestStreak}d`} />
          <SummaryPill icon={<Trophy />} label="Goals" value={`${completedGoals}/${state.goals.length}`} />
        </div>

        <nav className="view-tabs" aria-label="Main views">
          <TabButton icon={<CalendarDays />} label="Habits" active={activeView === "habits"} onClick={() => setActiveView("habits")} />
          <TabButton icon={<Target />} label="Goals" active={activeView === "goals"} onClick={() => setActiveView("goals")} />
          <TabButton icon={<BarChart3 />} label="Progress" active={activeView === "progress"} onClick={() => setActiveView("progress")} />
        </nav>
      </header>

      <main className="content">
        {activeView === "habits" && (
          <section className="screen" aria-labelledby="habits-title">
            <div className="section-heading">
              <div>
                <p className="eyebrow">My habits</p>
                <h2 id="habits-title">{formatWeekRange(weekStart)}</h2>
              </div>
              <div className="week-controls">
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Previous week"
                  title="Previous week"
                  onClick={() => setWeekStart(addDays(weekStart, -7))}
                >
                  <ChevronLeft aria-hidden="true" />
                </button>
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Next week"
                  title="Next week"
                  onClick={() => setWeekStart(addDays(weekStart, 7))}
                >
                  <ChevronRight aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="habits-list">
              {state.habits.map((habit) => (
                <HabitCard
                  key={habit.id}
                  habit={habit}
                  stats={habitStats[habit.id]}
                  weekDays={weekDays}
                  onCycleStatus={cycleHabitStatus}
                  onDelete={deleteHabit}
                />
              ))}
            </div>
          </section>
        )}

        {activeView === "goals" && (
          <section className="screen" aria-labelledby="goals-title">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Goal list</p>
                <h2 id="goals-title">Big wins to tick off</h2>
              </div>
              <span className="completion-badge">{completedGoals} done</span>
            </div>

            <form className="goal-form" onSubmit={addGoal}>
              <label>
                <span>Goal title</span>
                <input
                  type="text"
                  value={newGoalTitle}
                  onChange={(event) => setNewGoalTitle(event.target.value)}
                  placeholder="Run a 5K"
                />
              </label>
              <label>
                <span>Details</span>
                <input
                  type="text"
                  value={newGoalNotes}
                  onChange={(event) => setNewGoalNotes(event.target.value)}
                  placeholder="Why this matters or the next step"
                />
              </label>
              <button className="primary-button" type="submit">
                <Plus aria-hidden="true" />
                Add goal
              </button>
            </form>

            <div className="goals-list">
              {state.goals.map((goal) => (
                <GoalItem
                  key={goal.id}
                  goal={goal}
                  onToggle={toggleGoal}
                  onDelete={deleteGoal}
                />
              ))}
            </div>
          </section>
        )}

        {activeView === "progress" && (
          <section className="screen" aria-labelledby="progress-title">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Charts</p>
                <h2 id="progress-title">Progress at a glance</h2>
              </div>
            </div>

            <div className="progress-grid">
              <DailyChart chartDays={chartDays} />
              <HabitLeaderboard habits={state.habits} habitStats={habitStats} />
            </div>
          </section>
        )}
      </main>

      {isHabitModalOpen && (
        <HabitModal
          onClose={() => setIsHabitModalOpen(false)}
          onSubmit={addHabit}
        />
      )}
    </div>
  );
}

function SummaryPill({ icon, label, value }) {
  return (
    <div className="summary-pill">
      {icon}
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function TabButton({ icon, label, active, onClick }) {
  return (
    <button
      className={`tab-button ${active ? "tab-button--active" : ""}`}
      type="button"
      onClick={onClick}
      aria-pressed={active}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function HabitCard({ habit, stats, weekDays, onCycleStatus, onDelete }) {
  const frequencyText = habit.frequency.length === 7
    ? "Every day"
    : habit.frequency.map((day) => DAY_LABELS[day]).join(", ");

  return (
    <article className="habit-card" style={{ "--accent": habit.color }}>
      <div className="habit-card__header">
        <div>
          <h3>{habit.title}</h3>
          <p>
            Streak: +{stats.streak} | Overall: {stats.overall}% | {frequencyText}
          </p>
        </div>
        <button
          className="icon-button icon-button--danger"
          type="button"
          aria-label={`Delete ${habit.title}`}
          title={`Delete ${habit.title}`}
          onClick={() => onDelete(habit.id)}
        >
          <Trash2 aria-hidden="true" />
        </button>
      </div>

      {habit.details && <p className="habit-details">{habit.details}</p>}

      <div className="day-row" aria-label={`${habit.title} week tracker`}>
        {weekDays.map((date) => {
          const iso = localISO(date);
          const scheduled = isScheduled(habit, date);
          const status = habit.records[iso];
          const isToday = iso === localISO(new Date());
          const beforeStart = iso < habit.createdAt;
          const disabled = !scheduled || isFuture(date) || beforeStart;
          const labelStatus = beforeStart
            ? "before start"
            : status || (scheduled ? "not marked" : "not scheduled");

          return (
            <button
              key={iso}
              className={`day-dot day-dot--${status || "empty"} ${scheduled ? "" : "day-dot--off"} ${isToday ? "day-dot--today" : ""}`}
              type="button"
              aria-label={`${DAY_NAMES[mondayIndex(date)]}: ${labelStatus}`}
              title={`${DAY_NAMES[mondayIndex(date)]}: ${labelStatus}`}
              disabled={disabled}
              onClick={() => onCycleStatus(habit.id, date)}
            >
              <span>{DAY_LABELS[mondayIndex(date)]}</span>
              {status === "done" && <Check aria-hidden="true" />}
              {status === "missed" && <X aria-hidden="true" />}
              {status === "skip" && <Minus aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </article>
  );
}

function HabitModal({ onClose, onSubmit }) {
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [frequency, setFrequency] = useState([0, 1, 2, 3, 4]);
  const [color, setColor] = useState(COLORS[0].value);

  function toggleDay(dayIndex) {
    setFrequency((current) =>
      current.includes(dayIndex)
        ? current.filter((day) => day !== dayIndex)
        : [...current, dayIndex].sort()
    );
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!title.trim() || frequency.length === 0) {
      return;
    }

    onSubmit({ title, details, frequency, color });
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <div className="habit-modal" role="dialog" aria-modal="true" aria-labelledby="new-habit-title">
        <div className="modal-heading">
          <div>
            <p className="eyebrow">New habit</p>
            <h2 id="new-habit-title">Create your rhythm</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close" title="Close" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>

        <form className="habit-form" onSubmit={handleSubmit}>
          <label>
            <span>Title</span>
            <input
              autoFocus
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="No desserts"
            />
          </label>

          <label>
            <span>Details</span>
            <textarea
              value={details}
              onChange={(event) => setDetails(event.target.value)}
              placeholder="What counts as a win?"
              rows="3"
            />
          </label>

          <fieldset>
            <legend>How often?</legend>
            <div className="day-picker">
              {DAY_LABELS.map((day, index) => (
                <button
                  key={day}
                  type="button"
                  className={frequency.includes(index) ? "selected" : ""}
                  aria-pressed={frequency.includes(index)}
                  onClick={() => toggleDay(index)}
                >
                  {day}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>Colour</legend>
            <div className="color-picker">
              {COLORS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={color === option.value ? "selected" : ""}
                  style={{ "--swatch": option.value }}
                  aria-label={option.name}
                  title={option.name}
                  onClick={() => setColor(option.value)}
                />
              ))}
            </div>
          </fieldset>

          <button className="primary-button" type="submit" disabled={!title.trim() || frequency.length === 0}>
            <Plus aria-hidden="true" />
            Create habit
          </button>
        </form>
      </div>
    </div>
  );
}

function GoalItem({ goal, onToggle, onDelete }) {
  return (
    <article className={`goal-item ${goal.completed ? "goal-item--completed" : ""}`}>
      <button
        className="goal-check"
        type="button"
        aria-label={goal.completed ? `Mark ${goal.title} incomplete` : `Complete ${goal.title}`}
        title={goal.completed ? "Mark incomplete" : "Complete goal"}
        onClick={() => onToggle(goal.id)}
      >
        {goal.completed && <Check aria-hidden="true" />}
      </button>
      <div className="goal-copy">
        <h3>{goal.title}</h3>
        {goal.notes && <p>{goal.notes}</p>}
        {goal.completedAt && <span>Completed {formatMonthDay(fromISO(goal.completedAt))}</span>}
      </div>
      <button
        className="icon-button icon-button--danger"
        type="button"
        aria-label={`Delete ${goal.title}`}
        title={`Delete ${goal.title}`}
        onClick={() => onDelete(goal.id)}
      >
        <Trash2 aria-hidden="true" />
      </button>
    </article>
  );
}

function DailyChart({ chartDays }) {
  return (
    <article className="chart-panel">
      <div>
        <p className="eyebrow">Last 14 days</p>
        <h3>Daily completion</h3>
      </div>
      <div className="bar-chart" aria-label="Daily completion chart">
        {chartDays.map((day) => (
          <div className="bar-column" key={day.iso}>
            <div className="bar-track">
              <span style={{ height: `${Math.max(day.score, 4)}%` }} />
            </div>
            <strong>{day.score}%</strong>
            <small>{day.label}</small>
          </div>
        ))}
      </div>
    </article>
  );
}

function HabitLeaderboard({ habits, habitStats }) {
  return (
    <article className="chart-panel">
      <div>
        <p className="eyebrow">Habits</p>
        <h3>Streak board</h3>
      </div>
      <div className="leaderboard">
        {habits.map((habit) => {
          const stats = habitStats[habit.id];
          return (
            <div className="leaderboard-row" key={habit.id} style={{ "--accent": habit.color }}>
              <span className="leaderboard-dot" />
              <div>
                <strong>{habit.title}</strong>
                <p>{stats.overall}% overall</p>
              </div>
              <span className="streak-pill">
                <Flame aria-hidden="true" />
                {stats.streak}d
              </span>
            </div>
          );
        })}
      </div>
    </article>
  );
}

export default App;
