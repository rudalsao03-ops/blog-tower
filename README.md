# 🛸 오늘의기록 · 블로그 관제탑

네이버 블로그를 **공개 RSS만으로** 진단하는 경량 웹앱입니다. 로그인·결제 없이 블로그 ID 하나로
6축 건강도, **점수 근거와 개선 처방**, 경쟁 비교, 원고 점검, 키워드 블루오션, **발행 골든타임**을 정리합니다.

- **손님 화면**: https://todaylog.pages.dev/
- **관리자 콘솔**: https://todaylog.pages.dev/admin
- **API Worker**: https://todaylog-api.1029z.workers.dev
- **보조 주소(GitHub Pages)**: https://rudalsao03-ops.github.io/blog-tower/
- 순수 HTML + CSS + Vanilla JS (외부 라이브러리 0개) · 라이트 모던 테마 · 탭 1개만 DOM 활성화

## 손님 화면 (4개 탭)

| 탭 | 하는 일 |
|---|---|
| 🎯 **X-Ray 진단** | 종합 진단 코멘트(감점 Top2·강점 Top2) → 6축 레이더 → **축별 가점/감점 근거 + 처방** → 발행 골든타임 → 12주 히트맵 → 글별 제목 점수(근거 배지) → 키워드 지도 → **리포트 PNG · 요약 복사** |
| 🧬 **경쟁 DNA** | 내 블로그 + 경쟁 최대 3곳 → 레이더 오버레이 · 항목별 승패 · 격차 문장 |
| ✍️ **원고 X-Ray** | 제목·키워드·본문 실시간 채점 + 어뷰징/저품질 위험 스캔 + 제목 5종 변주 |
| 🔭 **블루오션** | 키워드 빈도·제목 앞배치 실측 · 롱테일 조합기 · 포화도 계산기 |

**손님 화면에는 관리자 요소가 없습니다.** 설정 탭, 모드/잠금 칩, `?admin=1` 우회, 로고 연타 진입을 모두 제거했습니다.
잠금이 켜져 있으면 초대 코드 입력창만 뜨고, `?code=BT-…` 링크로 접속하면 자동으로 검증·입장합니다.

## 관리자 콘솔 (`/admin`)

- **비밀번호 잠금**: 입력한 비밀번호의 **SHA-256 해시만** 코드에 있습니다
  (`admin/admin.js`의 `ADMIN_HASH`). 원문은 코드·주석·커밋 어디에도 없습니다.
  화면 확인은 `crypto.subtle.digest('SHA-256', …)`, 서버 확인은 Worker의 `ADMIN_HASH` 환경 변수로 이중 검증합니다.
- **당근 승인 잠금 ON/OFF**: Worker + KV(`BT_CODES`)에 저장 → **모든 방문자 기기에 즉시 동기화**
- **초대 코드 발급**: 만료(1일/7일/30일/무기한) + 메모 → `BT-XXXX-XXXX-XXXX-XXXX` + `?code=` 링크 원클릭 복사
- **발급 내역**: 링크 복사 · 삭제(폐기) · 만료 정리
- **연결 상태**: Worker / KV / 코드 서명 / 현재 잠금 표시
- 손님 화면 열기 · 로그아웃

### 서명된 초대 코드 (Self-verifying)

```
BT-ABCD-EFGH-IJKL-MNOP
   └──┬──┘ └┬─┘ └──┬─┘
   만료일   난수   서명(HMAC-SHA256 → 32bit)
   (base32, epoch day)
```

- 만료일과 서명이 **코드 안에** 들어 있어 DB 조회 없이 검증됩니다(발급 내역은 관리 편의용 기록).
- 검증은 Worker의 `/verify`가 `BT_SECRET`으로 서명을 다시 계산해 비교합니다(어느 브라우저에서든 동일).
- 만료 여부는 코드만으로도 계산되며, 삭제한 코드는 `rev:` 목록으로 폐기되어 재사용할 수 없습니다.

## Worker 설정 (필수)

| 종류 | 이름 | 설명 |
|---|---|---|
| KV 바인딩 | `BT_CODES` | 잠금 상태 · 발급 내역 · 폐기 목록 |
| Secret | `BT_SECRET` | 코드·토큰 HMAC 서명키 (임의의 긴 문자열) |
| Secret | `ADMIN_HASH` | 관리자 비밀번호의 SHA-256 해시(hex 소문자) |

`worker.js`를 `todaylog-api`에 배포하고 위 3개를 연결하면 끝입니다.

### 엔드포인트

```
GET    /health                 → { ok, kv, signed, adminReady, lock }
GET    /state                  → { lock }          방문자 잠금 확인
GET    /verify?code=BT-…       → { ok, exp } | { ok:false, reason }
POST   /admin/login  { pin }   → { token }         (12시간 서명 토큰)
POST   /admin/lock   { lock }  → { lock }
GET    /admin/codes            → { codes:[…] }
POST   /admin/codes  { days, label } → { code, exp }
DELETE /admin/codes?code=…     → { ok }
GET    /rss?id=rudalsao        → 네이버 RSS XML (CORS 허용 · 10분 캐시)
```

## RSS 수집 경로

네이버 `rss.blog.naver.com/{id}.xml` 은 CORS 헤더가 없어 브라우저 직접 조회가 막힙니다. 다음 순서로 폴백합니다.

1. Worker 중계(`/rss`) 2. 직접 조회 3. `api.rss2json.com` 4. `allorigins` / `codetabs` 5. **XML 직접 붙여넣기**

성공 응답은 30분간 localStorage에 캐시됩니다.

## 배포

```bash
# 정적 사이트 = Cloudflare Pages(todaylog) Direct Upload
# Worker       = dash.cloudflare.com → Workers & Pages → todaylog-api → Edit code → Deploy
```

## 알려진 한계

- 네이버 RSS는 **최근 22편**만 제공합니다. 히트맵·골든타임은 수집된 기간/시각만 반영합니다.
- 검색량·문서수는 공개 API가 없어 포화도 계산기에 직접 입력합니다.
- 관리자 비밀번호가 6자리 숫자인 경우 해시가 짧아 대입 공격에 취약합니다. `/admin`은 `robots: noindex`이며,
  Worker 로그인에는 IP 기준 10회/10분 시도 제한이 걸려 있습니다. 더 강한 보호가 필요하면 더 긴 비밀번호로 바꾸세요.

## 데이터·프라이버시

- 설정·진단 캐시는 **브라우저(localStorage)** 에만 저장됩니다. 서버로 보내지 않습니다.
- 조회 대상은 `rss.blog.naver.com` 공개 피드뿐입니다(로그인·비공개 글 접근 없음).
- 리포트 PNG는 브라우저 Canvas로 그려 바로 다운로드합니다(업로드 없음).
