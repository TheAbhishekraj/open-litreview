# Contributing to OpenLitReview

Thank you for helping improve OpenLitReview. Contributions should preserve its
client-side, privacy-first design and its research-integrity safeguards.

## Development setup

```sh
git clone https://github.com/TheAbhishekraj/open-litreview.git
cd open-litreview
npm install
npm run dev
```

Before opening a pull request, run:

```sh
npm run build
git diff --check
```

## Contribution guidelines

- Keep review data in browser IndexedDB. Do not add a paid backend, server-side
  PDF storage, telemetry, or remote persistence.
- Keep API keys in browser `localStorage`; never add keys or credentials to
  source, logs, backups, or issues.
- Keep analytics deterministic and derived from the active project's
  human-verified IndexedDB records. Do not hardcode or generate research counts,
  percentages, statistics, or chart values.
- Preserve Evidence Lock: claims entering synthesis require a quote that matches
  the cited PDF page or an explicit human verification.
- Preserve human approval gates for protocol, screening, and quality decisions.
- Keep static hosting portable: retain `base: './'` and avoid raw History API
  routes.
- Add focused tests for new behavior and update user-facing documentation when
  workflows change.

## Pull requests

Use a descriptive title, explain the user-visible behavior and research-integrity
impact, and include build/test results. Keep changes focused and avoid committing
personal review data or generated local files.

## License

By contributing, you agree that your contributions are released under the
repository's MIT License.
