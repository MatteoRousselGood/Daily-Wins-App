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
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Mail,
  Minus,
  Plus,
  ShieldCheck,
  Target,
  Trash2,
  Trophy,
  User,
  X
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "./lib/supabase.js";

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const HABIT_STATUS = ["done", "missed", "skip"];
const AUTH_STORAGE_KEY = "daily-wins-auth-state-v1";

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

function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

function normalizeAccount(account) {
  const data = normalizeState(account.data || {});
  return {
    id: account.id || uid("account"),
    name: account.name || data.profile?.name || "",
    email: normalizeEmail(account.email || data.profile?.email || ""),
    passwordHash: account.passwordHash || "",
    passwordSalt: account.passwordSalt || "",
    twoStep: {
      enabled: true,
      email: normalizeEmail(account.twoStep?.email || account.email || data.profile?.email || ""),
      verifiedAt: account.twoStep?.verifiedAt || null
    },
    data
  };
}

function createInitialAuthState() {
  return {
    version: 3,
    activeAccountId: null,
    accounts: []
  };
}

function normalizeAuthState(savedState) {
  if (!savedState || typeof savedState !== "object") {
    return createInitialAuthState();
  }

  const accounts = Array.isArray(savedState.accounts)
    ? savedState.accounts.map(normalizeAccount).filter((account) => account.email)
    : [];
  const activeAccountExists = accounts.some((account) => account.id === savedState.activeAccountId);

  return {
    version: 3,
    activeAccountId: activeAccountExists ? savedState.activeAccountId : null,
    accounts
  };
}

function loadAuthState() {
  try {
    const saved = localStorage.getItem(AUTH_STORAGE_KEY);
    return saved ? normalizeAuthState(JSON.parse(saved)) : createInitialAuthState();
  } catch {
    return createInitialAuthState();
  }
}

function saveAuthState(nextState) {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(nextState));
}

