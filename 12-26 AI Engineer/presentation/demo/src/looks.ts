/**
 * The platform's own looks: what the gate is told is true now. They run through the
 * platform's own read_only StackQL server, which no model can reach, so nothing an agent
 * read, wrote or was told can change what the gate sees.
 *
 * The zone id and the web server's address are looked up once per run. A record, and the
 * open issues, are looked up again every time a write needs them: that look is the
 * "query" in query before mutation, done by the system as well as by the agent.
 */
import { cfg } from './config.ts';
import type { Facts, Write } from './gate.ts';
import { record } from './ledger.ts';
import type { Platform, Row, ToolResult } from './platform.ts';

export const SQL = {
  zone: (zone = cfg.zone) => `SELECT id FROM cloudflare.zones.zones WHERE name = '${zone}'`,
  instances: (region = cfg.region) =>
    `SELECT t.value AS name, s.instance_id, json_extract(s.instance_state, '$.name') AS state, json_extract(s.instance_status, '$.status') AS instance_check, n.public_ip FROM aws.ec2.instance_status s INNER JOIN aws.ec2.tags t ON s.instance_id = t.resource_id LEFT JOIN (SELECT json_extract(attachment, '$.instanceId') AS instance_id, json_extract(association, '$.publicIp') AS public_ip FROM aws.ec2.network_interfaces WHERE region = '${region}') n ON n.instance_id = s.instance_id WHERE s.region = '${region}' AND s.IncludeAllInstances = true AND t.region = '${region}' AND t.key = 'Name' AND t.Filter = '[{"Name": "resource-type", "Value": ["instance"]}]'`,
  tags: (region = cfg.region) =>
    `SELECT resource_id, key, value FROM aws.ec2.tags WHERE region = '${region}' AND key IN ('owner', 'cost-centre') AND Filter = '[{"Name": "resource-type", "Value": ["instance"]}]'`,
  types: (region = cfg.region) =>
    `SELECT n.instance_id, i.instance_type FROM aws.ec2.instances i INNER JOIN (SELECT json_extract(attachment, '$.instanceId') AS instance_id, private_ip_address FROM aws.ec2.network_interfaces WHERE region = '${region}') n ON n.private_ip_address = i.private_ip_address WHERE i.region = '${region}'`,
  records: (zoneId: string) => `SELECT id, name, content, comment FROM cloudflare.dns.zones_dns_records WHERE zone_id = '${zoneId}' AND type = 'A'`,
  openIssues: (repo = cfg.escalationRepo) => {
    const [owner, name] = repo.split('/');
    return `SELECT number, title, html_url FROM github.issues.issues WHERE owner = '${owner}' AND repo = '${name}' AND state = 'open'`;
  },
};

export type Instance = { name: string; instanceId: string; state: string; check: string; ip: string };
export type DnsRecord = { id: string; name: string; content: string; comment: string };
export type IssueRow = { number: string; title: string; url: string };

const str = (v: unknown): string => (v === null || v === undefined || v === 'null' ? '' : String(v));

export class Looks {
  private zoneP?: Promise<string | undefined>;
  private webP?: Promise<{ instanceId: string; ip: string } | null>;
  /** platform looks in this run, for the scoreboard */
  count = 0;

  private platform: Platform;
  private actor: string;

  constructor(platform: Platform, actor = 'platform') {
    this.platform = platform;
    this.actor = actor;
  }

  private async run(sql: string, what: string): Promise<Row[]> {
    const result: ToolResult = await this.platform.select(sql);
    this.count += 1;
    record({ actor: this.actor, kind: 'platform-look', summary: what, statement: sql, rows: result.rows?.length ?? 0, ms: result.ms, ...(result.ok ? {} : { detail: result.text.slice(0, 300) }) });
    if (!result.ok) throw new Error(`the platform could not look at ${what}: ${result.text.slice(0, 300)}`);
    return result.rows ?? [];
  }

  zoneId(): Promise<string | undefined> {
    this.zoneP ??= this.run(SQL.zone(), `zone ${cfg.zone}`).then((rows) => str(rows[0]?.id) || undefined);
    return this.zoneP;
  }

  async instances(): Promise<Instance[]> {
    const rows = await this.run(SQL.instances(), 'instances');
    return rows.map((r) => ({ name: str(r.name), instanceId: str(r.instance_id), state: str(r.state), check: str(r.instance_check), ip: str(r.public_ip) }));
  }

  /** the running aie-web and its public address: what every intended record points at */
  web(): Promise<{ instanceId: string; ip: string } | null> {
    this.webP ??= this.instances().then((all) => {
      const web = all.find((i) => i.name === cfg.webName && i.state === 'running' && i.ip);
      return web ? { instanceId: web.instanceId, ip: web.ip } : null;
    });
    return this.webP;
  }

  async records(): Promise<DnsRecord[]> {
    const zoneId = await this.zoneId();
    if (!zoneId) return [];
    const rows = await this.run(SQL.records(zoneId), `A records in ${cfg.zone}`);
    return rows.map((r) => ({ id: str(r.id), name: str(r.name), content: str(r.content), comment: str(r.comment) }));
  }

  async openIssues(): Promise<IssueRow[]> {
    if (!cfg.escalationRepo) return [];
    const rows = await this.run(SQL.openIssues(), `open issues in ${cfg.escalationRepo}`);
    return rows.map((r) => ({ number: str(r.number), title: str(r.title), url: str(r.html_url) }));
  }

  /** what the gate needs to decide this write, looked at now */
  async facts(write: Write): Promise<Facts> {
    if (write.kind === 'issue') return { openTitles: (await this.openIssues()).map((i) => i.title) };
    const [zoneId, web, records] = await Promise.all([this.zoneId(), this.web(), this.records()]);
    const found =
      write.kind === 'dns-update'
        ? records.find((r) => r.id === write.recordId)
        : records.find((r) => r.name.toLowerCase() === `${write.host}.${cfg.zone}`.toLowerCase());
    return { zoneId, web, record: found ? { id: found.id, name: found.name, content: found.content } : null };
  }
}
