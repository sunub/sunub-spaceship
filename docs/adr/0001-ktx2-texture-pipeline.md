# KTX2 텍스처 파이프라인 도입 및 포맷별 압축 전략

PNG/JPG/EXR 텍스처를 KTX2(Basis Universal) 포맷으로 전환하고, 텍스처 용도에 따라 ETC1S와 UASTC 프리셋을 분기하기로 결정했다.

PNG는 GPU가 직접 소비할 수 없는 포맷이므로, 런타임에 CPU가 zlib 디컴프레스 → RGBA 비트맵 변환 → GPU 업로드 과정을 거쳐야 한다. 씬에 텍스처가 10개 이상 존재하는 이 프로젝트에서는 이 CPU-side 디코딩 비용이 누적되어 초기 로딩 시간을 크게 늘렸다. KTX2로 전환하면 Basis Universal 트랜스코더가 Web Worker에서 병렬로 GPU 네이티브 포맷(BC7, ASTC, ETC2)으로 변환하므로 메인 스레드 블로킹이 사라지고, 결과물은 GPU가 디컴프레스 없이 직접 샘플링할 수 있어 GPU 메모리도 절약된다.

## Considered Options

1. **PNG 유지 + 해상도 축소** — 품질 저하가 심하고, CPU 디코딩 병목은 해결되지 않는다.
2. **WebP/AVIF** — CPU 디코딩 필요. GPU 직접 소비 불가.
3. **KTX2(Basis Universal)** — GPU 네이티브 포맷으로 트랜스코딩. 빌드 타임 변환 비용이 발생하지만 런타임 성능 이점이 압도적.

## Consequences

- 빌드 파이프라인에 `ktx create` (Khronos KTX-Software)과 `gltf-transform etc1s` 의존성이 추가된다.
- 텍스처 용도에 따른 프리셋 분기가 필요하다:
  - **여러 오브젝트에서 공유되는 텍스처** → ETC1S (`basis-lz`): 파일 크기 우선. 트랜스코딩 빠름.
  - **드물게 사용되고 시각적 임팩트가 큰 텍스처**(노멀맵, 러프니스) → UASTC: 정밀도 우선.
- GLB 모델 내부 텍스처(Embedded Texture)와 독립 `.ktx2` 파일(Standalone Texture)을 구분한다:
  - Embedded: 해당 모델 전용. `gltf-transform etc1s`로 GLB 내부에서 변환.
  - Standalone: 여러 모델이 공유하거나 커스텀 셰이더에서 명시적 참조. `ktx create`로 독립 변환.
- `KTX2Loader`는 WebGPU Renderer 참조와 Worker 풀 관리가 필요하므로, 싱글톤으로 공유해야 한다(`Resources.getSharedKTX2Loader`).
