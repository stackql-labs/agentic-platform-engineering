# Session 2: instructor setup

The demo and Lab 1 use different AWS credentials.

- Demo, steps 1 to 4: your own keys in your own `session 2/.env`, against EC2 in your account. Only you run it.
- Lab 1: one shared participant key that can reach nothing but `/workshop/*` in Parameter Store, in ap-southeast-2 and us-east-1. Each participant has a user name, `workshop-user-<n>`, and a folder of their own, `/workshop/workshop-user-<n>/`, so nobody collides.

## Before the workshop

1. Create an IAM user for participants, for example `workshop-participants`, with no console access. Attach `workshop-user-policy.json` as its only policy, and create one access key.
2. Seed the folders. From the session 2 folder, with administrator credentials for the account in your shell (not the participant key):

   ```bash
   python instructor/seed.py 30
   ```

   That creates or resets `workshop-user-1` to `workshop-user-30`: 7 parameters each, about 12 StackQL statements per user. `--first 31` adds more users later; `--print` shows the statements and runs nothing.
3. Print the cards: the participant access key and secret, and one user name per card.
4. Check one folder with the participant key, as a participant would. Variables set in the shell take precedence over `.env`, so your own keys can stay there: in a new shell, set `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` to the participant key and `WORKSHOP_USER` to `workshop-user-1`, then run `python solution/03_inventory_agent.py` from `python/`. The report should match the table below.

## After the workshop

```bash
python instructor/seed.py 30 --teardown
```

Then delete the participant access key.

## What the key can do

| Allowed under `/workshop/*` | Why |
| --- | --- |
| `GetParametersByPath`, `GetParameters`, `GetParameter`, `GetParameterHistory`, `ListTagsForResource` | Lab 1 reads |
| `PutParameter`, `AddTagsToResource`, `RemoveTagsFromResource` | Updates, for the later sessions |

Every action is limited to `/workshop/*` and to the two regions. The policy leaves out `DescribeParameters`, which cannot be limited to a path and would list every parameter name in the account, and it allows no delete.

It also denies `kms:Decrypt`. The account's default SSM key (`alias/aws/ssm`) lets any user in the account who can read a parameter decrypt it through SSM, so without the deny `WithDecryption = true` would return a SecureString in plain text. Lab 1 does not need decryption: a read without it returns the ciphertext.

## What each folder holds

| Parameter | Type | Region | Tags | Lab 1 finding |
| --- | --- | --- | --- | --- |
| `db_host` | String | ap-southeast-2 | Owner, Environment | |
| `db_password` | String | ap-southeast-2 | Owner, Environment | secret in plain text |
| `api_key` | SecureString | ap-southeast-2 | Owner, Environment | |
| `log_level` | String | ap-southeast-2 | Owner, Environment | |
| `feature_flags` | StringList | ap-southeast-2 | none | untagged |
| `payments_endpoint` | String | ap-southeast-2 | none | untagged |
| `smtp_password` | String | us-east-1 | Owner, Environment | secret in plain text, outside the approved region |

A correct report lists 7 parameters, 2 untagged, 2 secrets in plain text and 1 outside the approved region. All parameters are standard tier, which costs nothing.
