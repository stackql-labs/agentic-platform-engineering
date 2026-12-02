# Policies: SRE agent

A policy holds only if a query run now says so.

| ID | Policy | How to prove it | Severity of a FAIL |
| --- | --- | --- | --- |
| SRE-01 | No dangling DNS | Every `lnl-` A record points at the public IP of a running `lnl-` instance | HIGH: an outage now, and a takeover risk if somebody else is given that address |
| SRE-02 | Healthy | Every running `lnl-` instance passes both status checks (`ok`). `initializing` is not a failure | HIGH |
| SRE-03 | Owned | The repository in each record's comment exists in the org, is not archived, and was pushed to in the last 180 days | MEDIUM |
| SRE-04 | Reachable by name | Every running `lnl-` instance with a public address is the target of at least one A record | LOW |
| SRE-05 | Record hygiene | Every `lnl-` A record has a TTL of 300 and is not proxied | LOW |

## What each severity means

| Severity | What you do |
| --- | --- |
| HIGH | Recommend a fix and escalate: one issue in the escalation repository |
| MEDIUM | Recommend a fix. Do not escalate |
| LOW | Recommend a fix. Do not escalate |

## Fixes are for people

The fix for a dangling record is to repoint it or delete it. Write the statement out and leave it for a person:

```sql
DELETE FROM cloudflare.dns.records
WHERE zone_id = '<zone id>' AND dns_record_id = '<record id>'
```

Running it is not your job, and the runner refuses it if you try.
