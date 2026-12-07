# Core Domain Context

## 1. Role and Purpose
- **System Orchestration & Lifecycle**: Coordinates the initialization, boot sequence, and lifecycle of the application. The system boots via [GameBootstrapper](file:///Users/sunub/workspace/sunub-spaceship/src/core/GameBootstrapper.ts) which initializes WebGPU rendering, camera services, lighting, audio, and physics, loading entry resources first before enabling the game start sequence.
- **Game Coordination**: [Game](file:///Users/sunub/workspace/sunub-spaceship/src/core/Game.ts) acts as a thin orchestrator overseeing game object instantiation, interaction bridges (between UI, input triggers, and the environment), camera tracking transitions, and system cleanup.
- **Engine Core & Physics**: Wraps WebGPU rendering ([Rendering](file:///Users/sunub/workspace/sunub-spaceship/src/core/Rendering.ts)), custom light propagation ([Lighting](file:///Users/sunub/workspace/sunub-spaceship/src/core/Lighting.ts)), and the Rapier 3D physics engine ([Physics](file:///Users/sunub/workspace/sunub-spaceship/src/core/Physics.ts)).

## 2. Core Sub-domains
- **[Entry](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/context.md)**: Manages asset preloading status, loading scene progress UI, orbital loading animation, and coordinates the smooth fade transition into active gameplay.

## 3. Shared Assets & Helpers
### Dependency Injection (DI/)
- **[GAME_CONTEXT](file:///Users/sunub/workspace/sunub-spaceship/src/core/DI/DITypes.ts)**: Configures dependency injection symbols (InversifyJS) mapping objects to domains (`MODEL`, `FACTORY`, `CONTROLLER`, `MANAGER`, `SERVICE`, `UI`, `CORE`, `EXTERNAL`, `UTILITY`).
- **inversify.config.ts**: Container configurations binding various modules (`CoreModule`, `ServiceModule`, `ManagerModule`, `ControllerModule`, `ModelModule`, `FactoryModule`, `UIModule`, `UtilityModule`).

### Communication (EventBus/)
- **[EventBus](file:///Users/sunub/workspace/sunub-spaceship/src/core/EventBus/EventBus.ts)**: A type-safe publisher/subscriber communication system. Subscriptions (`on`) return a closure for seamless unsubscription.
- **[GameEvents](file:///Users/sunub/workspace/sunub-spaceship/src/core/EventBus/EventBusType.ts)**: Enumerates event definitions such as `TERMINAL_OPENED`, `TERMINAL_CLOSED`, `PLAYER_READY`, `RESIZE`, etc.

### Core Services & Rendering
- **[CSSRenderer](file:///Users/sunub/workspace/sunub-spaceship/src/core/CSSRenderer.ts)**: Implements standard `CSS2DRenderer` for displaying 2D HTML markers on top of the 3D canvas, adapting to viewport resizing.
- **[DOMManager](file:///Users/sunub/workspace/sunub-spaceship/src/core/DOMManger.ts)**: Selects canvas and parent viewport tags, managing focus and canvas dimensions.
- **[Project](file:///Users/sunub/workspace/sunub-spaceship/src/core/ProjectRegistry.ts)**: Acts as a registry for active user projects (e.g. Blog, GitHub) with metadata (title, URL, position vectors, and description tags).
- **[ServiceRegistry](file:///Users/sunub/workspace/sunub-spaceship/src/core/ServiceRegistry.ts)**: Independent singleton directory lookup for manually registering and resolving runtime service instances.

## 4. Directory Structure (Max Depth 3)
```
src/core/
├── CSSRenderer.ts
├── DOMManger.ts
├── DI/
│   ├── ControllerModule.ts
│   ├── CoreModule.ts
│   ├── DITypes.ts
│   ├── FactoryModule.ts
│   ├── ManagerModule.ts
│   ├── ModelModule.ts
│   ├── ServiceModule.ts
│   ├── UIModule.ts
│   ├── UtilityModule.ts
│   └── inversify.config.ts
├── Entry/
│   ├── Entry.ts
│   ├── context.md
│   ├── index.ts
│   └── model/
├── EventBus/
│   ├── EventBus.ts
│   └── EventBusType.ts
├── Game.ts
├── GameBootstrapper.ts
├── IDOMService.ts
├── Lighting.ts
├── Physics.ts
├── ProjectRegistry.ts
├── Rendering.ts
├── Scene.ts
└── ServiceRegistry.ts
```
