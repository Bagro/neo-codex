# Working on NEO Codex

- Phase 0 is documentation only. Obtain explicit owner approval before starting Phase 1.
- Keep the NEO Library strictly read-only. Never create probes, locks, caches, migrations or repairs there. Use synthetic fixtures for tests and temporary libraries for upstream experiments. Leave the upstream repository and existing NEO libraries untouched.
- Use synthetic story data in tests, fixtures, examples and screenshots. Keep private manuscript excerpts, unpublished story details, credentials and personal library data out of committed files. Use disposable libraries and application profiles for automated testing.
- Keep portable authored data and library metadata in the separate NEO Codex Library. Keep machine-specific settings, absolute paths, logs, caches and Electron runtime data in the OS per-user application data directory. Keep authoritative data open, human-readable and easy to diff in Git. Never nest the libraries or let a write follow a link into the source.
- Preserve offline use, Swedish and English parity, and Linux, macOS and Windows support. Keep the product free of manuscript editing, mandatory accounts, cloud dependencies, subscriptions and AI dependencies.
- Keep filesystem access behind small, purpose-specific interfaces. Treat manuscript markup and metadata as external data. Pin upstream references and add a focused fixture when compatibility behavior changes.
- Keep the UI small and recognizably independent. Add dependencies and abstractions when a current requirement needs them. Preserve license notices for any reused code or assets.
- Update the README when setup, run or test instructions change. Record approved architecture decisions in the project documents.

## Agent continuity

- Before beginning work, read this file and the relevant [ai_context/ files](ai_context/DEVELOPMENT_CONTEXT.md). Start with [CURRENT_STATE.md](ai_context/CURRENT_STATE.md) and [AGENT_HANDOFF.md](ai_context/AGENT_HANDOFF.md).
- Agents own and maintain `ai_context/`. Update the relevant files at meaningful checkpoints, before context compaction, before handing work to another agent, and before ending a work session.
- Record completed work, verification results, known issues, pending decisions and recommended next steps. Clearly label approved decisions and proposals.
- Keep entries concise, factual, current and independent of any agent or model provider. Link to authoritative documentation in `docs/` for technical detail. Use the repository and its maintained context as the source of truth across sessions.
- Track every `ai_context/` file in Git. Keep this workflow in the shared Markdown files.
