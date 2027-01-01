# Text through a shell

`src/core/policy/shellText.integration.test.ts` starts a real bash three times and has it fill in about 99,000 short app command lines,
in the 60 s its cases are given (Mac whole file 10 s with the computer busy).
It compares the text each line hands the command with the reading of `changedText`, and skips on Windows.
