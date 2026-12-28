# Practice site

The real app, screen for screen, on an invented database, so that the team can learn and try things out. Nothing done here can reach the hospital's data:

- **Another build.** `vite.demo.config.ts` replaces the Firebase library and `src/firebase.ts` with a small database that lives in the page (`scripts/manual-shots/shims`,
  shared with the manual's screenshots). The project's address and keys are not in the files. The deploy workflow checks that before anything goes out.
- **Another address.** Its own Firebase Hosting site (`opd-drug-stock-demo`), so it shares no storage, no drafts and no service worker with the real app.
- **No connection out.** The page's own rule (`Content-Security-Policy` in `index.html`) makes the browser refuse any request to another site.
- **Marked everywhere.** A violet strip stands above the app at all times, and every printed form carries "ตัวอย่างจากโหมดฝึก — ข้อมูลสมมติ ห้ามใช้จริง".

What someone practises is kept in the browser of that device only, and starts afresh every day.

| File | What it holds |
| --- | --- |
| `data.ts` | invented drugs, people, three weeks of history, and the files to attach (always counted from today's date) |
| `lessons.ts` | the exercises and how each is recognised as done |
| `Practice.tsx`, `demo.css` | the strip, the list of exercises, the welcome page |
| `store.ts` | fills the database before the app starts, keeps it over a reload |
| `paper.ts` | the mark on printed forms; links into the real project stay shut |

`npm run demo:dev` to work on it, `npm run demo:build` to build `dist-demo/`. When a screen's steps or button names change, read `lessons.ts` again.
When the app starts using another Firestore function, the test `demo/demo.test.ts` says that the in-page database lacks it.
