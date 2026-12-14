// Cross-check the structured phone parser against the actual PC token readers.
import test from "node:test";
import assert from "node:assert/strict";
import { parseCapture } from "../phone/tasks.js";
import { tokenNames, stripTokens } from "../ui/src/lib/tokens.ts";
import { plusNames, composeText } from "../ui/src/lib/persons.ts";
import { systemWord } from "../phone/compose.js";

test("phone structured captures use the PC's title, tag and person grammar", () => {
  for (const line of ['Call +Robin #Garden #private', 'Call +"Robin Vale", then +Mika #important #due:fri',
    'Check +5% -3 days #Garden #garden', 'Read #Notes #every:mon #Review', 'Pay +5 and keep C++ #Home']) {
    const parsed = parseCapture(line, "2026-12-14");
    assert.equal(parsed.text, composeText(stripTokens(line), []), line);
    assert.deepEqual(parsed.persons, plusNames(line, true), line);
    assert.deepEqual(parsed.tags, tokenNames(line, true).filter((n) => !systemWord(n)), line);
  }
});
