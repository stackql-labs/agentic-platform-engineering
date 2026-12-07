# Policies: iac agent

| ID | Policy | How to prove it |
| --- | --- | --- |
| IAC-01 | Converged | Every record `INTENT.md` lists exists and points at the Target |
| IAC-02 | Nothing unintended | No `aie-` record exists that `INTENT.md` does not list |

The platform's gate enforces the rest in code, whatever this file says: a write may only name a record the intent lists, may only point it at the running `aie-web`, and is never a DELETE.
