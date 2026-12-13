# 🛸 오늘의기록 · 블로그 관제탑 (BLOG CONTROL TOWER)

네이버 블로그를 **공개 RSS만으로** 진단하는 경량 웹앱입니다.
로그인·비밀번호·유료 결제 없이, 블로그 ID 하나로 6축 건강도·발행 리듬·제목 체질·키워드 구조를 한 화면에 올려 줍니다.

- **공개 주소(Cloudflare Pages)**: https://todaylog.pages.dev/
- **API Worker**: https://todaylog-api.1029z.workers.dev (RSS 중계 · 기본 연결됨)
- **보조 주소(GitHub Pages)**: https://rudalsao03-ops.github.io/blog-tower/
- **기술**: 순수 HTML + CSS + Vanilla JS (외부 라이브러리 0개, 폰트·CDN 의존 없음)
- **렌더링**: 탭 5개 중 1개만 DOM에 활성화 → 스크롤·렉 없음. 그래프는 SVG, 은하수는 Canvas2D(보이는 동안에만 rAF).

## 5개 탭

| 탭 | 하는 일 |
|---|---|
| 🎯 **X-Ray 진단** | 블로그 ID/주소 → RSS 조회 → 6축 레이더 · 12주 발행 히트맵 · 제목 체질 4신호 · 글별 제목 점수 TOP/하위 · 인터랙티브 키워드 은하수 · **리포트 PNG 저장** |
| 🧬 **경쟁 DNA** | 내 블로그 + 경쟁 최대 3곳 동시 조회 → 레이더 겹쳐 그리기 · 항목별 승패 · 격차 요약 문장 |
| ✍️ **원고 X-Ray** | 제목·목표 키워드·본문 실시간 채점 + 저품질/어뷰징 위험 스캔 + **제목 5종 변주**(숫자·비교·체크리스트·질문·결론선행) 원클릭 복사 |
| 🔭 **블루오션 랩** | 내 블로그 키워드 빈도/제목 앞배치 실측 · 롱테일 조합기 · 포화도(경쟁 강도) 계산기 |
| 🔐 **승인·설정** | 당근 승인 코드 잠금 on/off · 초대 코드 발급·만료 관리 · Cloudflare Workers 연결 |

## RSS를 어떻게 읽나 (CORS 대응)

네이버 `rss.blog.naver.com/{id}.xml` 은 **CORS 헤더가 없어** 브라우저에서 직접 `fetch` 하면 실패합니다.
그래서 다음 순서로 자동 폴백합니다.

1. Cloudflare Worker (설정에 주소를 넣은 경우)
2. 직접 조회 (환경에 따라 성공)
3. `api.rss2json.com` JSON 변환 프록시
4. `api.allorigins.win` / `api.codetabs.com` XML 프록시
5. 실패 시 → **XML 직접 붙여넣기** (RSS 원문 열기 → Ctrl+A → 복사 → 붙여넣기)

성공한 응답은 30분간 localStorage에 캐시되어 재조회가 즉시 뜹니다.

> `todaylog.pages.dev` 빌드에는 **기본 Worker(`https://todaylog-api.1029z.workers.dev`)** 가 연결되어 있어, 별도 설정 없이 네이버 RSS를 원문 XML(태그 포함)로 받아옵니다. `🔐 승인·설정`에서 주소를 비우고 저장하면 공개 프록시(rss2json)로 폴백합니다.

## 당근 승인 코드 잠금

기본값은 **테스트/공개 모드**입니다. `🔐 승인·설정` 탭에서

1. **당근 승인 코드 잠금** 스위치를 켜고
2. 받는 사람 라벨 + 만료 기간(1/7/30일·무기한)을 골라 **초대 코드 생성** → `BT-XXXX-XXXX` 형식 코드가 발급·복사됩니다.

방문자는 그 코드를 넣어야 들어옵니다. 관리자는 주소에 `?admin=1` 을 붙이거나 로고를 5번 연타하면 항상 통과합니다.

> ⚠️ 이 잠금은 브라우저 저장소(localStorage) 기반 **간이 잠금**입니다. 소스를 열면 우회할 수 있습니다.
> 유료 배포·완전 잠금이 필요해지면 아래 Workers로 옮기세요.

## Cloudflare Workers로 100% 서버 잠금 (선택)

`worker.js` 를 Cloudflare Workers에 배포하면 ① RSS 중계(프록시 실패 해결) ② 서버 검증 코드 잠금이 됩니다.

```bash
npm i -g wrangler
wrangler deploy worker.js --name todaylog-api
# 환경 변수 ACCESS_CODE=BT-XXXX-XXXX 또는 KV 바인딩 BT_CODES 지정
```

> 현재 이 계정에는 `todaylog-api` 워커가 대시보드에서 배포되어 있습니다 → `https://todaylog-api.1029z.workers.dev`
> 확인: `/health` `{"ok":true,"service":"blog-tower","locked":false}` · `/rss?id=rudalsao` RSS 원문(46KB, item 22 · tag 22)

배포 후 앱의 `🔐 승인·설정 → Cloudflare Workers 연결` 에 `https://todaylog-api.1029z.workers.dev` 를 넣고 **연결 테스트**를 누르면 `/health` 로 확인됩니다.

## 데이터·프라이버시

- 모든 설정·캐시는 **사용자 브라우저(localStorage)** 에만 저장됩니다. 서버로 전송하지 않습니다.
- 조회하는 것은 `rss.blog.naver.com` 의 공개 피드뿐이며, 로그인·스크랩·비공개 글은 읽지 않습니다.
- 리포트 PNG는 브라우저에서 Canvas로 그려 바로 다운로드됩니다(업로드 없음).

## 알려진 한계

- 네이버 RSS는 **최근 22편**만 제공합니다. 12주 히트맵은 수집된 기간만 채워집니다.
- 검색량·문서수는 공개 API가 없어 포화도 계산기에 직접 입력합니다.
- RSS 프록시는 공개 서비스라 간헐적으로 막힐 수 있습니다. 그때는 XML 붙여넣기 또는 Worker를 쓰세요.
