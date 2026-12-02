# Agentic Platform Engineering: Patterns for Agentic Multi-Cloud Provisioning and Observability


## Description
LLM agents can now read cloud state, plan changes, and apply them via API. That raises unresolved platform engineering questions: how to scope agent access across clouds, detect drift when agents and humans both make changes, keep provisioning idempotent under partial failure, and decide where guardrails belong in the loop.  

This session covers emerging patterns for running agentic workflows against multi-cloud control planes:  

- Treating provider APIs as a queryable control surface for drift detection, inventory, and posture analysis
- Stateless declarative provisioning including policy-as-code
- Exposing control planes to agents through scoped interfaces with dry-run support
- Operational failure modes and observability patterns

## Session date and time	
10:00pm - 11:00pm, Wednesday, December 2, 2026
Sydney, Melbourne Tim

## Demos

[demo/](demo/README.md) holds the three demos for the session: a `stackql-deploy` stack across AWS, Cloudflare and GitHub, a StackQL primer (`shell`, `exec`, `srv`), and three agents (IaC, FinOps, SRE) on the Anthropic SDK and the StackQL MCP server.