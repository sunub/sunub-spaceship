# DI Context

## 1. Role and Purpose
- **의존성 주입 및 객체 수명 주기 관리**: InversifyJS를 활용하여 애플리케이션의 느슨한 결합(Loose Coupling)과 의존성 그래프를 관리합니다.
- **모듈화된 바인딩 설정**: 코어, 서비스, 매니저, 모델, 팩토리, UI, 유틸리티 영역별로 바인딩 설정을 `ContainerModule` 단위로 분리하여 관리하고, 단일 진입점인 `inversify.config.ts`에서 의존성 순서에 따라 로드합니다.
- **타입 세이프 심볼 매핑**: 문자열 대신 고유한 `Symbol` 구조체인 `GAME_CONTEXT`([DITypes.ts](file:///Users/sunub/workspace/sunub-spaceship/src/core/DI/DITypes.ts))를 사용하여 런타임 의존성 확인 및 타입 안정성을 제공합니다.

## 2. Core Sub-domains
- *DI 폴더는 구조적으로 단일 레벨의 설정 파일들로 구성되어 있어 하위 도메인이 존재하지 않습니다.*

## 3. Shared Assets & Helpers
### DI 설정 및 진입점
- **[inversify.config.ts](file:///Users/sunub/workspace/sunub-spaceship/src/core/DI/inversify.config.ts)**: 전역 `DIContainer`를 생성하고 각 모듈을 의존성 순서(유틸리티 → 서비스 → 모델 → 팩토리 → 매니저 → UI → 코어 → 컨트롤러)에 맞춰 로드합니다.
- **[DITypes.ts](file:///Users/sunub/workspace/sunub-spaceship/src/core/DI/DITypes.ts)**: 애플리케이션 전반에서 사용되는 의존성 식별자 상수를 정의하는 `GAME_CONTEXT` 객체를 정의합니다.
  - `MODEL`, `FACTORY`, `CONTROLLER`, `MANAGER`, `SERVICE`, `UI`, `CORE`, `EXTERNAL`, `UTILITY` 카테고리 분류 제공.

### 바인딩 모듈 (Modules)
- **[CoreModule.ts](file:///Users/sunub/workspace/sunub-spaceship/src/core/DI/CoreModule.ts)**: Game, Scene, Camera, Physics, Rendering, EventBus, Audio, Entry 등 핵심 코어 라이프사이클 클래스를 싱글톤으로 바인딩합니다.
- **[ServiceModule.ts](file:///Users/sunub/workspace/sunub-spaceship/src/core/DI/ServiceModule.ts)**: `PhysicsService`, `RaycastService`, `Resources`, `TerrainVisibilityArea` 등의 공유 비즈니스 서비스를 바인딩합니다.
- **[ManagerModule.ts](file:///Users/sunub/workspace/sunub-spaceship/src/core/DI/ManagerModule.ts)**: `DOMManager`, `InputManager`, `WorldManager`, `SceneManager`, `ProjectManager`, `EnvironmentManager` 등의 매니저 레이어를 싱글톤 바인딩합니다.
- **[ControllerModule.ts](file:///Users/sunub/workspace/sunub-spaceship/src/core/DI/ControllerModule.ts)**: 우주선 이동, 카메라 시점 제어, 애니메이션 및 입력 핸들러 등 컨트롤러 인스턴스들을 바인딩합니다.
- **[ModelModule.ts](file:///Users/sunub/workspace/sunub-spaceship/src/core/DI/ModelModule.ts)**: 3D 월드를 구성하는 메쉬 및 그래픽 모델들(SpaceShip, Floor, Grass 등)을 바인딩합니다.
- **[FactoryModule.ts](file:///Users/sunub/workspace/sunub-spaceship/src/core/DI/FactoryModule.ts)**: 동적 3D 모델 생성을 담당하는 팩토리 클래스들을 바인딩합니다.
- **[UIModule.ts](file:///Users/sunub/workspace/sunub-spaceship/src/core/DI/UIModule.ts)**: 터미널 오버레이, 알림 시스템, 입력 인디케이터 등의 UI 요소를 바인딩합니다.
- **[UtilityModule.ts](file:///Users/sunub/workspace/sunub-spaceship/src/core/DI/UtilityModule.ts)**: 시간 제어, 화면 리사이즈 등 범용 유틸리티 요소를 바인딩합니다.

## 4. Directory Structure (Max Depth 3)
```
src/core/DI/
├── ControllerModule.ts
├── CoreModule.ts
├── DITypes.ts
├── FactoryModule.ts
├── ManagerModule.ts
├── ModelModule.ts
├── ServiceModule.ts
├── UIModule.ts
├── UtilityModule.ts
└── inversify.config.ts
```
