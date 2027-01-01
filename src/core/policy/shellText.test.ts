import { describe, expect, it } from "vitest";
import { changedText, changedTextRefusal, type LineShell } from "./shellText";

// Intent (#3883): a crewmate that fills in an app command's template expects its text to arrive as
// written. A shell fills in double-quoted text before the command starts, so a line whose text
// would change does not run, and a value the line sets or names on purpose still does. The lines
// below are the shapes crewmates wrote most, with their words replaced.

const NOTE = "infinitary-task-axi progress --text";
const found = (line: string, shell: LineShell = "posix") => changedText(line, shell)?.written;

describe("text a POSIX shell would change", () => {
  it.each([
    [`${NOTE} "The plan costs $14.99 a month."`, "$14.99"],
    [`${NOTE} "The limit is $20."`, "$20"],
    [`${NOTE} "Settings live in $HOME/.meter."`, "$HOME"],
    [`${NOTE} "Set \${SHOP_KEY} first."`, `\${SHOP_KEY}`],
    [`${NOTE} "It reads \${1} as the name."`, `\${1}`],
    [`${NOTE} "Run \`make\` first."`, "`make`"],
    [`${NOTE} "Built at $(git rev-parse HEAD)."`, "$(git rev-parse HEAD)"],
    [`${NOTE}="Costs $5.00."`, "$5.00"],
    [`git push && ${NOTE} "Costs $5.00."`, "$5.00"],
    [`if true; then ${NOTE} "Costs $5.00."; fi`, "$5.00"],
    [`R=$(${NOTE} "Costs $5.00.")`, "$5.00"],
    [`/opt/app/bin/${NOTE} "Costs $5.00."`, "$5.00"],
    [`f() { ${NOTE} "Costs $5.00."; }; f`, "$5.00"],
    [`${NOTE} "$(cat <<EOF\nCosts $5.00.\nEOF\n)"`, "$5.00"],
    [`T="Costs $5.00."; ${NOTE} "$T"`, "$T"],
    [
      `infinitary-forge-axi write --method POST --path "/x" --body "{\\"body\\":\\"Set $KEY.\\"}"`,
      "$KEY",
    ],
  ])("finds it in %s", (line, written) => {
    expect(found(line)).toBe(written);
  });

  it.each([
    `${NOTE} 'The plan costs $14.99; run \`make\` in $HOME.'`,
    `${NOTE} 'It'\\''s $14.99.'`,
    `${NOTE} "It costs \\$14.99; run \\\`make\\\`."`,
    `${NOTE} "$(cat <<'EOF'\nIt's $14.99; run \`make\`.\nEOF\n)"`,
    `${NOTE} "A plain line, 5$ at most."`,
    `SHA=$(git rev-parse HEAD); ${NOTE} "Built at $SHA."`,
    `SHA=$(git rev-parse HEAD)\n${NOTE} "Built at \${SHA:0:12}."`,
    `for n in 1 2; do ${NOTE} "Round $n done."; done`,
    `git log -1 --format=%h | while read -r h; do ${NOTE} "At $h."; done`,
    `say() { ${NOTE} "$1"; }; say 'Costs $5.00.'`,
    `say() { ${NOTE} "$@"; }; say 'Costs $5.00.'`,
    `make; ${NOTE} "make ended with $?."`,
    `infinitary-task-axi report --text "$(cat "$TMPDIR/report.md")"`,
    `infinitary-task-axi report --text-file "$HOME/report.md" --summary 'Done.'`,
    `. ./lib.sh; infinitary-forge-axi read --path "$R/actions/runs?per_page=5" --fields id`,
    `infinitary-task-axi followup --input "@$DIR/one.json"`,
    `infinitary-change-axi check --diagnosis-json "$(jq -c . d.json)"`,
    `infinitary-load-axi run --processors 1 --memory-mib 500 -- sh -c "echo $HOME"`,
    `echo "Costs $5.00"; git commit -m "Costs $5.00"`,
    `grep -n "infinitary-task-axi progress" "$HOME/notes.md"`,
  ])("finds none in %s", (line) => {
    expect(found(line)).toBeUndefined();
  });
});

describe("text PowerShell would change", () => {
  it.each([
    [`${NOTE} "The plan costs $14.99 a month."`, "$14.99"],
    [`${NOTE} "Settings live in $HOME\\.meter."`, "$HOME"],
    [`${NOTE} "Set $env:SHOP_KEY first."`, "$env:SHOP_KEY"],
    [`${NOTE} "Run $(New-Item a.txt) first."`, "$(New-Item a.txt)"],
    [`${NOTE} "Run \`make\` first."`, "`make`"],
    [`${NOTE} \u201cSet $KEY first.\u201d`, "$KEY"],
    [`${NOTE} @"\nSet $KEY first.\n"@`, "$KEY"],
    [`& "C:\\app\\infinitary-task-axi.cmd" progress --text "Set $KEY."`, "$KEY"],
  ])("finds it in %s", (line, written) => {
    expect(found(line, "powershell")).toBe(written);
  });

  it.each([
    `${NOTE} 'It''s $14.99; run \`make\` in $HOME.'`,
    `${NOTE} @'\nIt's $14.99 in $HOME.\n'@`,
    `${NOTE} "It costs \`$14.99."`,
    `$sha = git rev-parse HEAD; ${NOTE} "Built at $sha."`,
    `foreach ($n in 1..2) { ${NOTE} "Round $n done." }`,
    `function Say($text) { ${NOTE} "$text" }; Say 'Costs $5.00.'`,
    `infinitary-task-axi report --text "$(Get-Content -Raw report.md)"`,
    `infinitary-task-axi report --text-file "$env:TEMP\\report.md"`,
  ])("finds none in %s", (line) => {
    expect(found(line, "powershell")).toBeUndefined();
  });
});

it("says what the shell would replace, that nothing ran and each way that passes", () => {
  const changed = { command: "infinitary-task-axi", written: "$14.99" };
  const posix = changedTextRefusal(changed, "posix");
  expect(posix).toContain("replace $14.99 in infinitary-task-axi's double-quoted text");
  expect(posix).toContain("nothing on this line ran");
  for (const way of ["single quotes", "'\\''", "--text-file", '"$SHA"', '"$(cat FILE)"'])
    expect(posix).toContain(way);
  const powershell = changedTextRefusal(changed, "powershell");
  for (const way of ["single quotes", "as ''", "--text-file", '"$sha"', "Get-Content -Raw"])
    expect(powershell).toContain(way);
});
