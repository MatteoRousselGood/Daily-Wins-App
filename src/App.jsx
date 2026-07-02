import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  Bell,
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
  User,
  X
} from "lucide-react";

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const HABIT_STATUS = ["done", "missed", "skip"];
const STORAGE_KEY = "daily-wins-state-v2";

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
  const id =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${id}`;
}

function createInitialState() {
  return {
    version: 2,
    onboardingComplete: false,
    profile: null,
    habits: [],
    goals: []
  };
}

function normalizeHabit(habit) {
  return {
    ...habit,
    details: habit.details || "",
    frequency: habit.frequency?.length ? habit.frequency : [0, 1, 2, 3, 4],
    color: habit.color || COLORS[0].value,
    createdAt: habit.createdAt || localISO(new Date()),
    targetStreak: Number(habit.targetStreak) || 7,
    reminder: {
      enabled: false,
      time: "09:00",
      permission: "default",
      lastNotifiedDate: null,
      ...(habit.reminder || {})
    },
    records: habit.records || {}
  };
}

function normalizeState(savedState) {
  if (!savedState || typeof savedState !== "object") {
    return createInitialState();
  }

  return {
    version: 2,
    onboardingComplete: Boolean(savedState.onboardingComplete),
    profile: savedState.profile || null,
    habits: Array.isArray(savedState.habits) ? savedState.habits.map(normalizeHabit) : [],
    goals: Array.isArray(savedState.goals) ? savedState.goals : []
  };
}

function loadState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? normalizeState(JSON.parse(saved)) : createInitialState();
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
  const streak = getHabitStreak(habit);
  const targetStreak = Number(habit.targetStreak) || 7;

  return {
    done,
    missed,
    skipped,
    overall,
    streak,
    targetStreak,
    streakProgress: Math.min(100, Math.round((streak / targetStreak) * 100))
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

function getStreakTargetSummary(habits) {
  return habits.reduce(
    (best, habit) => {
      const stats = getHabitStats(habit);
      const progress = stats.targetStreak === 0 ? 0 : stats.streak / stats.targetStreak;
      return best.target === 0 || progress > best.progress
        ? { current: stats.streak, target: stats.targetStreak, progress }
        : best;
    },
    { current: 0, target: 0, progress: 0 }
  );
}

async function requestReminderPermission() {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unavailable";
  }

  if (Notification.permission === "granted" || Notification.permission === "denied") {
    return Notification.permission;
  }

  try {
    return await Notification.requestPermission();
  } catch {
    return "default";
  }
}

function createHabitFromForm(formData) {
  return normalizeHabit({
    id: uid("habit"),
    title: formData.title.trim(),
    details: formData.details.trim(),
    frequency: formData.frequency,
    color: formData.color,
    createdAt: localISO(new Date()),
    targetStreak: Number(formData.targetStreak) || 7,
    reminder: {
      enabled: Boolean(formData.reminderEnabled),
      time: formData.reminderTime || "09:00",
      permission: formData.reminderPermission || "default",
      lastNotifiedDate: null
    },
    records: {}
  });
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
  const streakTargetSummary = getStreakTargetSummary(state.habits);

  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      return undefined;
    }

    const timer = window.setInterval(() => {
      const now = new Date();
      const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(
        now.getMinutes()
      ).padStart(2, "0")}`;
      const today = localISO(now);

      setState((current) => {
        let changed = false;
        const habits = current.habits.map((habit) => {
          const reminder = habit.reminder || {};
          const alreadyMarked = Boolean(habit.records[today]);
          const shouldNotify =
            reminder.enabled &&
            reminder.permission === "granted" &&
            reminder.time === currentTime &&
            reminder.lastNotifiedDate !== today &&
            isScheduled(habit, now) &&
            !alreadyMarked;

          if (!shouldNotify) {
            return habit;
          }

          try {
            new Notification(`Daily Wins: ${habit.title}`, {
              body: `Streak target: ${getHabitStreak(habit)}/${habit.targetStreak} days`
            });
          } catch {
            return habit;
          }

          changed = true;
          return {
            ...habit,
            reminder: {
              ...reminder,
              lastNotifiedDate: today
            }
          };
        });

        if (!changed) {
          return current;
        }

        const next = { ...current, habits };
        saveState(next);
        return next;
      });
    }, 60000);

    return () => window.clearInterval(timer);
  }, []);

  function updateState(updater) {
    setState((current) => {
      const next = typeof updater === "function" ? updater(current) : updater;
      saveState(next);
      return next;
    });
  }

  function completeOnboarding({ profile, goals, habit }) {
    const today = localISO(new Date());
    const nextState = {
      version: 2,
      onboardingComplete: true,
      profile,
      habits: [habit],
      goals: goals.map((goalTitle) => ({
        id: uid("goal"),
        title: goalTitle.trim(),
        notes: "",
        completed: false,
        createdAt: today,
        completedAt: null
      }))
    };
    saveState(nextState);
    setState(nextState);
  }

  function addHabit(formData) {
    const habit = createHabitFromForm(formData);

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

  if (!state.onboardingComplete) {
    return <OnboardingScreen onComplete={completeOnboarding} />;
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar__content">
          <div>
            <p className="eyebrow">Private tracker</p>
            <h1>Daily Wins</h1>
            {state.profile?.name && <p className="hello-line">Hi, {state.profile.name}</p>}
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
          <SummaryPill
            icon={<Flame />}
            label="Streak goal"
            value={streakTargetSummary.target ? `${streakTargetSummary.current}/${streakTargetSummary.target}d` : "0d"}
          />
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

            {state.habits.length === 0 ? (
              <EmptyState
                icon={<CalendarDays />}
                title="No habits yet"
                actionLabel="Create habit"
                onAction={() => setIsHabitModalOpen(true)}
              />
            ) : (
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
            )}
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

function OnboardingScreen({ onComplete }) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [goals, setGoals] = useState(["", "", "", "", ""]);
  const [habitForm, setHabitForm] = useState(createBlankHabitForm());
  const filledGoals = goals.map((goal) => goal.trim()).filter(Boolean);
  const canContinueAccount = name.trim().length > 0;
  const canContinueGoals = filledGoals.length >= 5;
  const canFinish =
    habitForm.title.trim().length > 0 &&
    habitForm.frequency.length > 0 &&
    Number(habitForm.targetStreak) > 0;

  function updateGoal(index, value) {
    setGoals((current) => current.map((goal, goalIndex) => (goalIndex === index ? value : goal)));
  }

  function addGoalField() {
    setGoals((current) => [...current, ""]);
  }

  function removeGoalField(index) {
    setGoals((current) => current.filter((_, goalIndex) => goalIndex !== index));
  }

  async function finishOnboarding(event) {
    event.preventDefault();
    if (!canFinish) {
      return;
    }

    const permission = habitForm.reminderEnabled ? await requestReminderPermission() : "default";
    onComplete({
      profile: {
        id: uid("profile"),
        name: name.trim(),
        email: email.trim(),
        createdAt: localISO(new Date())
      },
      goals: filledGoals,
      habit: createHabitFromForm({
        ...habitForm,
        reminderPermission: permission
      })
    });
  }

  return (
    <div className="onboarding-page">
      <main className="onboarding-shell">
        <div className="onboarding-heading">
          <p className="eyebrow">Daily Wins</p>
          <h1>Build your private tracker</h1>
        </div>

        <div className="stepper" aria-label="Setup steps">
          {["Account", "Goals", "Habit"].map((label, index) => (
            <span key={label} className={index <= step ? "active" : ""}>
              {label}
            </span>
          ))}
        </div>

        {step === 0 && (
          <section className="onboarding-panel" aria-labelledby="account-title">
            <div className="panel-title">
              <User aria-hidden="true" />
              <div>
                <p className="eyebrow">Step 1</p>
                <h2 id="account-title">Create account</h2>
              </div>
            </div>
            <div className="onboarding-form">
              <label>
                <span>Name</span>
                <input
                  autoFocus
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Matteo"
                />
              </label>
              <label>
                <span>Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                />
              </label>
              <button
                className="primary-button"
                type="button"
                disabled={!canContinueAccount}
                onClick={() => setStep(1)}
              >
                <ArrowRight aria-hidden="true" />
                Continue
              </button>
            </div>
          </section>
        )}

        {step === 1 && (
          <section className="onboarding-panel" aria-labelledby="goals-setup-title">
            <div className="panel-title">
              <Target aria-hidden="true" />
              <div>
                <p className="eyebrow">Step 2</p>
                <h2 id="goals-setup-title">Add at least five goals</h2>
              </div>
              <span className="completion-badge">{filledGoals.length}/5</span>
            </div>
            <div className="goal-stack">
              {goals.map((goal, index) => (
                <div className="goal-input-row" key={`goal-${index}`}>
                  <label>
                    <span>Goal {index + 1}</span>
                    <input
                      type="text"
                      value={goal}
                      onChange={(event) => updateGoal(index, event.target.value)}
                      placeholder="Write a goal"
                    />
                  </label>
                  {goals.length > 5 && (
                    <button
                      className="icon-button icon-button--danger"
                      type="button"
                      aria-label={`Remove goal ${index + 1}`}
                      title={`Remove goal ${index + 1}`}
                      onClick={() => removeGoalField(index)}
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="button-row">
              <button className="secondary-button" type="button" onClick={addGoalField}>
                <Plus aria-hidden="true" />
                Add goal
              </button>
              <button
                className="primary-button"
                type="button"
                disabled={!canContinueGoals}
                onClick={() => setStep(2)}
              >
                <ArrowRight aria-hidden="true" />
                Continue
              </button>
            </div>
          </section>
        )}

        {step === 2 && (
          <section className="onboarding-panel" aria-labelledby="habit-setup-title">
            <div className="panel-title">
              <CalendarDays aria-hidden="true" />
              <div>
                <p className="eyebrow">Step 3</p>
                <h2 id="habit-setup-title">Create your first habit</h2>
              </div>
            </div>
            <form className="habit-form" onSubmit={finishOnboarding}>
              <HabitFields form={habitForm} onChange={setHabitForm} autoFocus />
              <button className="primary-button" type="submit" disabled={!canFinish}>
                <Check aria-hidden="true" />
                Start tracking
              </button>
            </form>
          </section>
        )}
      </main>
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
  const reminderText = habit.reminder?.enabled ? habit.reminder.time : "Off";

  return (
    <article className="habit-card" style={{ "--accent": habit.color }}>
      <div className="habit-card__header">
        <div>
          <h3>{habit.title}</h3>
          <p>
            Streak: {stats.streak}/{stats.targetStreak}d | Overall: {stats.overall}% | {frequencyText}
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

      <div className="habit-meta-row">
        <span>
          <Bell aria-hidden="true" />
          {reminderText}
        </span>
        <span>
          <Flame aria-hidden="true" />
          {stats.streakProgress}%
        </span>
      </div>

      <div className="target-progress" aria-label={`${habit.title} streak progress`}>
        <div>
          <span>Streak target</span>
          <strong>{stats.streak}/{stats.targetStreak} days</strong>
        </div>
        <div className="progress-meter">
          <span style={{ width: `${stats.streakProgress}%` }} />
        </div>
      </div>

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

function createBlankHabitForm() {
  return {
    title: "",
    details: "",
    frequency: [0, 1, 2, 3, 4],
    color: COLORS[0].value,
    reminderEnabled: false,
    reminderTime: "09:00",
    targetStreak: 7
  };
}

function HabitModal({ onClose, onSubmit }) {
  const [form, setForm] = useState(createBlankHabitForm);
  const canSubmit = form.title.trim() && form.frequency.length > 0 && Number(form.targetStreak) > 0;

  async function handleSubmit(event) {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }

    const permission = form.reminderEnabled ? await requestReminderPermission() : "default";
    onSubmit({ ...form, reminderPermission: permission });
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
          <HabitFields form={form} onChange={setForm} autoFocus />
          <button className="primary-button" type="submit" disabled={!canSubmit}>
            <Plus aria-hidden="true" />
            Create habit
          </button>
        </form>
      </div>
    </div>
  );
}

function HabitFields({ form, onChange, autoFocus = false }) {
  function patchForm(patch) {
    onChange((current) => ({ ...current, ...patch }));
  }

  function toggleDay(dayIndex) {
    onChange((current) => ({
      ...current,
      frequency: current.frequency.includes(dayIndex)
        ? current.frequency.filter((day) => day !== dayIndex)
        : [...current.frequency, dayIndex].sort()
    }));
  }

  return (
    <>
      <label>
        <span>Title</span>
        <input
          autoFocus={autoFocus}
          type="text"
          value={form.title}
          onChange={(event) => patchForm({ title: event.target.value })}
          placeholder="Morning walk"
        />
      </label>

      <label>
        <span>Details</span>
        <textarea
          value={form.details}
          onChange={(event) => patchForm({ details: event.target.value })}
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
              className={form.frequency.includes(index) ? "selected" : ""}
              aria-pressed={form.frequency.includes(index)}
              onClick={() => toggleDay(index)}
            >
              {day}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="split-fields">
        <label>
          <span>Streak goal</span>
          <input
            type="number"
            min="1"
            value={form.targetStreak}
            onChange={(event) => patchForm({ targetStreak: event.target.value })}
          />
        </label>
        <label>
          <span>Reminder time</span>
          <input
            type="time"
            value={form.reminderTime}
            disabled={!form.reminderEnabled}
            onChange={(event) => patchForm({ reminderTime: event.target.value })}
          />
        </label>
      </div>

      <label className="toggle-row">
        <span>
          <Bell aria-hidden="true" />
          Notification reminder
        </span>
        <input
          type="checkbox"
          checked={form.reminderEnabled}
          onChange={(event) => patchForm({ reminderEnabled: event.target.checked })}
        />
      </label>

      <fieldset>
        <legend>Colour</legend>
        <div className="color-picker">
          {COLORS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={form.color === option.value ? "selected" : ""}
              style={{ "--swatch": option.value }}
              aria-label={option.name}
              title={option.name}
              onClick={() => patchForm({ color: option.value })}
            />
          ))}
        </div>
      </fieldset>
    </>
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
      {habits.length === 0 ? (
        <p className="muted-copy">Create a habit to start your streak board.</p>
      ) : (
        <div className="leaderboard">
          {habits.map((habit) => {
            const stats = habitStats[habit.id];
            return (
              <div className="leaderboard-row" key={habit.id} style={{ "--accent": habit.color }}>
                <span className="leaderboard-dot" />
                <div>
                  <strong>{habit.title}</strong>
                  <p>{stats.overall}% overall | {stats.streak}/{stats.targetStreak}d streak</p>
                  <div className="progress-meter progress-meter--small">
                    <span style={{ width: `${stats.streakProgress}%` }} />
                  </div>
                </div>
                <span className="streak-pill">
                  <Flame aria-hidden="true" />
                  {stats.streakProgress}%
                </span>
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}

function EmptyState({ icon, title, actionLabel, onAction }) {
  return (
    <div className="empty-state">
      {icon}
      <h3>{title}</h3>
      <button className="primary-button" type="button" onClick={onAction}>
        <Plus aria-hidden="true" />
        {actionLabel}
      </button>
    </div>
  );
}

export default App;
