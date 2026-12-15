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

## 배포 (Vercel + Supabase)

주소: https://pdr-room.vercel.app (GitHub `main`에 push하면 Vercel이 `npm run build`로 빌드해 자동 배포)

1. Supabase 프로젝트를 만들고 `supabase/migrations/20261215120000_reservations.sql`을 SQL Editor로 실행
2. Vercel에서 이 저장소를 Import (Framework: Vite)
3. Vercel → Settings → Environment Variables에 `VITE_SUPABASE_URL`(프로젝트 URL, `https://<ref>.supabase.co`)과 `VITE_SUPABASE_PUBLISHABLE_KEY`(`sb_publishable_…`) 추가. 둘 다 공개용 값이다(`.env.example` 참고). 값을 바꾼 뒤에는 Redeploy해야 반영된다
4. 확인: 배포 주소에서 폼 아래에 "데모 모드" 문구가 없으면 Supabase에 연결된 것

Vercel Hobby는 비상업 용도 조건이 있고, 커밋 이메일이 계정 주인의 것이어야 배포된다.
