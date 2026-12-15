import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { CustomCursor } from "../components/shell/CustomCursor";
import { useMediaQuery } from "../lib/shell/use-media-query";

test("server rendering leaves the native cursor visible without browser APIs", () => {
  assert.equal(renderToString(createElement(CustomCursor)), "");
});

test("media preferences use a stable false snapshot for server rendering", () => {
  function Probe() {
    return useMediaQuery("(prefers-reduced-motion: reduce)")
      ? "reduce"
      : "default";
  }
  assert.equal(renderToString(createElement(Probe)), "default");
});
