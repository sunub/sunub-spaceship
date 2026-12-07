# Services Context

## 1. Role and Purpose
- **System Decoupling**: Renders general services and interface specifications that separate high-level manager orchestration from the engine rendering layers and physical calculations.
- **Loop Orchestration**: [GameLoop](file:///Users/sunub/workspace/sunub-spaceship/src/Services/GameLoop.ts) drives updates per animation frame using structured phases (`lighting`, `physics`, `entry`, `logic`, `camera`, `render`, `cssRender`), switching execution logic depending on play mode (`entry`, `transition`, `full`).
- **Visibility Culling**: [TerrainVisibilityArea](file:///Users/sunub/workspace/sunub-spaceship/src/Services/TerrainVisibilityArea.ts) traces the camera's viewport intersection against the terrain plane, determining active visible radius bands and updating debug markers dynamically.
- **Physics Operations**: [PhysicsService](file:///Users/sunub/workspace/sunub-spaceship/src/Services/PhysicsService.ts) maps Rapier 3D configurations into convenient APIs (e.g. `createPhysicsBody`, `syncTransform`, `castShape`).

## 2. Core Sub-domains
- There are no subdirectories in `src/Services`. All files are inlined as services or interface definitions.

## 3. Shared Assets & Helpers
### Implementations
- **[GameLoop](file:///Users/sunub/workspace/sunub-spaceship/src/Services/GameLoop.ts)**: Frame coordinator executing state progression depending on play modes. Utilizes [GameLoopPhaseDefinition](file:///Users/sunub/workspace/sunub-spaceship/src/Services/GameLoopPhase.ts).
- **[TerrainVisibilityArea](file:///Users/sunub/workspace/sunub-spaceship/src/Services/TerrainVisibilityArea.ts)**: Tracks NDC frustum intersections with the ground floor, optimizing performance by culling hidden assets.
- **[PhysicsService](file:///Users/sunub/workspace/sunub-spaceship/src/Services/PhysicsService.ts)**: High-level wrapper for handling rigid body allocations and synchronizing 3D transformations.
- **[RaycastService](file:///Users/sunub/workspace/sunub-spaceship/src/Services/RaycasterService.ts)**: Traces point vectors from screen NDC down to custom target heights using a horizontal collision plane.
- **[SceneManager](file:///Users/sunub/workspace/sunub-spaceship/src/Services/SceneManager.ts)**: Basic layer helper wrapping scene additions and name lookups.

### Interfaces
- **[IGameObject](file:///Users/sunub/workspace/sunub-spaceship/src/Services/IGameObject.ts)**: Unified standard contract for model components incorporating update and render stages.
- **[IPhysicsEngine](file:///Users/sunub/workspace/sunub-spaceship/src/Services/IPhysicsEngine.ts)**: Abstract contract for lower-level physics setup.
- **[IPhysicsService](file:///Users/sunub/workspace/sunub-spaceship/src/Services/IPhysicsService.ts)**: Definition for physics integration utilities.
- **[IProjectManager](file:///Users/sunub/workspace/sunub-spaceship/src/Services/IProjectManager.ts)**: Declares behaviors expected for managing interactive portfolio landmarks.
- **[IResourceService](file:///Users/sunub/workspace/sunub-spaceship/src/Services/IResouceService.ts)**: Defines resource loading hooks, including type guards `isGltfModel` and `isCompressedTexture`.
- **[IWorldManager](file:///Users/sunub/workspace/sunub-spaceship/src/Services/IWorldManager.ts)**: Standard specification for preparing terrain structures and game elements.
- **[ISceneManager](file:///Users/sunub/workspace/sunub-spaceship/src/Services/ISceneManager.ts)**: Abstract contract for scene lookup queries.

## 4. Directory Structure (Max Depth 3)
```
src/Services/
├── GameLoop.ts
├── GameLoopPhase.ts
├── IGameObject.ts
├── IPhysicsEngine.ts
├── IPhysicsService.ts
├── IProjectManager.ts
├── IRaycastService.ts
├── IResouceService.ts
├── ISceneManager.ts
├── IWorldManager.ts
├── PhysicsService.ts
├── RaycasterService.ts
├── SceneManager.ts
└── TerrainVisibilityArea.ts
```
