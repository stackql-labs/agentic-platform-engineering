# Policies: sre agent

| ID | Policy | How to prove it | Severity of a FAIL |
| --- | --- | --- | --- |
| SRE-01 | No dangling DNS | Every `aie-` record reaches an instance: in statement 4, `instance_id` is not null | HIGH: an outage now, and a takeover risk if somebody else is given that address |
| SRE-02 | Healthy | Every running `aie-` instance has `instance_check` ok. `initializing` is not a failure | HIGH |
| SRE-03 | Owned | The repository in each record's comment is not archived and was pushed to in the last 180 days | MEDIUM |
