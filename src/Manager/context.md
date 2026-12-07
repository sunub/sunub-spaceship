# Manager Context

## 1. Role and Purpose
- **Scene & Object Orchestration**: Manager classes coordinate specific areas of game state, landscape configuration, environmental rendering parameters, window events, and GUI bindings.
- **World Management**: [WorldManager](file:///Users/sunub/workspace/sunub-spaceship/src/Manager/WorldManager.ts) coordinates the lifecycle of 3D assets (e.g. mountains, grass fields, tree structures, text/image guides, and crystals). It is responsible for terrain configuration and visibility triggers.
- **Project Interaction**: [ProjectManager](file:///Users/sunub/workspace/sunub-spaceship/src/Manager/ProjectManager.ts) handles interactive landmarks (`ProjectOutpost` instances), tracks user collision check states, and triggers pop-up/terminal view request events.
- **Infrastructure Events & Assets**: [EnvironmentManager](file:///Users/sunub/workspace/sunub-spaceship/src/Manager/EnvironmentManager.ts) controls environmental elements like fixed nighttime fogs. [GameEventManager](file:///Users/sunub/workspace/sunub-spaceship/src/Manager/GameEventManager.ts) handles viewport resize callbacks and tab focus checks. [UIManager](file:///Users/sunub/workspace/sunub-spaceship/src/Manager/UIManager.ts) prepares basic input guidelines.

## 2. Core Sub-domains
- There are no subdirectories in `src/Manager`. All files are inlined as manager implementations.

## 3. Shared Assets & Helpers
### Manager Classes
- **[EnvironmentManager](file:///Users/sunub/workspace/sunub-spaceship/src/Manager/EnvironmentManager.ts)**: Configures global environmental settings such as fog.
- **[GameEventManager](file:///Users/sunub/workspace/sunub-spaceship/src/Manager/GameEventManager.ts)**: Glues browser window events (resizing layouts, muting audio when tab becomes inactive) to inner logic triggers.
- **[ProjectManager](file:///Users/sunub/workspace/sunub-spaceship/src/Manager/ProjectManager.ts)**: Initializes interactive outposts (Sunub Blog, GitHub Page), tracks player distance triggers, and fires overlay window requests when the user is inside an outpost area.
- **[UIManager](file:///Users/sunub/workspace/sunub-spaceship/src/Manager/UIManager.ts)**: Prepares visual feedback utilities such as the input keys HUD indicator.
- **[WorldManager](file:///Users/sunub/workspace/sunub-spaceship/src/Manager/WorldManager.ts)**: Orchestrates the creation, visibility, placement, physics, and frame-by-frame updates of core environment models (terrain, grass instancing, floating rocks, lighting landmarks).

## 4. Directory Structure (Max Depth 3)
```
src/Manager/
├── EnvironmentManager.ts
├── GameEventManager.ts
├── ProjectManager.ts
├── UIManager.ts
└── WorldManager.ts
```
