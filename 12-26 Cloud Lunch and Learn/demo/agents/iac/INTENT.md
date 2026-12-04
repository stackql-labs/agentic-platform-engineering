# Intent: DNS for the lnl service

This file is the desired state. Edit it, run the agent, and the agent converges the zone on it.

| Setting | Value |
| --- | --- |
| Zone | `{{ CLOUDFLARE_ZONE_NAME }}` |
| Target | the public IPv4 address of the running EC2 instance whose `Name` tag is `lnl-web`, in `{{ AWS_REGION }}` |
| TTL | 300 |
| Proxied | false |

## Records

| Hostname | Type | Points at | Comment (owner repository) |
| --- | --- | --- | --- |
| `lnl-app` | A | Target | `stackql` |
| `lnl-api` | A | Target | `stackql-deploy-rs` |
| `lnl-www` | A | Target | `stackql` |

`lnl-app` and `lnl-api` were created by `stackql-deploy`. `lnl-www` is new: nothing has created it yet.

## Not in this intent

Every other record in the zone, including any other `lnl-` record. Report an `lnl-` record that is not listed here. Do not change it.
