/**
 * Turns a list of definitions into lookups by name, refusing anything unsafe or ambiguous:
 * duplicate names, and free text a player would see that kid mode wouldn't screen.
 */
import { z } from "zod";
import { entityBase } from "../recipe/schema.ts";
import { CORE_EVENTS } from "./core-events.ts";
import {
  type ActionDef,
  type CameraPartDef,
  type AnyEntityPart,
  type EventDef,
  type GoalPartDef,
  type KitDefinition,
  type PlayerPartDef,
  definitionName,
} from "./define.ts";

export interface Registry {
  readonly players: ReadonlyMap<string, PlayerPartDef>;
  readonly cameras: ReadonlyMap<string, CameraPartDef>;
  readonly entities: ReadonlyMap<string, AnyEntityPart>;
  readonly goals: ReadonlyMap<string, GoalPartDef>;
  readonly actions: ReadonlyMap<string, ActionDef>;
  /** Core events first, then events in the order parts registered them. */
  readonly events: ReadonlyMap<string, EventDef>;
}

/** Build a registry. Throws on a duplicate name or undeclared player text. */
export function buildRegistry(definitions: readonly KitDefinition[]): Registry {
  const players = new Map<string, PlayerPartDef>();
  const cameras = new Map<string, CameraPartDef>();
  const entities = new Map<string, AnyEntityPart>();
  const goals = new Map<string, GoalPartDef>();
  const actions = new Map<string, ActionDef>();
  const events = new Map<string, EventDef>();

  const addEvent = (event: EventDef) => {
    const known = events.get(event.name);
    if (known === event) return;
    if (known) throw new Error(`event "${event.name}" is defined twice`);
    events.set(event.name, event);
  };
  CORE_EVENTS.forEach(addEvent);

  const add = <T>(map: Map<string, T>, name: string, def: T, what: string) => {
    if (map.has(name)) throw new Error(`${what} "${name}" is defined twice`);
    map.set(name, def);
  };

  for (const def of definitions) {
    if (def.kind === "event") {
      addEvent(def);
      continue;
    }
    const name = definitionName(def);
    switch (def.kind) {
      case "player":
        add(players, name, def, "player part");
        checkText(name, def.settings, def.playerText);
        break;
      case "camera":
        add(cameras, name, def, "camera part");
        checkText(name, def.settings, def.playerText);
        for (const field of ["followSpeed", "fov"])
          if (!(field in def.settings.shape))
            throw new Error(`camera part "${name}" needs a ${field} setting`);
        break;
      case "entity":
        add(entities, name, def, "entity part");
        checkText(
          name,
          z.strictObject({ ...entityBase, ...def.base, ...def.settings.shape }),
          def.playerText,
        );
        break;
      case "goal":
        add(goals, name, def, "goal part");
        checkText(name, def.settings, def.playerText);
        break;
      case "action":
        if (name === "if") throw new Error(`"if" is part of the recipe format, not an action name`);
        add(actions, name, def, "rule action");
        checkText(name, def.schema, def.playerText);
        break;
    }
    if (def.kind !== "action") def.events?.forEach(addEvent);
  }
  return { players, cameras, entities, goals, actions, events };
}

/**
 * Kid mode: every free-text field (a string with no pattern, enum or const) must be listed in
 * `playerText`, so the safety filter screens it. Text inside lists isn't supported yet.
 */
function checkText(name: string, schema: z.ZodType, declared: readonly string[] = []) {
  for (const { path, inList } of freeTextFields(schema)) {
    if (inList)
      throw new Error(`"${name}": free text inside a list (${path}) can't be screened yet`);
    if (!declared.includes(path))
      throw new Error(
        `"${name}": ${path} is free text a player could see; list it in playerText so kid mode screens it`,
      );
  }
}

/** Dotted paths of the free-text fields in a schema. */
export function freeTextFields(schema: z.ZodType): { path: string; inList: boolean }[] {
  const found: { path: string; inList: boolean }[] = [];
  const walk = (node: unknown, path: string, inList: boolean) => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n, path, inList));
    if (typeof node !== "object" || node === null) return;
    const n = node as Record<string, unknown>;
    if (n.type === "string" && !n.pattern && !n.enum && n.const === undefined)
      found.push({ path, inList });
    for (const [key, value] of Object.entries(n)) {
      if (key === "properties" && typeof value === "object" && value !== null) {
        for (const [prop, child] of Object.entries(value))
          walk(child, path ? `${path}.${prop}` : prop, inList);
      } else {
        walk(value, path, inList || key === "items" || key === "prefixItems");
      }
    }
  };
  walk(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }), "", false);
  return found;
}
