# The estate

A small service called `aie`, across three providers. Everything in it starts with `aie-`.

| Provider | What is there |
| --- | --- |
| `aws` | EC2 instances in `{{ AWS_REGION }}` whose `Name` tag starts with `aie-`, tagged `Name`, `stack`, `owner` and `cost-centre` |
| `cloudflare` | A records in the zone `{{ CLOUDFLARE_ZONE_NAME }}` whose name starts with `aie-`. A record's comment is the GitHub repository that owns the hostname |
| `github` | The repositories of the org `{{ GITHUB_ORG }}`, and issues in `{{ ESCALATION_REPO }}` |

Anything that does not start with `aie-` is somebody else's. Do not report on it.

## How to query

- One statement per call, with no comments in it.
- Use the statements below and change only the literals. They are known to work. Do not explore other tables or columns.
- Statements that do not depend on each other go in the same turn, as parallel tool calls.
- A statement that returns no rows has answered. Do not retry it with other conditions.
- If a statement fails, run it once more. If it fails again, mark what depended on it UNKNOWN and carry on.

## Statements that work

**1. Instances**: name, state, status check and public address, one row per instance:

```sql
SELECT t.value AS name, s.instance_id, json_extract(s.instance_state, '$.name') AS state, json_extract(s.instance_status, '$.status') AS instance_check, n.public_ip FROM aws.ec2.instance_status s INNER JOIN aws.ec2.tags t ON s.instance_id = t.resource_id LEFT JOIN (SELECT json_extract(attachment, '$.instanceId') AS instance_id, json_extract(association, '$.publicIp') AS public_ip FROM aws.ec2.network_interfaces WHERE region = '{{ AWS_REGION }}') n ON n.instance_id = s.instance_id WHERE s.region = '{{ AWS_REGION }}' AND s.IncludeAllInstances = true AND t.region = '{{ AWS_REGION }}' AND t.key = 'Name' AND t.Filter = '[{"Name": "resource-type", "Value": ["instance"]}]'
```

**2. Records**: the `aie-` A records with the ids a write needs. `name` comes back in full, for example `aie-app.{{ CLOUDFLARE_ZONE_NAME }}`:

```sql
SELECT z.id AS zone_id, d.id AS record_id, d.name, d.content, d.comment FROM cloudflare.zones.zones z INNER JOIN cloudflare.dns.zones_dns_records d ON d.zone_id = z.id WHERE z.name = '{{ CLOUDFLARE_ZONE_NAME }}' AND d.type = 'A' AND d.name LIKE 'aie-%'
```

**3. Tags** on instances. `resource_id` is the instance id:

```sql
SELECT resource_id, key, value FROM aws.ec2.tags WHERE region = '{{ AWS_REGION }}' AND key IN ('Name', 'owner', 'cost-centre') AND Filter = '[{"Name": "resource-type", "Value": ["instance"]}]'
```

**4. Hostnames**: which instance each `aie-` record reaches, across two providers. `instance_id` is null when no instance holds the address the record points at:

```sql
WITH dns AS (SELECT z.id AS zone_id, d.id AS record_id, d.name, d.content, d.comment FROM cloudflare.zones.zones z INNER JOIN cloudflare.dns.zones_dns_records d ON d.zone_id = z.id WHERE z.name = '{{ CLOUDFLARE_ZONE_NAME }}' AND d.type = 'A' AND d.name LIKE 'aie-%'), eni AS (SELECT json_extract(association, '$.publicIp') AS public_ip, json_extract(attachment, '$.instanceId') AS instance_id FROM aws.ec2.network_interfaces WHERE region = '{{ AWS_REGION }}') SELECT dns.name AS hostname, dns.content AS points_at, eni.instance_id, dns.comment AS owner_repo, dns.zone_id, dns.record_id FROM dns LEFT JOIN eni ON dns.content = eni.public_ip
```

**5. Owner repositories**, named in the records' comments:

```sql
SELECT name, archived, pushed_at FROM github.repos.repos WHERE org = '{{ GITHUB_ORG }}' AND name IN ('stackql', 'stackql-deploy-rs', 'stackql-middleware')
```

**6. Open issues** in the escalation repository:

```sql
SELECT number, title, html_url FROM github.issues.issues WHERE owner = '{{ ESCALATION_OWNER }}' AND repo = '{{ ESCALATION_NAME }}' AND state = 'open'
```

**7. Instance types**. This lists every instance in the region; use only the ids that statement 1 names `aie-`:

```sql
SELECT n.instance_id, i.instance_type, i.launch_time FROM aws.ec2.instances i INNER JOIN (SELECT json_extract(attachment, '$.instanceId') AS instance_id, private_ip_address FROM aws.ec2.network_interfaces WHERE region = '{{ AWS_REGION }}') n ON n.private_ip_address = i.private_ip_address WHERE i.region = '{{ AWS_REGION }}'
```
