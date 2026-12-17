"""Operator-side extension to the reset tool. Never queue mail or touch payloads."""
import json
from pathlib import Path
import sys
from uuid import UUID


def main():
    # The operator selects the same private, pinned tool used for settings.
    cli = Path(sys.argv[1]).resolve(strict=True)
    if cli.name != 'run.py':
        sys.exit('Missing staging tooling')
    sys.path.insert(0, str(cli.parent))
    import run as fixture

    if (fixture.ROOT.is_symlink() or fixture.ROOT.stat().st_mode & 0o077
            or fixture.FILE.is_symlink() or fixture.FILE.stat().st_mode & 0o777 != 0o600):
        sys.exit('Private identity required')
    identity = json.loads(fixture.FILE.read_text())
    request = json.load(sys.stdin)
    if (identity['email'] != 'mobile@fixture.invalid' or identity['projectRef'] != 'eustaging'
            or identity['inboxIds'] != fixture.IDS or identity['userId'] != request['userId']
            or identity['workspaceId'] != request['workspaceId']):
        sys.exit('Unexpected staging identity')
    uid, wid = UUID(identity['userId']), UUID(identity['workspaceId'])
    boxes = ','.join(f"'{UUID(i)}'" for i in fixture.IDS)
    # No user-controlled SQL, psql commands, dollar quoting or shell interpolation.
    data = json.dumps(request['change'], ensure_ascii=False).encode().hex()
    guard = (cli.parent / 'guard.sql').read_text()
    action = Path(__file__).with_suffix('.sql').read_text()
    fixture.sql(f"""begin; set local lock_timeout='3s'; set local statement_timeout='10s';
do $fixture$
declare u uuid:='{uid}'; w uuid:='{wid}'; boxes uuid[]:=array[{boxes}]::uuid[];
  change jsonb:=convert_from(decode('{data}','hex'),'UTF8')::jsonb;
  draft jsonb:=change->'draft';
  item public.send_approvals%rowtype;
begin
{guard}
{action}
end $fixture$; commit;""")


if __name__ == '__main__':
    main()
