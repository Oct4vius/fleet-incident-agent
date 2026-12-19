# Rolling back a deploy

Roll back only when a deploy lines up with the onset and the errors point at the changed code.
A rollback needs human approval. Roll back to `previous_version` and watch error_rate for 10 minutes.
