# High error rate

1. Find when the errors started. Compare error_rate with request_rate: more traffic or more failures?
2. Read the error logs of the service. Note the first error and whether it comes from the service's own code or from a call to something else.
3. Check deploys and config changes to the service shortly before the onset.
4. Check its dependencies (get_incident lists them).
