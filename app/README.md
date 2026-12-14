# Focusday (working name)

Smart time and task management app. Expo SDK 58, React Native 0.88, Expo Router, runs on iOS, Android and web. Light and dark mode follow the system, with a System / Light / Dark switch in Settings.

## Run it

```bash
npm install
npx expo start          # press i, a or w
npm run web             # web only
npm run typecheck
npm test                # unit tests (repeats, carry-over, notifications, backup)
npm run build:web       # static web build in dist/
```

## Layout

```
src/app/                 routes (Expo Router)
  _layout.tsx            theme + task store providers, root stack
  (tabs)/index.tsx       Today timeline
  (tabs)/tasks.tsx       All tasks, filters by status, category, search
  (tabs)/settings.tsx    Theme switch, data reset
  task/[id].tsx          Task editor ("new" creates a task)
src/model/task.ts        Task type, categories, defaults, deadline rule, cascade helpers
src/model/tagDefaults.ts Tags and the defaults they apply
src/model/recurrence.ts  Repeat rules: which days a repeating task is due, building each day's copy
src/model/rollover.ts    Start-of-day housekeeping: carry-over, skipping missed repeats/meetings, today's repeats
src/notify/              Notifications: plan.ts (what to notify), notifier.ts (phone, expo-notifications),
                         notifier.web.ts (browser), NotificationBridge.tsx (keeps them in step with Today)
src/store/SettingsStore.tsx  Day and work hours, notification settings
src/store/backup.ts      Export / import of all tasks as JSON
src/schedule/timer.ts    Time left on a running task (pauses and +5 min included)
tests/                   Vitest unit tests
  focus/[id].tsx         Focus flow: overview, "Ready?", timer for the task's duration
src/engine/              COPY of ../../scheduler-engine/src (the rescheduling engine). Don't edit here:
                         change the engine package, run its tests, then
                         cp ../../scheduler-engine/src/*.ts src/engine/
src/schedule/adapter.ts  App Task <-> engine Task (ISO dates <-> minutes since midnight), day config
src/schedule/DayPlanProvider.tsx  Runs the engine for today, ticks every 15 s, start/done/postpone actions
src/schedule/time.ts     Time formatting helpers
src/hooks/               useSecondTicker for live timers
src/store/TaskStore.tsx  Task state, saved on device with AsyncStorage, sample day
src/theme/               Palettes and theme provider
src/sync/                Accounts and sync (Supabase):
  config.ts              Project URL and publishable key (safe to ship; override with EXPO_PUBLIC_SUPABASE_URL/_KEY)
  supabase.ts            The Supabase client, session kept in AsyncStorage
  AuthProvider.tsx       Email + password sign-in, sign-up, password reset
  merge.ts               Change stamps, delete markers, newest-change-wins merge (unit tested)
  SyncProvider.tsx       Sync rounds, first-time move of device tasks, sign-out
  SyncStatusCard.tsx     Account status card and the "your account already has tasks" choice
src/app/account.tsx      Account screen (sign in / create account / forgot password, sync status)
../supabase/migrations/  Database tables and security rules
```

## How Today works

Today is planned by the rescheduling engine. The task store is the source of
truth; on every change (and every 15 seconds) today's tasks are converted to
the engine's format and re-planned, keeping the order already shown. Starting,
finishing and postponing go through the engine's actions and are written back
to the task (`startedAt`, `completedAt`, `notBefore`, `postponeCount`).

- Running long pushes everything after it; finishing early pulls it in.
- "Not now" puts the task behind the next item. Meetings never move.
- Cascading follow-ups are locked until the task before them is done.
- Tasks that no longer fit go to "Doesn't fit today" with a Move to tomorrow button.
- "Re-plan the rest of today by priority" drops the kept order and plans again.

## Repeating tasks, carry-over and notifications

- A task with a repeat rule is the "repeating task". It is not planned itself; each
  day it is due, a copy for that day is put on the plan. Editing the repeating task
  updates copies that haven't started. Deleting a copy skips it for that day.
- When a new day starts (or the app opens on a new day), unfinished tasks from
  earlier days move to today, with a notice on Today. Missed copies of repeating
  tasks and past meetings are let go instead of piling up.
