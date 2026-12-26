# OpenLitReview

OpenLitReview is a client-side workspace for systematic literature reviews. Review records stay in browser IndexedDB; optional AI keys are stored in browser `localStorage`. JSON backups can be exported and imported from the app.

## Run locally

```sh
npm install
npm run dev
```

Create and production-build a static bundle with `npm run build`. The Vite base path is relative for static hosting.

Phase 1 includes protocol drafting with PICOC and PRISMA-P fields, optional BYOK AI suggestions, local draft persistence, protocol locking, and full-project JSON backup. Other workflow steps are present in navigation for later phases.

Phase 2 adds client-side OpenAlex and Crossref search, PDF text extraction and bulk auto-attachment by normalized DOI/title, searchable linking for unmatched PDFs, BibTeX/RIS/CSV imports, citation snowballing, and PRISMA intake counts. Stage B also links directly to available OA PDFs and DOI landing pages.

Phase 3 adds human-confirmed title/abstract and full-text screening with AI pre-screen suggestions, PDF attachment, auditable AI agreement and overrides, configurable extraction columns, page-quote evidence verification, and a human-confirmed Kitchenham quality rubric. Unmatched evidence is blocked from synthesis until it is corrected or manually verified.

SheetJS is installed from its official distribution because the stale npm registry package has known vulnerabilities.
