/**
 * Placeholder settings for the offline tests. Imported first by every test file that loads
 * src/config.ts, so no .env file is read, no key is present and nothing reaches a network.
 */
process.env.DEMO_IGNORE_ENV_FILES = '1';
process.env.CLOUDFLARE_ZONE_NAME = 'example.org';
process.env.ESCALATION_REPO = 'acme/ops';
process.env.GITHUB_ORG = 'acme';
process.env.AWS_REGION = 'us-east-1';
process.env.OPENAI_MODEL = 'gpt-6-luna';
process.env.AGENT_MAX_STEPS = '8';
process.env.DEMO_APPROVER = 'tester';
process.env.NO_COLOR = '1';
delete process.env.FORCE_COLOR;
delete process.env.OPENAI_API_KEY;
