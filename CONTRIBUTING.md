# Contributing to OpenVimcal

Thanks for helping. This is a small project, so the process is light.

## Run it locally

```bash
npm install
npm run demo
```

Open http://localhost:3005/slots. Demo mode uses a fake calendar, so you don't need Google keys to work on the UI.

## Before you open a pull request

```bash
npx tsc --noEmit
npm test
npm run build
```

CI runs the same three checks.

## Guidelines

- Keep it small. No new dependencies unless there's no reasonable way around it.
- One focused change per pull request, with a sentence on why.
- Add a test in `test/` when you change logic in `lib/slots/`.
- Anything guests can type ends up in a Google invite sent from the owner's account. Keep it filtered.
- Never commit keys, tokens or a `.env` file.

## Good first issues

Look for the [good first issue](https://github.com/pratyush-r8/OpenVimcal/labels/good%20first%20issue) label. Comment on an issue before starting on something big so work isn't duplicated.
