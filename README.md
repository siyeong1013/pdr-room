# PDR룸 예약

직원식당 별실(룸 1개, 최대 10명) 예약 사이트. 신청하면 바로 확정된다.

- 예약 단위: 매일 10:00~19:00 중 11:00~15:00을 뺀 30분 칸 (하루 10칸), 오늘부터 14일
- 한 칸에 인원 합이 10명까지 함께 예약할 수 있다 (칸마다 "빈 N")
- 입력: 이름, 연락처(다른 사람에게 안 보임, 취소할 때 필요), 소속 구분, 부서·브랜드·업체명, 사용 목적, 인원
- 규칙은 `src/lib/rules.ts`(화면)와 `supabase/migrations/*.sql`(서버, 동시 예약도 막음)에 같은 값으로 있다

## 실행

    npm install
    npm run dev      # Supabase 설정이 없으면 데모 모드(예약이 이 브라우저 localStorage에만 저장)
    npm test && npm run build

## 배포 (GitHub Pages + Supabase)

주소: https://siyeong1013.github.io/pdr-room/ (`main`에 올리면 `.github/workflows/pages.yml`이 빌드·배포)

1. Supabase 프로젝트를 만들고 `supabase/migrations/20261215120000_reservations.sql`을 SQL Editor로 실행
2. GitHub 저장소 Settings → Pages → Source를 **GitHub Actions**로
3. Settings → Secrets and variables → Actions → **Variables**에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` 추가 (둘 다 공개용 값, `.env.example` 참고)
4. Actions 탭에서 워크플로를 다시 실행하거나 `main`에 push

Vercel로도 그대로 배포된다(`BASE_PATH`가 없으면 `/`).
