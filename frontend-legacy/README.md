# frontend-legacy

`nextjs-suite/` is a Next.js 15 + shadcn/ui scaffold titled "AI/ML Application Suite" ("disease recognition and animal detection platform"). It was mixed into this repository's root together with the apple project's own files. It is unrelated to AppleO's orchard dashboard (now in `../frontend/`) and cannot build: its pages import `@/components/ui/*`, `@/components/theme-provider` and `@/lib/api`, but those folders were flattened away (the UI primitives are here as loose files) and `lib/api` is missing. `package-lock.json` and `tsconfig.json` belong to it.

It is kept only so that nothing is lost in the restructure. Delete it, or move it to its own repository, once you have confirmed nothing in it is needed.
