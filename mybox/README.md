# MYBOX 공동물건장

운영 메뉴: 랜드메이커 → 공동물건장 · MYBOX.

- 원본 읽기 전용. Excel은 바이너리 원본을 다운로드하므로 서식·인쇄 설정을 재작성하지 않는다.
- 세 루트만 조회한다. 서버는 직원의 실제 Supabase 사용자 ID를 확인하고 RLS는 같은 네 계정만 허용한다.
- 서버 예약 작업이 폴더 직접 조회 API로 하위 폴더를 순회한다. 페이지·폴더 진행 상태를 저장하고 실패한 작업은 재시도한다. 전체 순회 완료 후에만 누락 상태를 갱신한다. 원본 삭제 API는 호출하지 않는다.
- 1분마다 작업 필요 여부를 확인하고, 한 번의 전체 순회 완료 후 15분 뒤 다음 순회를 시작한다. PC가 켜져 있을 필요가 없다. 열린 메뉴는 60초마다 색인을 자동 갱신한다.
- 시흥시 법정동의 유일한 첫 글자만 확정한다. 사용자가 확인한 안=안현동, 과=과림동, 거=거모동을 포함한다. 장/하 등 동명이 겹치면 명시된 폴더명으로만 해소하며, 그 밖에는 미분류한다. 외부 도시 표기는 시흥으로 바꾸지 않는다.
- 면적은 명시된 평수만, 금액은 명시된 억/만 표기만 추출한다. 유형·지목·층이 없으면 추측하지 않는다.
- 자동 연결은 동·번지가 같고 조건 비교를 통과한 후보가 하나일 때만 확정한다. 나머지는 확인 후보로 남긴다. 수동 확정·연결 해제는 동기화 후에도 유지한다. 연결 저장에는 버전 비교를 적용한다.
- 다필지 매물은 랜드메이커에 등록된 개별 필지 주소도 비교한다. 파일명의 `외N`만으로 추가 필지 번호를 만들지 않는다.
- 중복 의심은 이름·크기가 같은 파일이다. 동일 파일 해시 검사 결과가 아니다.
- 다운로드 시 현재 파일 속성과 상위 폴더를 재검증하고 서버에서 일회용 URL을 소비한다. PAT 및 다운로드 URL을 프런트엔드에 전달하지 않는다.

## 운영 제한

MYBOX 내 정확한 폴더 바로가기 URL과 온라인 Office 편집 URL은 확인된 공식 API 응답에 없다. 따라서 폴더 경로 복사와 MYBOX 열기를 제공한다. 직접 편집·원본 저장·동시 Excel 편집 잠금은 구현하지 않는다. 이 서비스는 원본을 덮어쓰지 않는다.

실제 토큰 만료일이 제공되지 않아 추정 날짜를 등록하지 않았다. 관리자 이보배 계정에서 MYBOX에 표시된 만료일을 입력하면 30/7/1일 알림을 생성한다. 알림은 앱 내부에서 제공하며 메일·메신저 발송 기능은 없다.

임대물건은 초기 조회 시 0개였고 후속 자동 순회에서 8개를 감지했다. 해당 파일명에는 보증금·월세가 없어 미분류한다. 숫자만 있는 무단위 금액도 미분류한다.

## 서버 구성

`landmaker-mybox-probe`: 직원 전용 읽기 진단. JWT gateway 활성화.
`landmaker-mybox`: 직원 인증 또는 서버 스케줄러 전용 토큰을 코드 내부에서 검증. 서버 예약 작업을 위해 gateway JWT 검증은 끄고, 모든 액션에 각각 인증을 강제한다.

`lm_mybox_private.control`: 공개 스키마 밖의 예약 토큰·작업 큐·잠금.
`lm_mybox_private.business_backup`: 작업 시작 시점의 공동자료·매물 수정자료·신규매물 사본. 기존 Access 원본은 수정하지 않는다.
`lm_mybox_files`, `lm_mybox_properties`, `lm_mybox_addresses`, `lm_mybox_candidates`, `lm_mybox_links`, `lm_mybox_preferences`, `lm_mybox_status`, `lm_mybox_alerts`: 추가한 색인·연결·설정 테이블.

무거운 연결 집계는 REST의 8초 제한을 피하기 위해 DB 예약 작업에서 실행한다. 공개 RPC 실행 권한은 service_role에만 부여하며, private 스키마와 예약 토큰은 직원도 직접 읽을 수 없다.

## 검증

`npm ci --prefix mybox --ignore-scripts`
`npm test --prefix mybox`

모의 응답 기반 테스트와 실제 실접속 테스트를 구분한다. 실제 신규 파일 생성/이름 변경/원본 저장 충돌은 원본 변경 금지에 따라 수행하지 않았다.

공식 문서:
- https://developers.mybox.naver.com/docs/search_files_resources
- https://developers.mybox.naver.com/docs/search_folders_resources
- https://developers.mybox.naver.com/docs/dms_list
- https://developers.mybox.naver.com/docs/dms_resourceId
- https://developers.mybox.naver.com/docs/files_download

운영 브라우저 검증: 이보배 계정에서 안현동+토지100~200평 복합검색 14개, 실제 XLSX 원본 다운로드, 사진 4032×3024 디코딩, 원본 확대·사진 넘기기를 확인했다. 별도 MYBOX 테스트 28개 통과. 기존 회귀 테스트 4개 파일은 변경 전 원본에서도 동일한 종료 후 비동기 오류로 실패하며, 개별 검증 11개는 통과했다.
