# Smart Tasks

A time and task management app that plans your day around task flexibility, importance and fixed meetings, and re-plans it as the day changes.

- `app/`: the Expo (React Native) app for iOS, Android and web, with dark mode. See [app/README.md](app/README.md).
- `supabase/migrations/`: database tables and security rules for accounts and sync. Run them in the Supabase SQL editor.
- `scheduler-engine/`: the standalone rescheduling engine in TypeScript, with tests. The app keeps a copy of it in `app/src/engine/`; change the engine here first, then copy it over.

## Quick start

```sh
cd app
npm install
npx expo start        # scan the QR code with Expo Go
npm run build:web     # web build
npm test

cd ../scheduler-engine
npm install
npm test
```
