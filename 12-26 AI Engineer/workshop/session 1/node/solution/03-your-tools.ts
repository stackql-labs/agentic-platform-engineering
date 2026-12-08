// Step 3 solution: list_buckets, get_instance_price, and the stretch tool list_firewall_rules.
// Run it from the node folder: npm run solution

import { Agent, run, tool, withTrace } from '@openai/agents';
import { z } from 'zod';
import sandbox from '../../sandbox.json' with { type: 'json' };

const listInstances = tool({
  name: 'list_instances',
  description:
    'List the compute instances in my sandbox with their region, type, state and tags. ' +
    'Returns canned sample data for this exercise, not a live query.',
  parameters: z.object({}),
  async execute() {
    return JSON.stringify(sandbox.instances);
  },
});

const listBuckets = tool({
  name: 'list_buckets',
  description:
    'List the storage buckets in my sandbox with their region, public access, versioning, size and tags. ' +
    'Returns canned sample data for this exercise, not a live query.',
  parameters: z.object({}),
  async execute() {
    return JSON.stringify(sandbox.buckets);
  },
});

const getInstancePrice = tool({
  name: 'get_instance_price',
  description:
    'Look up the monthly on-demand price of one instance type, in US dollars. ' +
    'Returns canned sample data for this exercise, not a live query.',
  parameters: z.object({
    instance_type: z.string().describe('The instance type, for example t3.small.'),
  }),
  async execute({ instance_type }) {
    const prices: Record<string, number> = sandbox.monthly_prices_usd;
    if (!(instance_type in prices)) {
      const known = Object.keys(prices).join(', ');
      return JSON.stringify({ error: `No price for ${instance_type}. Known types: ${known}` });
    }
    return JSON.stringify({ instance_type, usd_per_month: prices[instance_type] });
  },
});

// Stretch: one more tool, and a question that needs it.
const listFirewallRules = tool({
  name: 'list_firewall_rules',
  description:
    'List the inbound firewall rules in my sandbox: port, protocol, allowed source and the instances each rule applies to. ' +
    'Returns canned sample data for this exercise, not a live query.',
  parameters: z.object({}),
  async execute() {
    return JSON.stringify(sandbox.firewall_rules);
  },
});

const agent = new Agent({
  name: 'Sandbox assistant',
  instructions:
    "You answer questions about the user's cloud sandbox. " +
    'Answer only from what your tools return. ' +
    'If no tool can answer the question, say so.',
  model: 'gpt-6-luna',
  tools: [listInstances, listBuckets, getInstancePrice, listFirewallRules],
});

const questions = process.argv.length > 2
  ? [process.argv.slice(2).join(' ')]
  : [
      'Are any of my storage buckets publicly readable?',
      'What do my running instances cost per month in total?',
      'Is SSH open to the internet on any instance?',
    ];

await withTrace('Session 1 - your tools', async (trace) => {
  for (const question of questions) {
    const result = await run(agent, question);
    console.log(`Q: ${question}\n${result.finalOutput}\n`);
  }
  console.log(`Trace: https://platform.openai.com/logs/trace?trace_id=${trace.traceId}`);
});
