// variables for hostnames.iql, supplied on the command line:
//   --var zone=$CLOUDFLARE_ZONE_NAME --var region=$AWS_REGION
{
  zone: std.extVar('zone'),
  region: std.extVar('region'),
}
