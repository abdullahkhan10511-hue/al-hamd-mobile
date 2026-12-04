# Rules for this project (AL-HAMD SHOP)
- DATA SAFETY (top priority): Never drop/truncate/re-seed/bulk-delete anything. Never delete, move or overwrite uploads, persistent_uploads, data/, alhamd_data or _security_backups. Never connect to the live database (its credentials will never be given). Never UPDATE or DELETE existing live rows. Schema changes only as additive idempotent .sql files (CREATE TABLE IF NOT EXISTS / ADD COLUMN IF NOT EXISTS / ADD INDEX IF NOT EXISTS) that the owner runs manually in phpMyAdmin after a backup. If unsure, STOP and ask.
- Work only on branch release-1. Never push, never touch main, never force-push, never run git reset --hard, git clean or git checkout that discards changes.
- Do NOT add 2FA.
- Owner decision: customers can order products even when stock is 0.
- Testing only on a local test database with fake data.
- At the end of every task: npm run build, lint and tests must pass; give a report per item with the files changed.

@AGENTS.md
