# Database connection pressure

1. Compare db_connections on the database with its max_connections.
2. Look for "too many clients" errors in the database and pool timeouts in its callers.
3. Scaling callers up opens more connections and makes it worse.
4. Restarting the service that holds the most connections needs human approval.
