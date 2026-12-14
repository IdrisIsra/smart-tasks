# Scheduler engine (v0.1)

Pure TypeScript, no dependencies, no Date objects. It plans one day and replans
it as things happen. The Expo app calls these functions and renders `plan.items`.

```bash
npm install
npm test          # vitest, 34 tests
npm run typecheck
```

## How it works

Times are minutes since midnight of the planned day (9:30 = 570).

- **Fixed blocks first.** Meetings (always) and inflexible tasks with a `fixedStart`
  hold their time. A running task holds `[startedAt, max(plannedEnd, now)]`.
- **Everything else flows around them.** Each task takes the earliest free slot,
  from `now`, inside its category window (`categoryWindows`, e.g. work 9 to 17).
- **Initial order** (`createState` / `buildPlan`): by priority score.
- **Replanning** (`tick`, `startTask`, `completeTask`, `postponeTask`, `addTask`,
  `cancelTask`): keeps the order the person already sees and just re-packs from `now`.
  So overruns push the rest later, finishing early pulls the rest earlier, and a
  missed slot moves to now.
- **Bumping.** If a task does not fit, less important tasks are moved to
  `plan.overflow` (tomorrow) to make room, but only if that actually makes it fit.
- **Postpone** puts the task right behind the next item (task or meeting). If
  nothing follows, 15 minutes later. If the day is full, it lands in overflow.
  Meetings throw `meetings_cannot_be_postponed`.
- **Cascading tasks** sit `cascadeGapMin` (default 60) after their predecessor,
  marked `waiting: true` and cannot be started until it is done. They follow the
  predecessor when it moves, start counting from its real completion time, and are
  dropped if it is cancelled.
- **Warnings**: `deadline_at_risk`, `fixed_conflict` (overlapping meetings),
  `overrun_into_fixed` (running task eats into a meeting).

## Guesses to confirm

1. Priority score = importance x 100, +50 if inflexible, +60 if due today.
2. "Inflexible" without a time = goes first; with a time = pinned like a meeting.
   The person can still postpone a pinned inflexible task; it then floats.
3. Postpone = behind the next item, not "next free gap".
4. A task done without the timer is recorded as having taken its planned duration.
5. New tasks added mid-day go after the existing ones (no reshuffle), even if important.
6. A cascade's 1 hour gap counts from when the predecessor ends.
7. One day at a time; overflow is a list the app offers for tomorrow. No buffers
   between tasks, no splitting a long task into chunks.
