# OpenLitReview

OpenLitReview is a client-side workspace for systematic literature reviews. Review records stay in browser IndexedDB; optional AI keys are stored in browser `localStorage`. JSON backups can be exported and imported from the app.

## Run locally

```sh
npm install
npm run dev
```

Create and production-build a static bundle with `npm run build`. The Vite base path is relative for static hosting.

Phase 1 includes protocol drafting with PICOC and PRISMA-P fields, optional BYOK AI suggestions, local draft persistence, protocol locking, and full-project JSON backup. Other workflow steps are present in navigation for later phases.

Phase 2 adds client-side OpenAlex and Crossref search, PDF text extraction, BibTeX/RIS/CSV imports, DOI/title deduplication, citation snowballing, and PRISMA intake counts.

SheetJS is installed from its official distribution because the stale npm registry package has known vulnerabilities.
