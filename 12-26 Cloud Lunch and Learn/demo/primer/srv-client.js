// A Node app talking to `stackql srv` over the Postgres wire protocol.
//
//   terminal 1:  source .env && stackql srv --pgsrv.port 5466
//   terminal 2:  source .env && node primer/srv-client.js
//
// The app has no cloud SDK and no credentials: it sends SQL to a Postgres endpoint.
import { runQuery } from '@stackql/pgwire-lite';

const connection = { user: 'stackql', database: 'stackql', host: 'localhost', port: 5466, debug: false };
const org = process.env.GITHUB_ORG || 'stackql';
const zone = process.env.CLOUDFLARE_ZONE_NAME;

const repos = await runQuery(connection, `
SELECT language, COUNT(*) AS repos, SUM(stargazers_count) AS stars
FROM github.repos.repos
WHERE org = '${org}'
GROUP BY language
HAVING SUM(stargazers_count) > 0
ORDER BY stars DESC
LIMIT 5`);
console.log(`${org}: repositories and stars by language`);
console.table(repos.data);

if (zone) {
  const records = await runQuery(connection, `
SELECT d.name, d.content, d.ttl, d.comment
FROM cloudflare.zones.zones z
INNER JOIN cloudflare.dns.zones_dns_records d ON d.zone_id = z.id
WHERE z.name = '${zone}' AND d.type = 'A'`);
  console.log(`A records in ${zone}`);
  console.table(records.data);
} else {
  console.log('CLOUDFLARE_ZONE_NAME is not set, so the DNS query was skipped (run `source .env` first)');
}
