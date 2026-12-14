# Focusday (working name)

Smart time and task management app. Expo SDK 54, React Native 0.81, Expo Router, runs on iOS, Android and web. Light and dark mode follow the system, with a System / Light / Dark switch in Settings.

## Run it

```bash
npm install
npx expo start          # press i, a or w
npm run web             # web only
npm run typecheck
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

## Guesses to confirm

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
- When a task's time comes, its overview opens once by itself while Today is on screen. It opens again only after it is postponed. No phone notifications yet.
- A fixed item whose time passed without being started shows as "Missed" and can be marked done (or, if not a meeting, given a new slot).
- "Move to tomorrow" for tasks that don't fit changes their planned date to tomorrow. Unfinished tasks from earlier days do not carry over by themselves yet.
- The sample day puts the meeting about 45 minutes from now and "Coffee with Sam" about 3 hours from now, so the flow can be tried at any time of day.
- Tasks are stored only on the device for now. No accounts or sync yet.
