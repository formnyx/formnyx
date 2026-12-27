-- Keep status lookups and stable keyset pagination bounded as activity accumulates.
CREATE INDEX delivery_evidence ON deliveries(destination,updated DESC,id DESC) WHERE state IN ('accepted','unknown','failed');
CREATE INDEX delivery_issues ON deliveries(project,updated DESC,id DESC) WHERE state IN ('failed','unknown');
CREATE INDEX audit_by_project_id ON audit(project,id DESC);
CREATE INDEX version_history ON versions(form,created DESC,id DESC);
