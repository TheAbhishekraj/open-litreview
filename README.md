# OpenLitReview

OpenLitReview is a privacy-first, client-side workspace for systematic
literature reviews. Review data stays in browser IndexedDB; PDFs are read in the
browser and are not uploaded. Optional AI uses your own provider key or a local
Ollama instance.

**Live app:** [theabhishekraj.github.io/open-litreview](https://theabhishekraj.github.io/open-litreview/)

## Quickstart

```sh
git clone https://github.com/TheAbhishekraj/open-litreview.git
cd open-litreview
npm install
npm run dev
```

Create a static production build with `npm run build`. The Vite base path is
relative, so the same build works from GitHub Pages and local clones.

## Review workflow

1. **Protocol:** define PICOC, research questions, search strategy, and
   inclusion/exclusion criteria; lock the protocol before intake.
2. **Intake:** search OpenAlex and Crossref, import BibTeX/RIS/CSV records, and
   attach local PDFs by DOI or title without renaming.
3. **Screening:** conduct human-confirmed title/abstract and full-text decisions.
   AI prescreening is advisory; it cannot approve or exclude a paper.
4. **Evidence extraction and quality appraisal:** extract claims with verbatim
   PDF quotes and page numbers. Evidence Lock checks each quote against its page;
   unresolved cells are excluded from synthesis until verified or corrected.
   Kitchenham scores require researcher confirmation.
5. **Organic analytics:** PRISMA 2020 counts, charts, statistics, and tables are
   calculated deterministically from the active review's IndexedDB records.
   Unverified extraction cells are excluded and surfaced in the UI.
6. **Grounded drafting:** optional AI drafting receives only selected verified
   evidence and computed tables. Citation integrity checks compare citations
   with records in the local database.

Use the **Load 5-Paper Demo Project** action to explore the workflow in a
separate project. It does not replace or edit your existing review. The fixture
uses attributed metadata and short page-one excerpts from five published papers;
its prefilled screening decisions and draft quality values are illustrative
only, not real researcher judgments or evidence for a publication.

## Optional AI (BYOK / Ollama)

Open **Settings** and choose a provider:

- **Google Gemini:** use a Gemini API key with an available free-tier model.
- **Groq / OpenAI-compatible:** enter your provider's compatible endpoint and
  API key.
- **Ollama:** run Ollama locally and configure its browser-accessible endpoint,
  normally `http://localhost:11434`. Ollama must allow requests from the app's
  origin.

API keys are stored only in this browser's `localStorage`; they are not placed
in IndexedDB backups or sent to OpenLitReview servers. AI output is always an
unapproved suggestion. All final research decisions and evidence verification
remain with the researcher.

## Privacy and backups

All project records are stored in browser IndexedDB. Use **Export backup** to
download a JSON backup and **Import** to restore or merge records by ID. Keep
your own backup copies; clearing browser storage removes local review data.

## Optional Google Drive Cloud Sync

Google Drive sync is **100% optional** and runs purely in the browser (zero
server, ₹0 hosting cost). OpenLitReview continues to use local IndexedDB by
default without requiring sign-in.

To enable Cloud Sync and the Step 04 Drive PDF Picker:

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or
   select a project.
2. Enable **Google Drive API** and **Google Picker API**.
3. Create an **OAuth 2.0 Web Client ID** (Credentials → Create Credentials →
   OAuth client ID → Web application).
4. Add both **Authorized JavaScript origins**:
   - `https://theabhishekraj.github.io`
   - `http://localhost:5173`
5. (Optional) Create an API Key restricted to the Google Picker API and your
   HTTP referrers if you want the native Google Picker UI.
6. In OpenLitReview, open **Settings → Cloud Sync (Google Drive — Optional)**,
   paste your **Google OAuth 2.0 Web Client ID** (and optional **Picker API
   Key**), and click **Connect Google Drive**.

For self-hosted builds, you may also set `VITE_GOOGLE_CLIENT_ID` and
`VITE_GOOGLE_API_KEY` at build time. The app uses the minimal
`https://www.googleapis.com/auth/drive.file` scope and keeps the OAuth access
token **in memory only** (never persisted to `localStorage` or IndexedDB).

## Cite OpenLitReview

The repository includes a machine-readable [`CITATION.cff`](./CITATION.cff).
You can cite the software as:

> Raj, A. (2026). *OpenLitReview* (Version 1.0.0). MIT License.
> https://github.com/TheAbhishekraj/open-litreview

To mint a DOI, connect this GitHub repository to Zenodo and create a release;
Zenodo can use `CITATION.cff` metadata for the software citation.

## Contributing and license

See [CONTRIBUTING.md](./CONTRIBUTING.md) for setup and contribution guidance.
OpenLitReview is released under the [MIT License](./LICENSE).
