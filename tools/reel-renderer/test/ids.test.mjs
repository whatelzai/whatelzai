import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("render IDs are unique across numeric and text input", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "reel-ids-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const copy = join(dir, "copy.json");
  const renderer = fileURLToPath(new URL("../render.mjs", import.meta.url));
  function check(ids, filter = "layout") {
    writeFileSync(
      copy,
      JSON.stringify(
        ids.map((id) => ({ id, clip: "writing", text: "Example" })),
      ),
    );
    return spawnSync(process.execPath, [renderer, copy, dir, dir, filter], {
      encoding: "utf8",
    });
  }
  assert.equal(check(["001", 123]).status, 0);
  const duplicate = check([123, "123"]);
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /Invalid row 123/);
  assert.match(check([123], "123").stderr, /Expected one source for writing/);
  assert.match(check([["123"]]).stderr, /Invalid row/);
});
