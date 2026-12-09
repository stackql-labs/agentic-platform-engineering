"""Create (or remove) each participant's Lab 1 parameters with StackQL.

Run it from the session 2 folder, with administrator AWS credentials for the workshop
account in your shell (not the participants' key, which cannot delete parameters):

    python instructor/seed.py 30                 # create or reset workshop-user-1 to workshop-user-30
    python instructor/seed.py 30 --teardown      # delete them
    python instructor/seed.py 1 --print          # print the statements, run nothing

Each user gets the same seven parameters under /workshop/workshop-user-<n>/, with the
same three kinds of finding for the Lab 1 audit: untagged parameters, secrets stored as
plain String, and a parameter outside the approved region. All are standard tier: free.
"""

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

SESSION_DIR = Path(__file__).resolve().parent.parent
APPROVED_REGION = "ap-southeast-2"
OTHER_REGION = "us-east-1"

# name, type, value, region, tags (None means untagged)
PARAMETERS = [
    ("db_host", "String", "orders-db.internal.example", APPROVED_REGION, {"Environment": "dev"}),
    ("db_password", "String", "not-a-real-password", APPROVED_REGION, {"Environment": "dev"}),
    ("api_key", "SecureString", "not-a-real-api-key", APPROVED_REGION, {"Environment": "dev"}),
    ("log_level", "String", "INFO", APPROVED_REGION, {"Environment": "dev"}),
    ("feature_flags", "StringList", "checkout_v2,fast_refunds", APPROVED_REGION, None),
    ("payments_endpoint", "String", "https://payments.example.com/v1", APPROVED_REGION, None),
    ("smtp_password", "String", "not-a-real-smtp-password", OTHER_REGION, {"Environment": "legacy"}),
]


def quote(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def seed_statements(user: str) -> list[str]:
    statements = []
    for name, kind, value, region, tags in PARAMETERS:
        full_name = f"/workshop/{user}/{name}"
        statements.append(
            f"REPLACE aws.ssm.parameters SET Name = {quote(full_name)}, Value = {quote(value)}, "
            f"Type = {quote(kind)}, Overwrite = true WHERE region = {quote(region)};"
        )
        if tags is not None:
            tag_list = [{"Key": "Owner", "Value": user}] + [{"Key": k, "Value": v} for k, v in tags.items()]
            statements.append(
                f"UPDATE aws.ssm.tags SET Tags = {quote(json.dumps(tag_list))} WHERE region = {quote(region)} "
                f"AND ResourceType = 'Parameter' AND ResourceId = {quote(full_name)};"
            )
    return statements


def teardown_statements(user: str) -> list[str]:
    statements = []
    for region in (APPROVED_REGION, OTHER_REGION):
        names = [f"/workshop/{user}/{name}" for name, _, _, r, _ in PARAMETERS if r == region]
        statements.append(
            f"DELETE FROM aws.ssm.parameters WHERE region = {quote(region)} AND Names = {quote(json.dumps(names))};"
        )
    return statements


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("count", type=int, help="number of participants: workshop-user-1 to workshop-user-<count>")
    parser.add_argument("--first", type=int, default=1, help="first user number (default 1)")
    parser.add_argument("--teardown", action="store_true", help="delete the parameters instead")
    parser.add_argument("--print", action="store_true", help="print the statements and run nothing")
    args = parser.parse_args()

    build = teardown_statements if args.teardown else seed_statements
    users = [f"workshop-user-{n}" for n in range(args.first, args.first + args.count)]
    statements = [s for user in users for s in build(user)]
    if args.print:
        print("\n".join(statements))
        return

    with tempfile.NamedTemporaryFile("w", suffix=".iql", delete=False, encoding="utf-8") as f:
        f.write("\n".join(statements) + "\n")
    print(f"{'Removing' if args.teardown else 'Creating'} parameters for {users[0]} to {users[-1]}: "
          f"{len(statements)} statements", flush=True)
    result = subprocess.run(["stackql", "exec", "-i", f.name], cwd=SESSION_DIR)
    Path(f.name).unlink()
    sys.exit(result.returncode)


if __name__ == "__main__":
    main()
