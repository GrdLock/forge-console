import { describe, expect, it } from "vitest";
import { callTool } from "../tools.ts";
import type { ToolDef } from "../types.ts";
import { z } from "zod";
import { INVALID_JSON, lenientJson } from "./lenient-json.ts";

describe("lenient tool arguments (session 19, small local models)", () => {
  it("reads strict JSON as it is", () => {
    expect(lenientJson('{"a":1,"b":[1,2]}')).toEqual({ ok: true, value: { a: 1, b: [1, 2] } });
    expect(lenientJson("")).toEqual({ ok: true, value: {} });
  });

  it("mends the usual slips", () => {
    expect(lenientJson('```json\n{"a": 1,}\n```')).toEqual({ ok: true, value: { a: 1 } });
    expect(lenientJson('Here you go: {"a": [1, 2,], "b": True, "c": None}')).toEqual({
      ok: true,
      value: { a: [1, 2], b: true, c: null },
    });
  });

  it("never changes what is inside a string", () => {
    expect(lenientJson('{"say": "True, None, [1,] }",}')).toEqual({
      ok: true,
      value: { say: "True, None, [1,] }" },
    });
  });

  it("gives up on what can't be read", () => {
    expect(lenientJson("{oops")).toEqual({ ok: false });
    expect(lenientJson("{'a': 1}")).toEqual({ ok: false });
  });

  it("sends an unreadable call back to the model as an error it can fix, without running it", async () => {
    let ran = false;
    const tool: ToolDef = {
      name: "write_text",
      description: "",
      input: { entries: z.record(z.string(), z.string()) },
      run: () => ((ran = true), { content: "ok" }),
    };
    const out = await callTool([tool], "write_text", { [INVALID_JSON]: "{entries: x" });
    expect(ran).toBe(false);
    expect(out.isError).toBe(true);
    expect(out.done).toBe(false);
    expect(out.content).toMatch(/not valid JSON.*\{entries: x/s);
  });
});
