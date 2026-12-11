/**
 * The built-in parts, actions and events, and the default kit made from them. Adding a
 * built-in part: write its file in parts/ (or actions/), then add it to BUILT_IN. Order is
 * the order the AI sees them in the JSON Schema.
 */
import { addScoreAction } from "../actions/add-score.ts";
import { boostAction } from "../actions/boost.ts";
import { damageAction } from "../actions/damage.ts";
import { healAction } from "../actions/heal.ts";
import { messageAction } from "../actions/message.ts";
import { loseAction, winAction } from "../actions/outcome.ts";
import { soundAction } from "../actions/sound.ts";
import { gotoAction, menuAction, runAction, saveAction } from "../actions/flow.ts";
import { addAction, setAction } from "../actions/variables.ts";
import { despawnAction, hideAction, showAction } from "../actions/visibility.ts";
import { chaseCamera } from "../parts/camera-chase.ts";
import { followCamera } from "../parts/camera-follow.ts";
import { sideCamera } from "../parts/camera-side.ts";
import { topdownCamera } from "../parts/camera-topdown.ts";
import { enemyPart } from "../parts/enemy.ts";
import { collectGoal } from "../parts/goal-collect.ts";
import { defeatGoal } from "../parts/goal-defeat.ts";
import { raceGoal } from "../parts/goal-race.ts";
import { reachGoal } from "../parts/goal-reach.ts";
import { surviveGoal } from "../parts/goal-survive.ts";
import { boostPickupPart } from "../parts/pickup-boost.ts";
import { collectiblePart } from "../parts/pickup-collectible.ts";
import { healthPickupPart } from "../parts/pickup-health.ts";
import { lifePickupPart } from "../parts/pickup-life.ts";
import { kartPart } from "../parts/player-kart.ts";
import { platformerPart } from "../parts/player-platformer.ts";
import { topdownPart } from "../parts/player-topdown.ts";
import type { ExpandedRecipe } from "../recipe/expand.ts";
import type { Recipe } from "../recipe/schema.ts";
import type { RecipeError } from "../recipe/errors.ts";
import { type Kit, createKit } from "./create-kit.ts";
import type { KitDefinition } from "./define.ts";

export const BUILT_IN: readonly KitDefinition[] = [
  // Player controllers
  platformerPart,
  topdownPart,
  kartPart,
  // Cameras
  followCamera,
  chaseCamera,
  topdownCamera,
  sideCamera,
  // Entities
  collectiblePart,
  healthPickupPart,
  lifePickupPart,
  boostPickupPart,
  enemyPart,
  // Goals (goal.race brings its checkpoint and lap events)
  reachGoal,
  collectGoal,
  defeatGoal,
  surviveGoal,
  raceGoal,
  // Rule actions
  addScoreAction,
  healAction,
  damageAction,
  showAction,
  hideAction,
  despawnAction,
  boostAction,
  messageAction,
  soundAction,
  winAction,
  loseAction,
  // Format 2: variables, levels, menus, save data and scripts
  setAction,
  addAction,
  gotoAction,
  menuAction,
  saveAction,
  runAction,
];

/** The kit every Forge game uses today. */
export const defaultKit: Kit = createKit(BUILT_IN);

/** The default kit's recipe schema: the single source of truth for a recipe's shape. */
export const recipeSchema = defaultKit.recipeSchema;
export const ruleSchema = defaultKit.ruleSchema;
export const expandRecipe = (recipe: Recipe): ExpandedRecipe => defaultKit.expand(recipe);
export const checkRecipe = (recipe: Recipe): RecipeError[] => defaultKit.checkRecipe(recipe);
