-- Allow owners to open setup in their browser without transcribing a code.
ALTER TABLE formnyx_setup ADD COLUMN setup_link TEXT;
-- Existing unclaimed deployments will receive a new, origin-bound link.
DELETE FROM formnyx_setup;
