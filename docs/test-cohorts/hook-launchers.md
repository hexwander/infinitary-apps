# The budgets of the checks on a hook's script behind another program

These rows belong to the table of budgets in `docs/test-cohorts.md`.

| File | Depends on | Budget |
| --- | --- | --- |
| `src/core/hooks/hookLaunchers.bounded.test.ts` | the real `xargs`, `env`, `nohup`, `nice` and, where the computer has it, `timeout`, each starting `sh` and Python scripts as a person's hooks, `sh` with its `eval`, `cd`, `&` and pipelines, eight at once, and the real `sudo` on GitHub's Linux runners alone; not on Windows | 120 s for each of its two bounded checks, else 5 s default |
| `src/core/hooks/hookLaunchersWindows.bounded.test.ts` | the real `cmd.exe`, Windows PowerShell, PowerShell 7, Node and Python, for each of 136 command lines and 12 hooks with args, five at once, then 5 hooks in the home folder; Windows only | 60 s for each of those hooks, else 5 s default |
