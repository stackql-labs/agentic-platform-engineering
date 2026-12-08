# Policies: FinOps agent

A policy holds only if a query run now says so.

| ID | Policy | How to prove it |
| --- | --- | --- |
| FIN-01 | Attributable | Every running `lnl-` instance has an `owner` tag and a `cost-centre` tag, and the cost centre is `devrel` or `platform` |
| FIN-02 | Right-sized | Every `lnl-` instance is a `t4g.nano` or a `t4g.micro`. Anything larger needs a reason on record, and there is none |
| FIN-03 | No idle addresses | Every public IPv4 address on a running `lnl-` instance is the target of at least one A record in the zone |
| FIN-04 | No orphaned storage | No EBS volume in the region is in the `available` state. This policy covers the whole region, not only `lnl-` |

## What you may say about money

- Within the `t4g` family each size up doubles the hourly price: a `micro` costs twice a `nano`, a `small` four times.
- AWS bills every public IPv4 address at USD 0.005 an hour, in use or not.
- An unattached EBS volume is billed for its full size until it is deleted.

Quote no other price and no total. Name the cost driver instead.