- Phones get a notification when each task's time comes, and a heads-up before it
  (5 minutes by default, or the task's own reminder). Tapping one opens the focus
  card. On the web the browser shows them, but only while the page is open.

## Accounts and sync

- Sign in from Settings > Account. Email and password for now; Apple and Google sign-in come later (they need App Store and Google Cloud setup).
- The app always works from the copy on the device, so it works offline. While signed in it sends changes about 1.5 s after each edit, every minute, when the app comes back to the foreground or the browser is back online, and right away when another device changes something (Supabase Realtime).
- Each task is one row in `tasks` with the whole task as JSON. Conflicts: the newest change to a task wins, judged by the device's clock. Deletes are kept as `deleted = true` rows so other devices hear about them.
- First sign-in on a device: if the account is empty, the device's tasks move into it. If both have tasks, the person picks "Use my account's tasks" or "Add this device's tasks to my account".
- Signing out sends what it can, then clears tasks from the device (they stay in the account). Settings (day and work hours, notifications) sync too; the theme stays per device.
- A repeating task's daily copy now has a fixed id (`<series id>@<day>`), so two devices that both create today's copy end up with one.
- The database setup is `supabase/migrations/20261214150000_accounts_and_sync.sql` at the repository root. Paste it into the Supabase SQL editor and run it once (running it again is harmless). It was tested against a local Postgres 16 with Supabase's `auth` schema stubbed, not against the live project.
- `task_members` exists for sharing tasks with co-responsibles later: a member can already read a task they are on. Nothing in the app uses it yet.

## Guesses to confirm

- Sync: newest change wins per whole task (not per field), using device clocks. Two people editing different fields of the same task at the same time would lose one edit; fine for one person on several devices.
- Sign-up keeps Supabase's default "Confirm email" step. For quicker testing it can be turned off in Supabase under Authentication > Sign In / Providers > Email.
- Signing out clears the device's tasks rather than keeping a signed-out copy.

- App name "Focusday".
- Importance has four levels: Low, Medium, High, Critical.
- Workdays are Monday to Friday. Deadline default is 17:00 today if that is still ahead on a workday, otherwise 17:00 on the next workday.
- Tag list and defaults (Meeting is fixed, 30 min, Work, High; Work out and Yoga are 60 min Physical Health; and so on).
- Subtasks are light items (title, duration, done) rather than full tasks.
- Co-responsibles are a name and optional email until accounts exist.
- Reminder is "minutes before start" and/or a place, plus a note.
- Cascading follow-up is created as a separate task linked to its parent, 60 minutes after it, and greyed out until the parent is done.
- Day runs 08:00 to 22:00. Work tasks are only placed between 09:00 and 17:00; other categories anywhere in the day (src/schedule/adapter.ts).
- A task counts as a meeting when it has the Meeting tag and a fixed time. Meetings can't be postponed; other fixed tasks can, and then float.
- When a task's time comes, its overview opens once by itself while Today is on screen. It opens again only after it is postponed.
- Notifications: one when each task starts plus a heads-up 5 minutes before (Settings can change or turn off both). A task's own reminder replaces the heads-up. Up to 40 are scheduled at a time.
- "x times a week/month" is paced evenly across the allowed days (weeks start Monday): 3 a week on any day gives Mon, Wed, Fri, and a missed day is caught up the next day. "Every x days" counts from the start day. "Every x hours" makes several copies a day from the task's time (or the start of the day), each free to move later. No days picked means any day.
- A repeating task's deadline isn't copied to each day's copy.
- Carry-over keeps a task's postpone count and fixed time. A timer left running on an earlier day is dropped.
- Pause: the rest of the day moves later while paused. After 5 minutes of pause the app suggests saving the rest for later.
- "Partly done" marks the task done and adds "<task> (rest)" for the time left, rounded to 5 minutes (15 minutes if the planned time was used up), with the unticked checklist items.
- After 3 postpones the focus card offers to shrink the task to half (not below 5 min), move it to tomorrow, or drop it.
- "Make room" on a deadline warning moves the least important flexible task planned before it (without its own deadline) to tomorrow.
- Category windows: only Work has one (work hours). The spec's other windows (Home and Social evenings, and so on) are not applied yet.
- A fixed item whose time passed without being started shows as "Missed" and can be marked done (or, if not a meeting, given a new slot).
- "Move to tomorrow" for tasks that don't fit changes their planned date to tomorrow (a repeating task's copy is skipped instead).
- The sample day puts the meeting about 45 minutes from now and "Coffee with Sam" about 3 hours from now, so the flow can be tried at any time of day.
- Tasks live on the device and, once signed in, sync to the account (see "Accounts and sync"). The backup export and import in Settings still works as an extra copy.

## Not built yet

- Sign in with Apple and Google; sharing tasks with other accounts (the table is ready).
- Subscription and the free tier's limits (needs App Store, Play and Stripe accounts).
- Place-based reminders, AI, integrations, shared meetings (later phases).
