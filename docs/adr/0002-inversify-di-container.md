# InversifyJS DI Container 도입 및 Factory/Singleton 분리

KTX2 텍스처 파이프라인 도입으로 자원 포맷별 Loader 관리가 복잡해지면서, InversifyJS 기반 DI Container를 도입하고 `IResourceService` 인터페이스로 모델과 Loader 선택 로직을 분리하기로 결정했다. 모델 인스턴스 생성은 Factory 바인딩, 시스템 서비스는 Singleton 바인딩으로 구분한다.

KTX2 전환 이전에는 모델이 자신이 사용하는 자원의 포맷을 알고, 그에 맞는 Loader를 직접 생성·관리해야 했다. KTX2 도입 후 `GLTFLoader`, `KTX2Loader`, `DRACOLoader`, `EXRLoader` 등 다양한 Loader가 필요해졌고, `KTX2Loader`는 WebGPU Renderer 참조와 Worker 풀 공유까지 요구했다. 프로젝트 규모가 커질수록 "어떤 객체에 어떤 Loader를 주입해야 하는가"라는 결합도 문제가 심화되었다.

## Considered Options

1. **모델이 Loader를 직접 생성** — 가장 단순하지만, 모든 모델이 Loader 생성 로직을 알아야 하고 KTX2Loader 공유가 불가능.
2. **글로벌 싱글톤 레지스트리** — Loader 공유는 가능하지만, 의존성이 암시적이라 테스트와 확장이 어렵다.
3. **InversifyJS DI Container** — `@inject` 데코레이터로 의존성을 명시적으로 선언. `Resources` 클래스가 `LoaderType` 기반으로 Loader를 내부에서 선택·캐싱하고, 모델은 `IResourceService.getItem(name)` 하나만 의존.

## Consequences

- 모든 서비스·모델의 생성이 DI Container를 통해 이루어지므로 `reflect-metadata` 폴리필이 앱 진입점에서 필요하다.
- 바인딩 모듈이 의존성 순서대로 로드되어야 한다 (유틸리티 → 서비스 → 모델 → 팩토리 → 매니저 → UI → 코어 → 컨트롤러).
- Factory/Singleton 구분 기준:
  - **Singleton**: 앱 전체에서 하나만 존재하는 시스템 서비스 (Camera, Physics, Rendering, Resources 등).
  - **Factory**: 씬에 여러 인스턴스가 배치되는 모델 (Grass, FloatCrystal, SpaceShip 등). 인스턴스별 파라미터 주입도 팩토리에서 처리.
- 새로운 모델 추가 시: `DITypes.ts`에 Symbol 추가 → `ModelModule.ts`에 바인딩 → `FactoryModule.ts`에 팩토리 바인딩 → `sources.ts`에 자원 선언. 이 순서를 따르면 모델 코드에서 Loader를 직접 참조할 필요가 없다.
