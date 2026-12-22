# Wallflower privacy checks

Before committing or pushing, review the staged files, outgoing commits, and author and committer metadata. Exclude client information, personal tasks, databases, exports, backups, usernames, private email addresses, user-specific paths, machine names, sensitive system details, API keys, tokens, and other credentials. Use fictional data for tests. Report findings without printing private values.

## Shared project handoff

Read `.codex/HANDOFF.md` if present before project work. Use its summary and the relevant work entry instead of rereading chat histories. Check the actual files and Git state before editing. Respect other chats' in-progress changes. Re-read the relevant entry before updating it so concurrent work is preserved.

Record significant changes, decisions, focused checks and remaining work there. Keep proposals separate from implemented changes. Use one short entry per work item and list exact files for Version Control. Keep this file local, free of sensitive data and out of Git.

Version Control owns staging, commits and pushes unless the user explicitly directs otherwise. Other chats should record readiness in the handoff without suggesting commits or asking to push. A handoff never authorizes Git actions. Version Control should verify scope and privacy independently and record the resulting status in the handoff. Run only tests relevant to the work unless the user requests broader testing.
