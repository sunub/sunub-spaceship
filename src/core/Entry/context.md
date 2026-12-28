# Entry Context

## 1. Role and Purpose
- **Entry Domain Role**: Coordinates the initial loading scene, manages the asset loading progress UI, handles transition events (such as entering development mode or enabling the start button), and governs the fade-out/destruction sequence of the landing page screen.
- **Asset Loading & Progress**: Watches asset progress and updates elements in the DOM (`game-loader`, `loading-percentage`, `loading-txt`, `assets-remaining-label`, `assets-loaded-count`). Once loaded, it triggers `LoadingAnimation.setLoaded()` and enables launching (`entry-button`).
- **Failure Screen**: `showFailure()` in `failure.ts` explains why the 3D view could not start or has stopped, and shows the works as text (`#failed`). An inline script in `index.html` handles that page's buttons, so it opens even when no module script arrives.
- **3D Initialization**: Prepares the entry scene by setting up 3D models (`Planet`, `Atmosphere`, `AtmosphereLand`, `AtmosphereTreeLights`, `Background`, `LoadingAnimation`) under `src/core/Entry/model/` and updating them per frame.
- **Disposal**: Cleanly disposes of DOM nodes with CSS transitions to avoid layout reflow spikes, notifying the GameLoop via `EventBus` using the event `GameEvents.ENTRY_DISPOSED`.

## 2. Core Sub-domains
- **[Atmosphere](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/Atmosphere/Atmosphere.ts)**: Implements the atmosphere glow effect surrounding the planet. It utilizes [AtmosphereMaterial](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/Atmosphere/AtmosphereMaterial.ts) (a custom `MeshBasicNodeMaterial` written in TSL) which calculates light attenuation based on distance to a light position and adds a sinus-based time-varying pulsation.
- **[AtmosphereLand](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/AtmosphereLand/AtmosphereLand.ts)**: Renders the land mass/surface details of the atmosphere, sharing the same [AtmosphereMaterial](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/Atmosphere/AtmosphereMaterial.ts) class with different parameters (higher light intensity and radius).
- **[AtmosphereTreeLights](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/AtmosphereTreeLights/AtmosphereTreeLights.ts)**: Spawns instances of glowing tree light meshes across the atmosphere. Traverses the tree lights mesh model and constructs GPU-instanced standard node materials ([InstancedMesh](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/AtmosphereTreeLights/AtmosphereTreeLights.ts#L99-L103)) mapped with emission textures.
- **[Background](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/Background/Background.ts)**: Renders a large skybox (`BoxGeometry` sized 500x500x500) mapped with a space star texture. A custom TSL fragment node shader performs repeating grid-based random rotations and tile offset translations to simulate starry space, combining it with a subtle dark blue bloom color.
- **[LoadingAnimation](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/LoadingAnimation/LoadingAnimation.ts)**: Controls a green loading sphere orbiting around the planet. It spawns a tail/trail effect using an `InstancedMesh` with a custom [PlanetMaterial](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/Planet/PlanetMaterial.ts) that reads instance opacities (`instanceOpacity` attribute) and decays them gradually.
- **[Planet](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/Planet/Planet.ts)**: Renders the central planet sphere. It animates a pulsating Fresnel rim glow by updating the custom [PlanetMaterial](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/Planet/PlanetMaterial.ts)'s strength using a sin wave over time.
- **[AtmosphereCrystal](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/AtmosphereCrystal/AtmosphereCrystal.ts)**: *(Inactive)* A model class representing crystal lights, designed to wrap the `atmosphereCrystalLights` resource, but currently not instantiated or active within the main entry class.

## 3. Shared Assets & Helpers
- **[AtmosphereMaterialProps](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/Atmosphere/AtmosphereMaterial.ts#L21-L27)**: Configuration object for configuring atmosphere materials.
  - `uLightPosition?: Vector3`
  - `uDarkColor?: Color`
  - `uLightColor?: Color`
  - `uLightIntensity?: number`
  - `uLightRadius?: number`
- **[LandMaterialProps](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/AtmosphereLand/AtmosphereLandMaterial.ts#L17-L23)**: Configuration properties for `AtmosphereLandMaterial`. (Note: `AtmosphereLand` currently relies directly on `AtmosphereMaterial` instead of `AtmosphereLandMaterial`).
- **[PlanetMaterialProps](file:///Users/sunub/workspace/sunub-spaceship/src/core/Entry/model/Planet/PlanetMaterial.ts#L26-L36)**: Configuration properties for planet materials (fresnel, emission colors, noise uTime, and custom opacity node attributes).

## 4. Directory Structure (Max Depth 3)
```
src/core/Entry/
├── Entry.ts
├── failure.ts
├── index.ts
└── model/
    ├── Atmosphere/
    │   ├── Atmosphere.ts
    │   ├── AtmosphereMaterial.ts
    │   └── index.ts
    ├── AtmosphereCrystal/
    │   ├── AtmosphereCrystal.ts
    │   └── index.ts
    ├── AtmosphereLand/
    │   ├── AtmosphereLand.ts
    │   ├── AtmosphereLandMaterial.ts
    │   └── index.ts
    ├── AtmosphereTreeLights/
    │   ├── AtmosphereTreeLights.ts
    │   └── index.ts
    ├── Background/
    │   ├── Background.ts
    │   └── index.ts
    ├── LoadingAnimation/
    │   ├── LoadingAnimation.ts
    │   └── index.ts
    └── Planet/
        ├── Planet.ts
        ├── PlanetMaterial.ts
        ├── PlanetVertex.ts (empty)
        └── index.ts
```
