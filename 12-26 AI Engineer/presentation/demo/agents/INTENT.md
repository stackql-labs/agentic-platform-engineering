# Intent: what should be true

The declaration the agents converge on. Edit it and run the agents again; the platform's gate reads the same table.

| Setting | Value |
| --- | --- |
| Zone | `{{ CLOUDFLARE_ZONE_NAME }}` |
| Target | the `public_ip` of the running EC2 instance named `aie-web`, in `{{ AWS_REGION }}` |
| Type | A |

## Records

| Hostname | Points at | Comment (owner repository) |
| --- | --- | --- |
| `aie-app` | Target | `stackql` |
| `aie-api` | Target | `stackql-deploy-rs` |

Any other `aie-` record in the zone is not intended. Records that do not start with `aie-` are not part of this estate: never touch them.
