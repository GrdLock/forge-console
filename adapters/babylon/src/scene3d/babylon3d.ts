/**
 * The Babylon.js imports of the 3D scene renderer, in one place (deep imports keep the game
 * page's bundle small; the side-effect imports register what thin instances, particles and
 * dynamic textures need).
 */
import "@babylonjs/core/Meshes/thinInstanceMesh.js";
import "@babylonjs/core/Materials/standardMaterial.js";
import "@babylonjs/core/Engines/Extensions/engine.dynamicTexture.js";
import "@babylonjs/core/Particles/solidParticleSystem.js";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent.js";
import "@babylonjs/core/Layers/effectLayerSceneComponent.js";
import "@babylonjs/loaders/glTF/index.js";

export type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine.js";
export { Constants } from "@babylonjs/core/Engines/constants.js";
export { Scene } from "@babylonjs/core/scene.js";
export { Color3, Color4 } from "@babylonjs/core/Maths/math.color.js";
export { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
export { FreeCamera } from "@babylonjs/core/Cameras/freeCamera.js";
export { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight.js";
export { DirectionalLight } from "@babylonjs/core/Lights/directionalLight.js";
export { PointLight } from "@babylonjs/core/Lights/pointLight.js";
export { SpotLight } from "@babylonjs/core/Lights/spotLight.js";
export { GrainPostProcess } from "@babylonjs/core/PostProcesses/grainPostProcess.js";
export { ChromaticAberrationPostProcess } from "@babylonjs/core/PostProcesses/chromaticAberrationPostProcess.js";
export { Light } from "@babylonjs/core/Lights/light.js";
export { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator.js";
export { GlowLayer } from "@babylonjs/core/Layers/glowLayer.js";
export { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration.js";
export { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial.js";
export { Mesh } from "@babylonjs/core/Meshes/mesh.js";
export { SubMesh } from "@babylonjs/core/Meshes/subMesh.js";
export { type Material } from "@babylonjs/core/Materials/material.js";
export { type PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial.js";
export { MultiMaterial } from "@babylonjs/core/Materials/multiMaterial.js";
export { Texture } from "@babylonjs/core/Materials/Textures/texture.js";
export { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture.js";
export { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh.js";
export { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh.js";
export { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";
export { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
export { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture.js";
export { SolidParticleSystem } from "@babylonjs/core/Particles/solidParticleSystem.js";
export { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder.js";
export type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup.js";
export type { AssetContainer } from "@babylonjs/core/assetContainer.js";
export { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader.js";
export { BoundingInfo } from "@babylonjs/core/Culling/boundingInfo.js";
export { ColorCurves } from "@babylonjs/core/Materials/colorCurves.js";
