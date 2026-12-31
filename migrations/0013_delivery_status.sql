CREATE TABLE attachments(submission TEXT PRIMARY KEY REFERENCES submissions(id) ON DELETE CASCADE,kind TEXT NOT NULL CHECK(kind IN ('jpg','png','pdf')),sha TEXT NOT NULL);
CREATE TABLE file_budget(id INTEGER PRIMARY KEY CHECK(id=1),day INTEGER NOT NULL,bytes INTEGER NOT NULL);
CREATE TABLE file_cleanup(submission TEXT PRIMARY KEY,due INTEGER NOT NULL);
CREATE INDEX file_cleanup_due ON file_cleanup(due);
CREATE TRIGGER discard_attachment AFTER DELETE ON attachments BEGIN
 INSERT OR IGNORE INTO file_cleanup VALUES(OLD.submission,unixepoch()*1000);
END;
CREATE TABLE daily_views(form TEXT REFERENCES forms(id) ON DELETE CASCADE,day INTEGER NOT NULL,views INTEGER NOT NULL,PRIMARY KEY(form,day));
CREATE INDEX views_age ON daily_views(day);
CREATE TABLE digests(project TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,week INTEGER NOT NULL,outcome TEXT NOT NULL);
CREATE TABLE ai_budget(id INTEGER PRIMARY KEY CHECK(id=1),day INTEGER NOT NULL,uses INTEGER NOT NULL);
-- Operational metadata only. Old receipts have no inferred delivery result.
ALTER TABLE deliveries ADD COLUMN diagnostic TEXT;
ALTER TABLE deliveries ADD COLUMN provider_key TEXT;
ALTER TABLE deliveries ADD COLUMN mail_status TEXT;
ALTER TABLE deliveries ADD COLUMN mail_at INTEGER;
CREATE INDEX mail_match ON deliveries(provider_key) WHERE provider_key IS NOT NULL;
CREATE INDEX project_pending ON deliveries(project,due) WHERE state='pending';
CREATE INDEX project_receipt ON submissions(project,created DESC) WHERE test=0 AND deleted IS NULL AND status!='spam';
