/**
 * Every Babylon.js import the adapter uses, in one place. Deep imports keep the game
 * renderer's bundle small; the side-effect imports register the scene components we need.
 */
import "@babylonjs/core/Physics/joinedPhysicsEngineComponent.js";
import "@babylonjs/core/Animations/animatable.js";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent.js";
import "@babylonjs/core/Particles/particleSystemComponent.js";
import "@babylonjs/loaders/glTF/index.js";

export type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine.js";
export { Engine } from "@babylonjs/core/Engines/engine.js";
export { NullEngine } from "@babylonjs/core/Engines/nullEngine.js";
export { Scene } from "@babylonjs/core/scene.js";
export { Color3, Color4 } from "@babylonjs/core/Maths/math.color.js";
export { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
export { FreeCamera } from "@babylonjs/core/Cameras/freeCamera.js";
export { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight.js";
export { DirectionalLight } from "@babylonjs/core/Lights/directionalLight.js";
export { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial.js";
export { Mesh } from "@babylonjs/core/Meshes/mesh.js";
export { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh.js";
export { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder.js";
export { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";
export { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
export type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup.js";
export type { AssetContainer } from "@babylonjs/core/assetContainer.js";
export { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader.js";
export { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator.js";
export { ParticleSystem } from "@babylonjs/core/Particles/particleSystem.js";
export { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture.js";
export { GlowLayer } from "@babylonjs/core/Layers/glowLayer.js";
export { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin.js";
export { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate.js";
export type { PhysicsBody } from "@babylonjs/core/Physics/v2/physicsBody.js";
export {
  PhysicsMotionType,
  PhysicsPrestepType,
  PhysicsShapeType,
} from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin.js";
export type { IPhysicsCollisionEvent } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin.js";
export {
  CharacterSupportedState,
  PhysicsCharacterController,
} from "@babylonjs/core/Physics/v2/characterController.js";
