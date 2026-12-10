/** Validation errors, written so the AI can fix the recipe on a quiet retry. */
import type { z } from "zod";

export interface RecipeError {
  /** Where the problem is, e.g. `entities[3].jumpHeight`, or `recipe` for the whole thing. */
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export function formatPath(path: readonly PropertyKey[]): string {
  let out = "";
  for (const part of path) {
    if (typeof part === "number") out += `[${part}]`;
    else out += out ? `.${String(part)}` : String(part);
  }
  return out || "recipe";
}

const show = (value: unknown): string => {
  if (typeof value === "string")
    return JSON.stringify(value.length > 40 ? `${value.slice(0, 40)}…` : value);
  if (Array.isArray(value)) return `a list of ${value.length}`;
  if (value === null) return "null";
  if (typeof value === "object") return "an object";
  return String(value);
};

function describeIssue(issue: z.core.$ZodIssue): string {
  const where = formatPath(issue.path);
  const field = where === "recipe" ? "the recipe" : where;
  switch (issue.code) {
    case "too_big":
    case "too_small": {
      const big = issue.code === "too_big";
      const limit = big ? issue.maximum : issue.minimum;
      const word = big ? "max" : "min";
      if (issue.origin === "array")
        return `${field} has ${Array.isArray(issue.input) ? issue.input.length : "the wrong number of"} items; the ${word} is ${limit}`;
      if (issue.origin === "string")
        return `${field} is too ${big ? "long" : "short"}; the ${word} is ${limit} characters`;
      return `${field} is ${show(issue.input)}, ${big ? "above the max" : "below the min"} of ${limit}`;
    }
    case "unrecognized_keys":
      return `${field} has unknown field${issue.keys.length > 1 ? "s" : ""} ${issue.keys.join(", ")}; remove ${issue.keys.length > 1 ? "them" : "it"}`;
    case "invalid_type":
      return issue.input === undefined
        ? `${field} is missing (expected ${issue.expected})`
        : `${field} should be ${issue.expected === "int" ? "a whole number" : `a ${issue.expected}`}, not ${show(issue.input)}`;
    case "invalid_value":
      return `${field} must be one of ${issue.values.map((v) => JSON.stringify(v)).join(", ")}; got ${show(issue.input)}`;
    case "invalid_union":
      if (issue.discriminator && "options" in issue && issue.options?.length)
        return `${field}.${issue.discriminator} must be one of ${issue.options.map((o) => JSON.stringify(o)).join(", ")}; got ${show((issue.input as Record<string, unknown> | undefined)?.[issue.discriminator])}`;
      return `${field} doesn't match any allowed form`;
    case "invalid_format":
      return `${field} ${show(issue.input)}: ${issue.message}`;
    default:
      return `${field}: ${issue.message}`;
  }
}

export function fromZodIssues(issues: readonly z.core.$ZodIssue[]): RecipeError[] {
  return issues.map((issue) => ({
    path: formatPath(issue.path),
    code: issue.code,
    message: describeIssue(issue),
  }));
}
