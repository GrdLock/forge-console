/**
 * Carrying out the kit's commands (game-kit runtime/commands.ts). The switch is exhaustive:
 * when the kit gains a command, this stops compiling until the adapter handles it.
 */
import type { HudState, KitCommand, SaveData, Vec3 } from "@forge/game-kit";

/** What the commands act on; game.ts provides it. */
export interface CommandTarget {
  playerVelocity(velocity: Vec3): void;
  playerFacing(yaw: number): void;
  playerTeleport(position: Vec3, yaw: number): void;
  playerAnimation(name: string, loop: boolean): void;
  move(id: string, position: Vec3, yaw: number): void;
  visible(id: string, visible: boolean): void;
  remove(id: string): void;
  animation(id: string, name: string, loop: boolean): void;
  camera(position: Vec3, lookAt: Vec3, fov: number): void;
  sound(sound: string): void;
  message(text: string, seconds: number): void;
  hud(hud: HudState): void;
  outcome(outcome: "won" | "lost", reason: string): void;
  physicsSpawn(command: Extract<KitCommand, { type: "physics.spawn" }>): void;
  physicsPush(command: Extract<KitCommand, { type: "physics.push" }>): void;
  levelLoad(id: string): void;
  levelUnload(id: string): void;
  menu(command: Extract<KitCommand, { type: "menu" }>): void;
  menuClose(): void;
  save(data: SaveData): void;
}

export function applyCommand(target: CommandTarget, c: KitCommand): void {
  switch (c.type) {
    case "player.velocity":
      return target.playerVelocity(c.velocity);
    case "player.facing":
      return target.playerFacing(c.yaw);
    case "player.teleport":
      return target.playerTeleport(c.position, c.yaw);
    case "player.animation":
      return target.playerAnimation(c.name, c.loop);
    case "move":
      return target.move(c.id, c.position, c.yaw);
    case "visible":
      return target.visible(c.id, c.visible);
    case "remove":
      return target.remove(c.id);
    case "animation":
      return target.animation(c.id, c.name, c.loop);
    case "camera":
      return target.camera(c.position, c.lookAt, c.fov);
    case "sound":
      return target.sound(c.sound);
    case "message":
      return target.message(c.text, c.seconds);
    case "hud":
      return target.hud(c.hud);
    case "outcome":
      return target.outcome(c.outcome, c.reason);
    case "physics.spawn":
      return target.physicsSpawn(c);
    case "physics.push":
      return target.physicsPush(c);
    case "level.load":
      return target.levelLoad(c.id);
    case "level.unload":
      return target.levelUnload(c.id);
    case "menu":
      return target.menu(c);
    case "menu.close":
      return target.menuClose();
    case "save":
      return target.save(c.data);
    default:
      return unhandled(c);
  }
}

function unhandled(c: never): never {
  throw new Error(`the Babylon adapter doesn't handle kit command ${JSON.stringify(c)}`);
}
