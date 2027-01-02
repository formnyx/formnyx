-- NULL subscribes to the project, [] pauses delivery. Legacy recipients keep their scope.
ALTER TABLE destinations ADD COLUMN forms_json TEXT;
ALTER TABLE destinations ADD COLUMN nickname TEXT;
ALTER TABLE destinations ADD COLUMN recipient_key TEXT;
ALTER TABLE destinations ADD COLUMN routing_rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE destinations ADD COLUMN digest_owner INTEGER NOT NULL DEFAULT 1;
DROP INDEX one_channel;
CREATE UNIQUE INDEX one_slack ON destinations(project) WHERE channel='slack' AND state!='disabled';
CREATE UNIQUE INDEX one_recipient ON destinations(project,recipient_key) WHERE channel='email' AND state!='disabled';
CREATE INDEX project_targets ON destinations(project,channel,state);
DROP TRIGGER notify_submission;
CREATE TRIGGER notify_submission AFTER INSERT ON submissions WHEN NEW.test=0 BEGIN
 INSERT INTO deliveries(id,project,destination,submission,due,updated)
 SELECT lower(hex(randomblob(16))),NEW.project,id,NEW.id,NEW.created,NEW.created FROM destinations
 WHERE project=NEW.project AND state='active' AND (forms_json IS NULL OR NEW.form IN (SELECT value FROM json_each(forms_json)));
END;
CREATE TRIGGER reroute AFTER UPDATE OF forms_json ON destinations WHEN NEW.forms_json IS NOT NULL BEGIN
 UPDATE deliveries SET state='cancelled',updated=unixepoch()*1000 WHERE destination=NEW.id AND state='pending'
 AND NOT EXISTS(SELECT 1 FROM submissions s WHERE s.id=deliveries.submission AND s.form IN (SELECT value FROM json_each(NEW.forms_json)));
END;
CREATE INDEX recent_delivery_usage ON deliveries(updated,state);
CREATE INDEX receipt_usage ON submissions(created) WHERE test=0 AND deleted IS NULL;
