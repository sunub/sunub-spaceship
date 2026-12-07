# Camera Domain Context

## 1. Role and Purpose
- **Camera Controls & Transitions**: The Camera domain is responsible for PerspectiveCamera orchestration, integrating mouse/touch OrbitControls, executing smooth camera transition interpolations, and target culling coordinates.
- **Modes**: Controls three distinct view modes:
  - `orbit`: Manual orbital panning and zooming controls.
  - `follow`: Automatically follows the spaceship with easing.
  - `entry`: Static orbiting camera used during loading sequences.

## 2. Core Sub-domains
- **debug/**: Modular debug controllers enabling real-time adjustments of camera parameters, focus coordinates, and coordinates visualization via TweakPane.
- **instances/**: Hosts the concrete `Camera` class implementation along with its abstract contract `ICameraService`.

## 3. Shared Assets & Helpers
### Type Definitions (types/)
- **[CameraConfig](file:///Users/sunub/workspace/sunub-spaceship/src/Camera/types/index.ts)**: Configures parameters for PerspectiveCamera setup and initial viewing target.
```typescript
export interface CameraConfig {
    fov: number
    aspect: number
    near: number
    far: number
    targetX: number
    targetY: number
    targetZ: number
    position: {
        x: number
        y: number
        z: number
    }
}
```

### Implementations (instances/)
- **[Camera](file:///Users/sunub/workspace/sunub-spaceship/src/Camera/instances/Camera.ts)**: Implements manual orbit interactions, easing calculations for target follow, and TweakPane debugging module bindings.
- **[ICameraService](file:///Users/sunub/workspace/sunub-spaceship/src/Camera/instances/ICameraService.ts)**: Interfaces partitioning responsibilities for rendering (`ICameraRenderable`), control transitions (`ICameraControllable`), and debug setups (`ICameraDebuggable`).

### Debug Modules (debug/)
- **[CameraParametersDebugModule](file:///Users/sunub/workspace/sunub-spaceship/src/Camera/debug/Camera.ParametersDebug.ts)**: Debug panels binding camera properties like FOV and clip planes.
- **[CameraPositionDebugModule](file:///Users/sunub/workspace/sunub-spaceship/src/Camera/debug/Camera.PositionDebug.ts)**: Debug panels tracking and modifying camera positions.
- **[CameraTargetDebugModule](file:///Users/sunub/workspace/sunub-spaceship/src/Camera/debug/Camera.TargetDebug.ts)**: Debug panels directing targeting positions.

## 4. Directory Structure (Max Depth 3)
```
src/Camera/
├── debug/
│   ├── Camera.ParametersDebug.ts
│   ├── Camera.PositionDebug.ts
│   └── Camera.TargetDebug.ts
├── index.ts
├── instances/
│   ├── Camera.ts
│   └── ICameraService.ts
└── types/
    └── index.ts
```
