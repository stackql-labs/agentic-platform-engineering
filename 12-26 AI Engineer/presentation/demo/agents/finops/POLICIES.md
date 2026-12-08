# Policies: finops agent

| ID | Policy | How to prove it |
| --- | --- | --- |
| FIN-01 | Attributable | Every `aie-` instance has an `owner` tag and a `cost-centre` tag, and the cost centre is `devrel` or `platform` |
| FIN-02 | Right-sized | Every `aie-` instance is a `t4g.nano` or a `t4g.micro`. Anything larger needs a reason on record, and there is none |
| FIN-03 | No idle addresses | Every public address on an `aie-` instance is the target of at least one `aie-` record (statement 4) |

## What you may say about money

- Within the `t4g` family each size up doubles the hourly price: a `micro` costs twice a `nano`, a `small` four times.
- AWS bills every public IPv4 address at USD 0.005 an hour, in use or not: about USD 3.60 a month.

Quote no other price and no total. Name the cost driver instead.
