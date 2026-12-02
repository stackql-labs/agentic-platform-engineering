# stackql srv: the same engine behind the Postgres wire protocol, so anything that can talk
# to Postgres can query a cloud provider. Paste one block at a time. Run from the demo folder
# after `source .env` (the server reads the provider credentials from its environment).

# terminal 1: start the server and leave it running. Ctrl+C stops it
stackql srv --pgsrv.port 5466

# terminal 2: a Node app over the wire protocol (run `npm install` in the demo folder once)
node primer/srv-client.js

# terminal 2: Python and pandas over the same server (pip install pystackql pandas)
python -c "from pystackql import StackQL; print(StackQL(server_mode=True, server_port=5466, output='pandas').execute(\"SELECT name, language, stargazers_count AS stars FROM github.repos.repos WHERE org = '$GITHUB_ORG' AND stargazers_count > 10\"))"

# terminal 2: psql, if you have it. DBeaver and any BI tool connect the same way:
# host localhost, port 5466, user stackql, database stackql, no password
psql -h localhost -p 5466 -U stackql -d stackql -c "SELECT name, content, comment FROM cloudflare.dns.zones_dns_records WHERE zone_id = '$CLOUDFLARE_ZONE_ID' AND type = 'A'"
