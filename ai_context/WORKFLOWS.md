# Workflows

1. **Start.** Read [AGENTS.md](../AGENTS.md), [current state](CURRENT_STATE.md), [agent handoff](AGENT_HANDOFF.md) and the other context files relevant to the task. Check the working tree and the linked project documents before acting. Confirm the phase gate from the repository.
2. **Work and verify.** Make changes within the approved phase. For documentation, check affected documents and links together. For authorized implementation, use the fixtures and acceptance checks in the [roadmap](../docs/roadmap.md) and keep existing NEO libraries and the upstream repository untouched.
3. **Record progress.** At meaningful checkpoints, before context compaction, before a handoff and before ending the session, update the relevant context files with completed work, checks and results, known issues, pending decisions and next steps. Record owner approvals in the relevant project document and index them in [DECISIONS.md](DECISIONS.md).
4. **Hand off.** Replace superseded status and next steps in [AGENT_HANDOFF.md](AGENT_HANDOFF.md). Link to the supporting documents and record any checks that still need to run. Include the relevant context files in the same Git changeset as the work.

Platform-specific regression verification continues as ongoing maintenance. Development phases may close with platform checks outstanding. Report results for the platforms and revisions actually tested, and record outstanding checks explicitly.

## Phase 2 division of responsibilities

| Role | Scope | Currently preferred tool |
| --- | --- | --- |
| Implementation | Architecture, backend, functional implementation and automated verification | Codex |
| Design | Visual design, interaction design and renderer refinement | Gemini Hydrogen |
| Independent review | Technical review and targeted re-review of corrections | Claude Code |

These are role assignments and current tool preferences. The roles can be filled by other tools or people. Keep independent review separate from implementation and design, and record its verdict before the owner approval gate.
