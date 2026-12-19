# Upstream dependency outage

1. Find where the failing calls go: connection refused, timeouts, an open circuit breaker.
2. Check whether other callers of the same dependency fail too.
3. Check the dependency's own logs and metrics.
4. Fix the dependency, not the caller. Restarting a service needs human approval.
