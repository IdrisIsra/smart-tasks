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
src/schedule/planDay.ts  PLACEHOLDER day planner, to be replaced by the rescheduling engine
src/store/TaskStore.tsx  Task state, saved on device with AsyncStorage, sample day
src/theme/               Palettes and theme provider
```

## Guesses to confirm

- App name "Focusday".
- Importance has four levels: Low, Medium, High, Critical.
- Workdays are Monday to Friday. Deadline default is 17:00 today if that is still ahead on a workday, otherwise 17:00 on the next workday.
- Tag list and defaults (Meeting is fixed, 30 min, Work, High; Work out and Yoga are 60 min Physical Health; and so on).
- Subtasks are light items (title, duration, done) rather than full tasks.
- Co-responsibles are a name and optional email until accounts exist.
- Reminder is "minutes before start" and/or a place, plus a note.
- Cascading follow-up is created as a separate task linked to its parent, 60 minutes after it, and greyed out until the parent is done.
- Day runs 08:00 to 22:00 for the placeholder planner.
- Tasks are stored only on the device for now. No accounts or sync yet.
