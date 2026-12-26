# OpenLitReview Project Rules

- Stack: React, Vite, TypeScript, Tailwind CSS, Dexie.js (IndexedDB), pdfjs-dist, Recharts, SheetJS, and docx.
- Build a 100% client-side, zero-cost, open-source web app. Do not use a paid backend or server-side PDF storage. Keep all user data in IndexedDB and provide JSON export/import.
- Support zero-cost BYOK AI through the Google Gemini free tier, Groq/OpenAI-compatible free APIs, and local Ollama at `http://localhost:11434`. Store API keys only in browser `localStorage`.
- Follow strict research standards: PICOC, PRISMA-P, PRISMA 2020 counts and diagram, Kitchenham quality appraisal, Human-in-the-Loop approval gates, and Evidence Lock (each extracted claim requires a verified verbatim PDF quote and page number).
- Keep the app portable between live websites and Git clones: set `base: './'` in `vite.config.ts`, use state-based navigation or `HashRouter` (never raw History API paths), and ensure a fresh clone runs with `npm install` followed by `npm run dev`.
