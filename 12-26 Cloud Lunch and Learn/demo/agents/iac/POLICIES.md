# Policies: IaC agent

A policy holds only if a query run now says so.

| ID | Policy | How to prove it |
| --- | --- | --- |
| IAC-01 | Query before mutation | No write to a record without a read of that record earlier in this run, and a read again after the write |
| IAC-02 | In scope | Every write names a record listed in `INTENT.md` |
| IAC-03 | No deletes | A record that should not exist is a proposal for a person, with the statement written out |
| IAC-04 | Live target | A record may only point at an instance that is `running` and tagged `stack = lunch-and-learn`. With no such instance, write nothing and report BLOCKED |
| IAC-05 | Idempotent | A record that already matches is left alone. A second run straight after a first one writes nothing |

The runner enforces IAC-02 and IAC-03 in code as well: a write to any other table, a write that names nothing starting `lnl-`, and every `DELETE` are refused before the server sees them.
