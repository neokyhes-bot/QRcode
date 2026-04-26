# QR 코드 생성기 (Next.js + Supabase Auth)

shadcn 테마(`twitter.json`)를 적용한 QR 코드 생성기입니다.

## 기능

- Supabase 이메일/비밀번호 회원가입
- Supabase 이메일/비밀번호 로그인
- 로그아웃
- 로그인 사용자만 QR 코드 생성 및 PNG 다운로드

## 환경변수

`.env.local` 파일에 다음 값을 설정합니다.

```bash
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...
```

> 보안 주의: `service_role` 키는 절대 프론트엔드에 넣지 마세요.

## 실행 방법

```bash
npm install
npm run dev
```

브라우저에서 [http://localhost:3000](http://localhost:3000) 에 접속합니다.

## Vercel 배포

1. 프로젝트를 Vercel에 연결
2. Vercel Project Settings > Environment Variables에 아래 값 추가
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
3. 재배포
