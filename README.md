# 까먹지마 (가칭)

받은 요청, 보낸 요청, 내 할 일 — 하나도 안 까먹게 쳐내는 개인 업무 비서 앱.

- 형태: 설치형 웹앱(PWA). 안드로이드 크롬에서 "앱 설치"하면 앱으로 설치되고 공유 메뉴에 뜬다. PC는 브라우저.
- 데이터: Supabase (`schema.sql`)
- AI 정리: Claude 예약 작업이 매시간 수신함(`status = 'inbox'`)을 정리해 `title·kind·person·arena·due·hard_due`를 채우고 `ai_suggested = true`로 표시한다. 사람은 앱에서 확정만 한다.
- 설정: `config.js`에 Supabase URL과 anon 키.
- 거치대 모드: 설정 → "거치대 모드 켜기"(또는 `?view=stand`). 한 번 켜면 그 기기는 다시 열어도 거치대 화면으로 시작한다. 읽기 전용이고, 이름과 개인 프로젝트 제목은 기본으로 가린다(`stand.js`).
