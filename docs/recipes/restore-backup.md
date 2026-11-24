# Recipe: restore a backup

Backups live in `data\backups\<database ID>\`, one folder per database. The newest file name has the newest date.

## Plain database

1. Close TinkerBell.
2. Copy `tinkerbell-DATE.db` over `data\tinkerbell.db` (or open it with Open another).

## Protected database

A protected backup opens only with the keys of its day. Two files belong together, with the same name:

- `tinkerbell-DATE.db`
- `tinkerbell-DATE.keys`

1. Close TinkerBell.
2. Keep the current pair somewhere else first. Copy both backup files into `data\` and rename them to `tinkerbell.db` and `tinkerbell.keys`.
3. Start TinkerBell. Unlock with the password or the recovery key of that day. Turning protection off and on later makes new keys; an older backup keeps its own keys copy.

Without the `.keys` copy a protected backup cannot be opened, not even with the right password.