function createSalt() {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    bytes.forEach((_, index) => {
      bytes[index] = Math.floor(Math.random() * 256);
    });
  }

  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hashPassword(email, password, salt) {
  const normalizedEmail = normalizeEmail(email);
  const value = `${salt}:${normalizedEmail}:${password}`;

  if (typeof crypto === "undefined" || !crypto.subtle) {
    let hash = 0;
    for (let index = 0; index < value.length; index += 1) {
      hash = (hash << 5) - hash + value.charCodeAt(index);
      hash |= 0;
    }
    return `fallback-${Math.abs(hash).toString(16)}`;
  }

  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function generateEmailCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function maskEmail(email) {
  const [name, domain] = email.split("@");
  if (!domain) {
    return email;
  }

  const visibleName = name.length <= 2 ? name : `${name.slice(0, 2)}...`;
  return `${visibleName}@${domain}`;
}

function buildEmailCodeHref(email, code) {
  const subject = encodeURIComponent("Daily Wins verification code");
  const body = encodeURIComponent(`Your Daily Wins verification code is ${code}.`);
  return `mailto:${encodeURIComponent(email)}?subject=${subject}&body=${body}`;
}

function isScheduled(habit, date) {
  return habit.frequency.includes(mondayIndex(date));
}

function getHabitStartDate(habit) {
  const createdAt = habit.createdAt || localISO(new Date());
  const recordDates = Object.keys(habit.records || {}).sort();
  const firstRecordDate = recordDates[0];
  return fromISO(firstRecordDate && firstRecordDate < createdAt ? firstRecordDate : createdAt);
}

function scheduledDatesSince(habit, endDate = new Date()) {
  const dates = [];
  let cursor = getHabitStartDate(habit);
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
  const createdAt = localISO(getHabitStartDate(habit));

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
  const [authState, setAuthState] = useState(createInitialAuthState);
  const [authLoading, setAuthLoading] = useState(true);
  const [activeView, setActiveView] = useState("habits");
  const [weekStart, setWeekStart] = useState(startOfWeek(new Date()));
  const [isHabitModalOpen, setIsHabitModalOpen] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState("");
  const [newGoalNotes, setNewGoalNotes] = useState("");
  const activeAccount = useMemo(
    () => authState.accounts.find((account) => account.id === authState.activeAccountId) || null,
    [authState.accounts, authState.activeAccountId]
  );
  const state = activeAccount?.data || createInitialState();

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthLoading(false);
      return undefined;
    }

    let alive = true;
    const loadUser = async (user) => {
      if (!user) {
        if (alive) {
          setAuthState(createInitialAuthState());
          setAuthLoading(false);
        }
        return;
      }

      const { data, error } = await supabase
        .from("user_data")
        .select("data")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) {
        console.error("Could not load tracker data", error);
      }
      if (!alive) return;

      let accountData = normalizeState(data?.data || {
        ...createInitialState(),
        profile: { name: user.user_metadata?.name || "", email: user.email || "" }
      });
      try {
        const pending = JSON.parse(localStorage.getItem("daily-wins-pending-onboarding") || "null");
        if (pending?.email === (user.email || "").toLowerCase()) {
          accountData = normalizeState(pending.data);
          await supabase.from("user_data").upsert({ user_id: user.id, data: accountData });
          localStorage.removeItem("daily-wins-pending-onboarding");
        }
      } catch {
        localStorage.removeItem("daily-wins-pending-onboarding");
      }
      const account = {
        id: user.id,
        email: user.email || "",
        name: user.user_metadata?.name || user.email || "",
        data: accountData
      };
      setAuthState({ version: 4, activeAccountId: user.id, accounts: [account] });
      setAuthLoading(false);
    };

    supabase.auth.getSession().then(({ data: { session } }) => loadUser(session?.user));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      loadUser(session?.user);
    });
    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!activeAccount || authLoading || !isSupabaseConfigured) return;
    const timer = window.setTimeout(async () => {
      const { error } = await supabase.from("user_data").upsert({
        user_id: activeAccount.id,
        data: activeAccount.data,
        updated_at: new Date().toISOString()
      });
      if (error) console.error("Could not save tracker data", error);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [activeAccount, authLoading]);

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
    if (!activeAccount || typeof window === "undefined" || !("Notification" in window)) {
      return undefined;
    }

    const timer = window.setInterval(() => {
      const now = new Date();
      const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(
        now.getMinutes()
      ).padStart(2, "0")}`;
      const today = localISO(now);

      setAuthState((current) => {
        const accountIndex = current.accounts.findIndex(
          (account) => account.id === current.activeAccountId
        );
        if (accountIndex === -1) {
          return current;
        }

        const activeData = current.accounts[accountIndex].data;
        let changed = false;
        const habits = activeData.habits.map((habit) => {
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

        const accounts = current.accounts.map((account, index) =>
          index === accountIndex
            ? { ...account, data: { ...account.data, habits } }
            : account
        );
        const next = { ...current, accounts };
        saveAuthState(next);
        return next;
      });
    }, 60000);

    return () => window.clearInterval(timer);
  }, [activeAccount]);

  function updateState(updater) {
    setAuthState((current) => {
      const accountIndex = current.accounts.findIndex(
        (account) => account.id === current.activeAccountId
      );

      if (accountIndex === -1) {
        return current;
      }

      const currentData = current.accounts[accountIndex].data;
      const nextData = typeof updater === "function" ? updater(currentData) : updater;
      const accounts = current.accounts.map((account, index) =>
        index === accountIndex ? { ...account, data: nextData } : account
      );
      const next = { ...current, accounts };
      return next;
    });
  }

  async function completeOnboarding({ profile, password, twoStepEnabled, goals, habit }) {
    const today = localISO(new Date());
    const email = normalizeEmail(profile.email);
    const accountData = {
      version: 2,
      onboardingComplete: true,
      profile: {
        ...profile,
        email
      },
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
    localStorage.setItem("daily-wins-pending-onboarding", JSON.stringify({ email, data: accountData }));
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { name: profile.name }, emailRedirectTo: window.location.origin }
    });
    if (error) throw error;
    if (data.session) {
      const { error: saveError } = await supabase.from("user_data").upsert({
        user_id: data.user.id,
        data: accountData
      });
      if (saveError) throw saveError;
      localStorage.removeItem("daily-wins-pending-onboarding");
    }
  }

  function signOut() {
    supabase.auth.signOut();
    setAuthState(createInitialAuthState());
    setActiveView("habits");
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
        if (habit.id !== habitId || !isScheduled(habit, date)) {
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

  if (!activeAccount) {
    if (authLoading) return <div className="onboarding-page"><main className="onboarding-shell"><p>Loading your account...</p></main></div>;
    return (
      <AuthScreen
        accounts={[]}
        onCreateAccount={completeOnboarding}
      />
    );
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
          <button
            className="icon-button icon-button--light"
            type="button"
            aria-label="Sign out"
            title="Sign out"
            onClick={signOut}
          >
            <LogOut aria-hidden="true" />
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

function AuthScreen({ onCreateAccount }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  if (mode === "create") {
    return (
      <OnboardingScreen
        onComplete={onCreateAccount}
        onShowLogin={() => setMode("login")}
      />
    );
  }

  async function handleLogin(event) {
    event.preventDefault();
    setError("");

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: normalizeEmail(email), password
    });
    if (signInError) setError(signInError.message);
  }

  return (
    <div className="onboarding-page">
      <main className="onboarding-shell">
        <div className="onboarding-heading">
          <p className="eyebrow">Daily Wins</p>
          <h1>Log in to your tracker</h1>
        </div>

        <section className="onboarding-panel" aria-labelledby="login-title">
          <div className="panel-title">
            <Lock aria-hidden="true" />
            <div>
              <p className="eyebrow">Account</p>
              <h2 id="login-title">Welcome back</h2>
            </div>
          </div>

            <form className="onboarding-form" onSubmit={handleLogin}>
              <label>
                <span>Email</span>
                <input
                  autoFocus
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                />
              </label>
              <PasswordField
                label="Password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Password"
              />
              {error && <p className="form-error">{error}</p>}
              {message && <p role="status">{message}</p>}
              <button className="primary-button" type="submit" disabled={!email.trim() || !password}>
                <ArrowRight aria-hidden="true" />
                Log in
              </button>
              <button className="secondary-button" type="button" onClick={async () => {
                const { error: oauthError } = await supabase.auth.signInWithOAuth({
                  provider: "github", options: { redirectTo: window.location.origin }
                });
                if (oauthError) setError(oauthError.message);
              }}>
                Continue with GitHub
              </button>
              <button className="secondary-button" type="button" onClick={async () => {
                setError(""); setMessage("");
                const { error: resetError } = await supabase.auth.resetPasswordForEmail(normalizeEmail(email));
                if (resetError) setError(resetError.message);
                else setMessage("Password reset email sent if that account exists.");
              }} disabled={!email.trim()}>Forgot password?</button>
            </form>

          <div className="auth-switch">
            <button className="secondary-button" type="button" onClick={() => setMode("create")}>
              <Plus aria-hidden="true" />
              Create account
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}

function OnboardingScreen({ existingEmails = [], onComplete, onShowLogin }) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [twoStepEnabled, setTwoStepEnabled] = useState(true);
  const [emailCode, setEmailCode] = useState("");
  const [enteredEmailCode, setEnteredEmailCode] = useState("");
  const [goals, setGoals] = useState(["", "", "", "", ""]);
  const [habitForm, setHabitForm] = useState(createBlankHabitForm());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmationSent, setConfirmationSent] = useState(false);
  const filledGoals = goals.map((goal) => goal.trim()).filter(Boolean);
  const normalizedEmail = normalizeEmail(email);
  const emailAlreadyExists = existingEmails.includes(normalizedEmail);
  const emailLooksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail);
  const canContinueAccount =
    name.trim().length > 0 &&
    emailLooksValid &&
    password.length >= 8 &&
    password === confirmPassword &&
    !emailAlreadyExists;
  const canContinueVerification =
    !twoStepEnabled || (emailCode.length === 6 && enteredEmailCode.trim() === emailCode);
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

  function continueFromAccount() {
    if (!canContinueAccount) {
      return;
    }

    setStep(2);
  }

  async function finishOnboarding(event) {
    event.preventDefault();
    if (!canFinish) {
      return;
    }

    if (confirmationSent) return;

    const permission = habitForm.reminderEnabled ? await requestReminderPermission() : "default";
    setSaving(true);
    setError("");
    try {
      await onComplete({
      profile: {
        id: uid("profile"),
        name: name.trim(),
        email: normalizedEmail,
        createdAt: localISO(new Date())
      },
      password,
      twoStepEnabled,
      goals: filledGoals,
      habit: createHabitFromForm({
        ...habitForm,
        reminderPermission: permission
      })
      });
      setConfirmationSent(true);
    } catch (submitError) {
      setError(submitError.message || "Could not create your account. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  if (confirmationSent) {
    return (
      <div className="onboarding-page">
        <main className="onboarding-shell">
          <section className="onboarding-panel">
            <p className="eyebrow">Check your inbox</p>
            <h1>Confirm your email</h1>
            <p>Use the confirmation link from Supabase to finish creating your account, then sign in.</p>
            {onShowLogin && <button className="secondary-button" type="button" onClick={onShowLogin}>Back to log in</button>}
          </section>
        </main>
      </div>
    );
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
            <span key={label} className={index <= Math.max(0, step - 1) ? "active" : ""}>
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
              <PasswordField
                label="Password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 8 characters"
              />
              <PasswordField
                label="Confirm password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Repeat password"
              />
              <p className="helper-copy">Supabase will send an email confirmation link to verify your account.</p>
              {emailAlreadyExists && <p className="form-error">An account already uses that email.</p>}
              {password && password.length < 8 && <p className="form-error">Password needs at least 8 characters.</p>}
              {confirmPassword && password !== confirmPassword && <p className="form-error">Passwords do not match.</p>}
              <button
                className="primary-button"
                type="button"
                disabled={!canContinueAccount}
                onClick={continueFromAccount}
              >
                <ArrowRight aria-hidden="true" />
                Continue
              </button>
              {onShowLogin && (
                <button className="secondary-button" type="button" onClick={onShowLogin}>
                  <Lock aria-hidden="true" />
                  Log in
                </button>
              )}
            </div>
          </section>
        )}

        {step === 1 && (
          <section className="onboarding-panel" aria-labelledby="verify-title">
            <div className="panel-title">
              <Mail aria-hidden="true" />
              <div>
                <p className="eyebrow">Step 2</p>
                <h2 id="verify-title">Verify email</h2>
              </div>
            </div>
            <div className="onboarding-form">
              <EmailCodeDelivery
                email={normalizedEmail}
                code={emailCode}
                onRegenerate={() => {
                  setEmailCode(generateEmailCode());
                  setEnteredEmailCode("");
                }}
              />
              <label>
                <span>Enter email code</span>
                <input
                  autoFocus
                  inputMode="numeric"
                  value={enteredEmailCode}
                  onChange={(event) => setEnteredEmailCode(event.target.value)}
                  placeholder="000000"
                />
              </label>
              {enteredEmailCode && !canContinueVerification && (
                <p className="form-error">That code does not match.</p>
              )}
              <div className="button-row">
                <button className="secondary-button" type="button" onClick={() => setStep(0)}>
                  <ChevronLeft aria-hidden="true" />
                  Back
                </button>
                <button
                  className="primary-button"
                  type="button"
                  disabled={!canContinueVerification}
                  onClick={() => setStep(2)}
                >
                  <ShieldCheck aria-hidden="true" />
                  Verify
                </button>
              </div>
            </div>
          </section>
        )}

        {step === 2 && (
          <section className="onboarding-panel" aria-labelledby="goals-setup-title">
            <div className="panel-title">
              <Target aria-hidden="true" />
              <div>
                <p className="eyebrow">Step 3</p>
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
                onClick={() => setStep(3)}
              >
                <ArrowRight aria-hidden="true" />
                Continue
              </button>
            </div>
          </section>
        )}

        {step === 3 && (
          <section className="onboarding-panel" aria-labelledby="habit-setup-title">
            <div className="panel-title">
              <CalendarDays aria-hidden="true" />
              <div>
                <p className="eyebrow">Step 4</p>
                <h2 id="habit-setup-title">Create your first habit</h2>
              </div>
            </div>
            <form className="habit-form" onSubmit={finishOnboarding}>
              <HabitFields form={habitForm} onChange={setHabitForm} autoFocus />
              {error && <p className="form-error" role="alert">{error}</p>}
              <button className="primary-button" type="submit" disabled={!canFinish || saving}>
                <Check aria-hidden="true" />
                {saving ? "Creating account..." : "Start tracking"}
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

function EmailCodeDelivery({ email, code, onRegenerate }) {
  return (
    <div className="email-code-card">
      <Mail aria-hidden="true" />
      <div>
        <span>{maskEmail(email)}</span>
        <strong>Email code ready</strong>
      </div>
      <a className="secondary-button email-link" href={buildEmailCodeHref(email, code)}>
        <Mail aria-hidden="true" />
        Open email app
      </a>
      {onRegenerate && (
        <button className="secondary-button" type="button" onClick={onRegenerate}>
          <ArrowRight aria-hidden="true" />
          New code
        </button>
      )}
    </div>
  );
}

function PasswordField({ label, value, onChange, placeholder }) {
  const [visible, setVisible] = useState(false);

  return (
    <label className="password-label">
      <span>{label}</span>
      <div className="password-field">
        <input
          aria-label={label}
          type={visible ? "text" : "password"}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
        />
        <button
          className="icon-button"
          type="button"
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
          title={visible ? `Hide ${label}` : `Show ${label}`}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </button>
      </div>
    </label>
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
          const disabled = !scheduled || isFuture(date);
          const labelStatus = status || (scheduled ? "not marked" : "not scheduled");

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
            <h2 id="new-habit-title">Add habit</h2>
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
