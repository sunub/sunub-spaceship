# Sunub Spaceship

WebGPU 기반 3D 포트폴리오 사이트. 우주선을 조종하여 프로젝트 랜드마크를 탐색하는 인터랙티브 경험을 제공한다.

## Language

### Asset Pipeline

**Source**:
런타임에 로드되는 개별 자원(3D 모델 또는 텍스처)의 선언. `[name, LoaderType, path, callback?]` 튜플 형태로 `sources.ts`에 정의된다.
_Avoid_: Asset definition, resource entry

**Compressed Texture**:
GPU가 디컴프레스 없이 직접 샘플링할 수 있는 포맷(BC7, ASTC, ETC2 등)으로 트랜스코딩된 텍스처. 이 프로젝트에서는 KTX2(Basis Universal) 컨테이너를 사용한다.
_Avoid_: GPU texture, optimized texture

**ETC1S**:
Basis Universal의 고압축·저품질 모드. 파일 크기가 작고 트랜스코딩이 빠르다. 여러 오브젝트에서 공유되는 텍스처에 사용한다.
_Avoid_: Basis LZ

**UASTC**:
Basis Universal의 저압축·고품질 모드. 노멀맵, 러프니스 등 정밀도가 중요한 텍스처에 사용한다.

**Embedded Texture**:
GLB 파일 내부에 포함된 텍스처. 해당 모델 전용으로 사용되며 `gltf-transform etc1s`로 빌드 타임에 KTX2로 변환된다.
_Avoid_: Inline texture, internal texture

**Standalone Texture**:
독립 `.ktx2` 파일로 분리된 텍스처. 여러 모델이 공유하거나 커스텀 셰이더에서 명시적으로 참조해야 할 때 사용한다.
_Avoid_: External texture, shared texture file

### Dependency Injection

**DIContainer**:
InversifyJS `Container` 인스턴스. 애플리케이션의 모든 의존성 바인딩을 관리하는 단일 진입점.
_Avoid_: IoC container, service locator

**GAME_CONTEXT**:
`Symbol` 기반의 의존성 식별자 상수 객체. `MODEL`, `FACTORY`, `CONTROLLER`, `MANAGER`, `SERVICE`, `UI`, `CORE`, `EXTERNAL`, `UTILITY` 카테고리로 분류된다.
_Avoid_: DI tokens, injection keys

**Factory Binding**:
호출마다 새 인스턴스를 반환하는 DI 바인딩. 씬에 여러 개 배치되는 모델(Grass, FloatCrystal 등)에 사용한다.

**Singleton Binding**:
앱 전체에서 하나의 인스턴스만 존재하는 DI 바인딩. Camera, Physics, Rendering 등 시스템 서비스에 사용한다.

### Boot Sequence

**Entry Scene**:
메인 게임 자원이 로드되는 동안 표시되는 로딩 화면. Planet, Atmosphere 등 최소한의 3D 모델과 진행률 UI로 구성된다.
_Avoid_: Loading screen, splash screen

**Two-Phase Loading**:
Entry Scene 자원을 먼저 로드하여 즉시 시각적 피드백을 제공한 뒤, 나머지 게임 자원을 백그라운드에서 로드하는 전략.
_Avoid_: Lazy loading, progressive loading
