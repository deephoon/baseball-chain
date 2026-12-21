# 야구 측정 장비 내보내기 형식 조사

조사일: 2026-12-21. 목적: 앱 "장비 기록 가져오기"의 근거. 구현: `lib/devices/import.ts`(변환), `components/DeviceImport.tsx`(화면, `/report?import=1`), 시험 `scripts/devices.test.ts`.

이 문서에는 헤더 · 단위 · 대응표 · 출처만 둡니다. 조사에 쓴 공개 파일의 행 값과 선수 정보는 넣지 않습니다(라이선스 표시 없음). 시험 픽스처 `scripts/fixtures/devices/*.csv`는 헤더만 이 문서와 같고 값은 직접 만든 가짜 값입니다.

표기: **확인** = 이번 조사에서 원문 문서나 실제 파일을 직접 읽음 / **추론** = 확인한 근거에서 끌어냄(근거 적음) / **미확인** = 원문을 못 읽었거나 근거가 제3자 요약뿐.

앱 칸 기준: `supabase/migrations/0002_video_sessions.sql`, `supabase/migrations/0003_reps.sql`(1행 = 투구 1개 또는 스윙 1번, `source = 'device'`).

---

## 0. 한눈에 표

| 장비 | 내보내기 형식 | 1행 단위 | 헤더 확인 수준 | 단위 · 부호 확인 수준 | 공개 샘플 | 가져오기 난이도 |
|---|---|---|---|---|---|---|
| TrackMan (V3 경기 · B1 포터블) | CSV(FTP 폴더, Data API) | 투구 1개 | 확인(공식 용어집 232칸 + 실제 파일 167칸) | 확인(단위: 용어집, 좌우 부호: 실제 파일 24개 · 몸에 맞는 공 29개로 검증) | 있음(저장소에 넣지 않음) | 쉬움 |
| Yakkertech | CSV(TrackMan 호환 칸 + `yt_` 칸) | 투구 1개 | 확인(실제 파일, 판마다 칸 이름 다름) | 확인(2023 파일), 최신판 미확인 | 있음(저장소에 넣지 않음) | 쉬움 |
| Rapsodo Pitching 2.0/3.0 | CSV(상위 클라우드 구독), 구형 XLSX | 투구 1개 | 추론(공개 템플릿 파일 + 제3자 가져오기 코드 2곳 일치) | 추론(mph · 인치 · 투수 오른쪽 +) | 헤더만 있음(값 빈 템플릿) | 보통 |
| Rapsodo Hitting 2.0/3.0 | CSV(상위 클라우드 구독) | 타구 1개 | 미확인(일부 칸 이름만 추론) | 일부 확인(Exit Direction 부호) | 없음 | 막힘(샘플 필요) |
| Blast Motion (Baseball) | CSV · Excel(앱, Blast Connect 웹) | 스윙 1번(개인) / 선수 1명 요약(팀 보고서) | 추론(제3자 코드 3곳 일치) | 추론(열 이름에 단위가 붙음) | 없음(공개된 것은 합성 파일뿐) | 보통 |
| HitTrax | 미확인(내보내기 경로 문서 못 찾음) | 타구 1개 | 추론(제3자 코드 + OBP 가공본 일치) | 일부 확인(OBP: 존 번호 · 좌우 부호) | 없음(OBP 파일은 가공본) | 어려움 |
| Pocket Radar (Smart Coach) | CSV(Pocket Radar Sports 앱) | 측정 1회(추론) | 미확인 | 미확인(앱 설정 MPH/KPH는 확인) | 없음 | 막힘(샘플 필요) |
| Pocket Radar (Ball Coach) | 없음(앱 연결 안 됨) | — | — | — | — | 손 입력만 |
| Diamond Kinetics | 웹 앱 내보내기(미확인) | 스윙 1번(추론) | 미확인(칸 이름 2개만 추론) | 미확인 | 없음 | 막힘(샘플 필요) |
| Driveline TRAQ | 미확인 | — | — | — | — | 막힘 |
| Hawk-Eye | 사용자 내보내기 없음(추론). MLB는 Baseball Savant CSV | 투구 1개(Savant) | 확인(기존 `pipeline/statcast`) | 확인(기존 문서 2.4절) | — | 해당 없음 |

결론:
- **지금 바로 만들 수 있는 것**: TrackMan CSV, Yakkertech CSV. 실제 파일로 칸 이름, 날짜 형식, 단위, 좌우 부호, 값 목록을 모두 확인함.
- **샘플 1개만 있으면 되는 것**: Rapsodo Pitching, Blast Motion. 칸 이름은 제3자 코드 여러 곳이 같은 이름을 씀. 단위 · 부호만 실제 파일로 확인하면 됨.
- **막힌 것**: Rapsodo Hitting, HitTrax, Pocket Radar, Diamond Kinetics, TRAQ. 실제 내보내기 파일의 헤더를 못 봄.

---

## 1. 모든 장비에 공통인 가져오기 규칙

1. **칸은 이름으로 찾는다. 순서로 찾지 않는다.** 같은 TrackMan V3 파일이라도 2022년 파일과 2025년 파일의 칸 순서가 다름(확인: 두 파일 칸 집합은 같고 4번째 칸부터 순서가 다름). 공식 용어집 순서와도 다름(확인).
2. **헤더 위 머리말 줄을 건너뛴다.** Rapsodo는 `"Player ID:"`, `"Player Name:"`, 빈 줄 뒤에 헤더가 옴(추론). Blast도 머리말 몇 줄 뒤에 헤더가 옴(추론). 헤더 행은 "알려진 칸 이름이 가장 많이 들어 있는 줄"로 찾는다.
3. **BOM · 줄바꿈 · 따옴표.** TrackMan · Yakkertech 실제 파일은 BOM 없음, TrackMan은 CRLF, Yakkertech 2023 파일은 LF(확인). `"Last, First"`처럼 쉼표가 든 값은 큰따옴표로 감쌈(확인). 소수점은 `.`, 구분자는 `,`(확인, 두 장비). `utf-8-sig`로 읽으면 BOM이 있어도 됨.
4. **엑셀로 열었다 저장한 파일을 조심한다.** 같은 Yakkertech 리그 파일인데 한쪽은 `5/26/2023`, 다른 쪽은 `7/3/23`이고 CRLF로 바뀌어 있음(확인). 엑셀 재저장이 원인으로 보임(추론). 날짜 형식을 여러 개 받아야 함.
5. **단위는 파일마다 판정한다.** 장비 설정에 따라 mph/km/h, ft/m이 바뀜(TrackMan 확인, 나머지 추론). 속도 값 범위로 판정하면 위험함. 유소년 km/h(80~100)와 성인 mph(80~100)가 겹침(추론). 길이 칸(투구 높이 등)으로 판정하거나 사용자에게 묻는다.
6. **좌우 부호는 장비마다 반대일 수 있다.** 앱 `plate_x`는 포수 시점 오른쪽(1루 쪽) +(확인 `0003_reps.sql:12`). TrackMan · Yakkertech · Rapsodo는 3루 쪽이 +라서 부호를 뒤집어야 함(2·3·4절).
7. **앱 칸 범위를 넘는 값은 비운다.** `pitch_speed_kmh` 30~180, `exit_velo_kmh` 20~220, `bat_speed_kmh` 20~180, `plate_x` −1.5~1.5 m, `plate_z` −0.5~2.5 m, `launch_angle_deg` −90~90(확인 `0002_video_sessions.sql:26-28`, `0003_reps.sql:13-15`). 범위 밖이면 행 전체를 버리지 말고 그 칸만 null로 두고 개수를 보여 줌(추론: 행을 버리면 rep_index가 비고 사용자는 이유를 모름).
8. **누가 "나"인지 사용자가 고른다.** TrackMan · Yakkertech 파일 1행에는 투수와 타자가 함께 있음. `motion_type`, `handedness`가 필수(확인 `0002_video_sessions.sql:12-13`)라서, 가져올 때 "이 파일에서 나는 투수 OOO / 타자 OOO"를 골라야 함.

### 1.1 앱 칸 공통 변환식

| 원래 단위 | 앱 단위 | 식 |
|---|---|---|
| mph | km/h | × 1.609344 |
| m/s | km/h | × 3.6 |
| ft | m | × 0.3048 |
| in | m | × 0.0254 |
| cm | m | × 0.01 |

### 1.2 존 칸(`zone`) 계산

앱 `zone`은 타자 기준 3×3: 행 = 높/중/낮, 열 = 몸쪽/가운데/바깥쪽, `in-1` = 높은 몸쪽, `in-9` = 낮은 바깥쪽, 밖이면 `out`(확인 `0002_video_sessions.sql:31`).

저장소에 이미 같은 계산이 있음(확인 `pipeline/statcast/prep.py:64-66`, `pipeline/statcast/model.py:19-20`):

```
x_away = plate_x            (우타자, 우타자는 3루 쪽 = 포수 왼쪽 = 음수 쪽에 섬)
x_away = -plate_x           (좌타자)
z_norm = (plate_z - sz_bot) / (sz_top - sz_bot)

열 경계(ft, 바깥 +): XB = [-1.1, -0.277, 0.277, 1.1]  → m로 [-0.335, -0.0844, 0.0844, 0.335]
행 경계(정규화):      ZB = [-0.3, 1/3, 2/3, 1.3]
경계 밖 → 'out'
행 = 높(z_norm ≥ 2/3) 0 / 중 1 / 낮 2,  열 = 몸쪽 0 / 가운데 1 / 바깥 2
zone = 'in-' + (행 × 3 + 열 + 1)
```

- `sz_top`, `sz_bot`(존 위 · 아래)는 장비 파일에 대개 없음. TrackMan 새 용어집에는 `FrontStrikeZoneTop/Bottom`이 있으나 실제 공개 파일에는 없었음(확인). 없으면 기본값이 필요함. 기본값(예: 선수 키 비례 또는 고정 0.46~1.07 m)은 **결정 필요**(미확인: 어느 값이 맞는지 근거 없음).

---

## 2. TrackMan (V3 경기용, B1 포터블)

### 2.1 내보내기 경로

| 항목 | 내용 | 수준 |
|---|---|---|
| 경로 | 세션이 끝나면 TrackMan 서버가 CSV를 만들어 **조직 FTP 폴더**(`ftp.trackmanbaseball.com`)에 올림. FileZilla 등으로 내려받음 | 확인 [FTP 글](https://support.trackmanbaseball.com/hc/en-us/articles/41631252619291), [CSV 전달 글](https://support.trackmanbaseball.com/hc/en-us/articles/47719303440539) |
| B1 흐름 | B1 → iPad(B1 앱) → TrackMan 서버 → Team Portal → FTP(CSV) | 확인 [B1 데이터 흐름](https://support.trackmanbaseball.com/hc/en-us/articles/48047408474907) |
| verified / unverified | `/verified/`(검수 완료, 정규 시즌 V3는 24~48시간 뒤), `/unverified/`(자동 업로드, 30분 안). 파일 이름에 "verified"/"unverified"가 들어가기도 함 | 확인 [검수 글](https://support.trackmanbaseball.com/hc/en-us/articles/38105356165531), [CSV 사양](https://support.trackmanbaseball.com/hc/en-us/articles/47718012627611) |
| 개별 요청 | Data Desk(`datadesksupervisors@trackman.com`)에 이름 · 조직 · 세션 날짜로 요청 | 확인 [요청 글](https://support.trackmanbaseball.com/hc/en-us/articles/32738741200411) |
| Data API | 선택 추가 기능. 별도 서비스 약관 서명 필요. 세션 공 추적 데이터는 2023년 4월부터 FTP/CSV 대안으로 제공 | 확인 [Data API 소개](https://support.trackmanbaseball.com/hc/en-us/articles/5089419125403) |
| 개인 선수 | 개인이 직접 내려받는 경로는 문서에 없음. 조직(팀 · 아카데미) 계정이 받음. 선수는 소속 시설에서 CSV를 받아 와야 함 | 추론(위 글 모두 "organization" 기준) |
| 사설 세션 수정 | Team Portal의 Session Review에서 사설 세션 메타데이터를 고치면 unverified CSV를 FTP로 다시 보냄 | 확인 [Session Review](https://support.trackmanbaseball.com/hc/en-us/articles/30722262897948) |
| 파일 이름 | 경기 파일은 `YYYYMMDD-Stadium-N.csv`(= `GameID` 값과 같음) | 확인(공개 파일) |

### 2.2 헤더 원문

**공식 용어집 순서(232칸)** — "CSV를 내보낼 때 기본 순서"라고 적힘. 확인 [Radar Glossary Of V3 Terms](https://support.trackmanbaseball.com/hc/en-us/articles/5089413493787)(웹은 403, Zendesk API `…/api/v2/help_center/en-us/articles/5089413493787.json`로 읽음, 최종 수정 2026-08-06)

```
PitchNo,Date,Time,UTCDate,UTCTime,LocalDateTime,UTCDateTime,PAofInning,PitchofPA,Pitcher,PitcherId,PitcherThrows,PitcherTeam,Batter,BatterId,BatterSide,BatterTeam,PitcherSet,Inning,Top/Bottom,Outs,Balls,Strikes,TaggedPitchType,AutoPitchType,PitchCall,KorBB,TaggedHitType,AutoHitType,PlayResult,OutsOnPlay,RunsScored,Notes,RelSpeed,VertRelAngle,HorzRelAngle,SpinRate,SpinAxis,Tilt,RelHeight,RelSide,Extension,VertBreak,InducedVertBreak,HorzBreak,PlateLocHeight,PlateLocSide,ZoneSpeed,VertApprAngle,HorzApprAngle,ZoneTime,ExitSpeed,Angle,Direction,HitSpinRate,PositionAt110X,PositionAt110Y,PositionAt110Z,Distance,LastTrackedDistance,Bearing,HangTime,pfxx,pfxz,x0,y0,z0,vx0,vy0,vz0,ax0,ay0,az0,HomeTeam,AwayTeam,Stadium,Level,League,GameID,PitchUID,System,HomeTeamForeignID,AwayTeamForeignID,GameForeignID,Catcher,CatcherId,CatcherThrows,CatcherTeam,GameUID,PlayID,EffectiveVelo,MaxHeight,MeasuredDuration,SpeedDrop,PitchLastMeasuredX,PitchLastMeasuredY,PitchLastMeasuredZ,PitchTrajectoryXc0,PitchTrajectoryXc1,PitchTrajectoryXc2,PitchTrajectoryYc0,PitchTrajectoryYc1,PitchTrajectoryYc2,PitchTrajectoryZc0,PitchTrajectoryZc1,PitchTrajectoryZc2,ContactPositionX,ContactPositionY,ContactPositionZ,HitSpinAxis,HitTrajectoryXc0,HitTrajectoryXc1,HitTrajectoryXc2,HitTrajectoryXc3,HitTrajectoryXc4,HitTrajectoryXc5,HitTrajectoryXc6,HitTrajectoryXc7,HitTrajectoryXc8,HitTrajectoryYc0,HitTrajectoryYc1,HitTrajectoryYc2,HitTrajectoryYc3,HitTrajectoryYc4,HitTrajectoryYc5,HitTrajectoryYc6,HitTrajectoryYc7,HitTrajectoryYc8,HitTrajectoryZc0,HitTrajectoryZc1,HitTrajectoryZc2,HitTrajectoryZc3,HitTrajectoryZc4,HitTrajectoryZc5,HitTrajectoryZc6,HitTrajectoryZc7,HitTrajectoryZc8,ThrowSpeed,PopTime,ExchangeTime,TimeToBase,CatchPositionX,CatchPositionY,CatchPositionZ,ThrowPositionX,ThrowPositionY,ThrowPositionZ,BasePositionX,BasePositionY,BasePositionZ,ThrowTrajectoryXc0,ThrowTrajectoryXc1,ThrowTrajectoryXc2,ThrowTrajectoryYc0,ThrowTrajectoryYc1,ThrowTrajectoryYc2,ThrowTrajectoryZc0,ThrowTrajectoryZc1,ThrowTrajectoryZc2,PitchReleaseConfidence,PitchLocationConfidence,PitchMovementConfidence,HitLaunchConfidence,HitLandingConfidence,CatcherThrowCatchConfidence,CatcherThrowReleaseConfidence,CatcherThrowLocationConfidence,SpinAxis3dLongitudinalAngle,SpinAxis3dTransverseAngle,SpinAxis3dActiveSpinRate,SpinAxis3dSpinEfficiency,SpinAxis3dTilt,SpinAxis3dVectorX,SpinAxis3dVectorY,SpinAxis3dVectorZ,SpinAxis3dSeamOrientationRotationX,SpinAxis3dSeamOrientationRotationY,SpinAxis3dSeamOrientationRotationZ,SpinAxis3dSeamOrientationBallAngleHorizontalAmb1,SpinAxis3dSeamOrientationBallAngleVerticalAmb1,SpinAxis3dSeamOrientationBallXAmb1,SpinAxis3dSeamOrientationBallYAmb1,SpinAxis3dSeamOrientationBallZAmb1,SpinAxis3dSeamOrientationBallAngleHorizontalAmb2,SpinAxis3dSeamOrientationBallAngleVerticalAmb2,SpinAxis3dSeamOrientationBallXAmb2,SpinAxis3dSeamOrientationBallYAmb2,SpinAxis3dSeamOrientationBallZAmb2,SpinAxis3dSeamOrientationBallAngleHorizontalAmb3,SpinAxis3dSeamOrientationBallAngleVerticalAmb3,SpinAxis3dSeamOrientationBallXAmb3,SpinAxis3dSeamOrientationBallYAmb3,SpinAxis3dSeamOrientationBallZAmb3,SpinAxis3dSeamOrientationBallAngleHorizontalAmb4,SpinAxis3dSeamOrientationBallAngleVerticalAmb4,SpinAxis3dSeamOrientationBallXAmb4,SpinAxis3dSeamOrientationBallYAmb4,SpinAxis3dSeamOrientationBallZAmb4,FrontStrikeZoneTop,FrontStrikeZoneBottom,FrontStrikeZoneLeft,FrontStrikeZoneRight,MiddleStrikeZoneTop,MiddleStrikeZoneBottom,MiddleStrikeZoneLeft,MiddleStrikeZoneRight,BackStrikeZoneTop,BackStrikeZoneBottom,BackStrikeZoneLeft,BackStrikeZoneRight,MiddlePlateLocHeight,MiddlePlateLocSide,BackPlateLocHeight,BackPlateLocSide,StrikeZoneDecision,StrikeZoneType,StrikeZoneMethod,PitchTrajectory3rdOrderXc0,PitchTrajectory3rdOrderXc1,PitchTrajectory3rdOrderXc2,PitchTrajectory3rdOrderXc3,PitchTrajectory3rdOrderYc0,PitchTrajectory3rdOrderYc1,PitchTrajectory3rdOrderYc2,PitchTrajectory3rdOrderYc3,PitchTrajectory3rdOrderZc0,PitchTrajectory3rdOrderZc1,PitchTrajectory3rdOrderZc2,PitchTrajectory3rdOrderZc3,BatSpeed,VerticalAttackAngle,HorizontalAttackAngle
```

**실제 공개 파일 헤더(167칸, 2025년 독립 리그 V3 경기 파일)** — 확인

```
PitchNo,Date,Time,PAofInning,PitchofPA,Pitcher,PitcherId,PitcherThrows,PitcherTeam,Batter,BatterId,BatterSide,BatterTeam,PitcherSet,Inning,Top/Bottom,Outs,Balls,Strikes,TaggedPitchType,AutoPitchType,PitchCall,KorBB,TaggedHitType,PlayResult,OutsOnPlay,RunsScored,Notes,RelSpeed,VertRelAngle,HorzRelAngle,SpinRate,SpinAxis,Tilt,RelHeight,RelSide,Extension,VertBreak,InducedVertBreak,HorzBreak,PlateLocHeight,PlateLocSide,ZoneSpeed,VertApprAngle,HorzApprAngle,ZoneTime,ExitSpeed,Angle,Direction,HitSpinRate,PositionAt110X,PositionAt110Y,PositionAt110Z,Distance,LastTrackedDistance,Bearing,HangTime,pfxx,pfxz,x0,y0,z0,vx0,vy0,vz0,ax0,ay0,az0,HomeTeam,AwayTeam,Stadium,Level,League,GameID,PitchUID,EffectiveVelo,MaxHeight,MeasuredDuration,SpeedDrop,PitchLastMeasuredX,PitchLastMeasuredY,PitchLastMeasuredZ,ContactPositionX,ContactPositionY,ContactPositionZ,GameUID,UTCDate,UTCTime,LocalDateTime,UTCDateTime,AutoHitType,System,HomeTeamForeignID,AwayTeamForeignID,GameForeignID,Catcher,CatcherId,CatcherThrows,CatcherTeam,PlayID,PitchTrajectoryXc0,PitchTrajectoryXc1,PitchTrajectoryXc2,PitchTrajectoryYc0,PitchTrajectoryYc1,PitchTrajectoryYc2,PitchTrajectoryZc0,PitchTrajectoryZc1,PitchTrajectoryZc2,HitSpinAxis,HitTrajectoryXc0,HitTrajectoryXc1,HitTrajectoryXc2,HitTrajectoryXc3,HitTrajectoryXc4,HitTrajectoryXc5,HitTrajectoryXc6,HitTrajectoryXc7,HitTrajectoryXc8,HitTrajectoryYc0,HitTrajectoryYc1,HitTrajectoryYc2,HitTrajectoryYc3,HitTrajectoryYc4,HitTrajectoryYc5,HitTrajectoryYc6,HitTrajectoryYc7,HitTrajectoryYc8,HitTrajectoryZc0,HitTrajectoryZc1,HitTrajectoryZc2,HitTrajectoryZc3,HitTrajectoryZc4,HitTrajectoryZc5,HitTrajectoryZc6,HitTrajectoryZc7,HitTrajectoryZc8,ThrowSpeed,PopTime,ExchangeTime,TimeToBase,CatchPositionX,CatchPositionY,CatchPositionZ,ThrowPositionX,ThrowPositionY,ThrowPositionZ,BasePositionX,BasePositionY,BasePositionZ,ThrowTrajectoryXc0,ThrowTrajectoryXc1,ThrowTrajectoryXc2,ThrowTrajectoryYc0,ThrowTrajectoryYc1,ThrowTrajectoryYc2,ThrowTrajectoryZc0,ThrowTrajectoryZc1,ThrowTrajectoryZc2,PitchReleaseConfidence,PitchLocationConfidence,PitchMovementConfidence,HitLaunchConfidence,HitLandingConfidence,CatcherThrowCatchConfidence,CatcherThrowReleaseConfidence,CatcherThrowLocationConfidence
```

- 실제 파일에는 용어집 끝쪽 65칸(`SpinAxis3d*`, `*StrikeZone*`, `MiddlePlateLoc*`, `BackPlateLoc*`, `PitchTrajectory3rdOrder*`, `BatSpeed`, `VerticalAttackAngle`, `HorizontalAttackAngle`)이 없음(확인: 2022 · 2025 공개 파일 24개). 새 파일에만 있는 칸으로 보고 "있으면 쓰기"로 처리(추론).
- 2022년 대학 경기 파일도 칸 집합은 같고 순서만 다름(확인).
- B1 연습 세션 CSV가 같은 칸 구성인지는 공개 파일을 못 찾음(미확인). 같은 FTP 경로로 나오므로 같은 용어집을 따른다고 봄(추론). `System` 칸 값은 경기 파일에서 `v3`(확인), B1에서는 미확인.

### 2.3 단위 · 부호 · 좌표

| 칸 | Imperial | Metric | 부호 · 기준 | 수준 |
|---|---|---|---|---|
| `RelSpeed`, `ZoneSpeed`, `ExitSpeed`, `EffectiveVelo` | mph | km/h | — | 확인(용어집 Schema 칸 "Metric: km/hr", 예시 91.717 mph ↔ 147.604 = × 1.609). 단 `RelSpeed` 설명 문장은 "m/s"라고 적혀 있어 문서 안에서 어긋남. 예시 값이 km/h이므로 km/h로 봄(추론) |
| `BatSpeed` | mph | km/h | 맞는 순간 근처 배럴 속도 | 확인(용어집), 실제 파일엔 없음 |
| `SpinRate`, `HitSpinRate` | rpm | rpm | — | 확인 |
| `VertRelAngle`, `HorzRelAngle`, `VertApprAngle`, `HorzApprAngle`, `Angle`, `Direction`, `Bearing`, `SpinAxis` | deg | deg | `HorzRelAngle` + = 우타석 쪽(3루 쪽) | 확인(용어집) |
| `RelHeight`, `RelSide`, `Extension` | ft | m | `RelSide` + = 3루 쪽(투수 오른쪽). 우투수 중앙값 +, 좌투수 − | 단위 확인(용어집), 부호 확인(실제 파일: 우투수는 3루 쪽에서 던짐) |
| `PlateLocHeight` | ft | m | 홈플레이트 **앞면** 통과 높이, 위 + | 확인(용어집) |
| `PlateLocSide` | ft | m | 홈플레이트 **앞면** 통과 좌우. **+ = 3루 쪽 = 포수 왼쪽 = 우타자 쪽** | 단위 확인(용어집). 부호 확인(실제 파일, 아래 검증) |
| `VertBreak`, `InducedVertBreak`, `HorzBreak`, `pfxx`, `pfxz` | in | cm | `HorzBreak` + = 3루 쪽. `pfxx`는 반대(PITCHf/x식, + = 1루 쪽). 두 값 비 중앙값 −1.6~−1.8 | 단위 확인(용어집), 부호 확인(실제 파일) |
| `x0`, `y0`, `z0`, `vx0`…`az0` | ft, ft/s, ft/s² | m, m/s, m/s² | `x0` + = 1루 쪽(포수 오른쪽). 우투수 `x0` 음수 | 확인(용어집 + 실제 파일) |
| `Distance`, `LastTrackedDistance`, `PositionAt110*` | ft | m | — | 확인 |
| `Direction`, `Bearing` | deg | deg | + = 우익수 쪽(1루 쪽). 우타자 인플레이 `Direction` 중앙값 −12.7°, 좌타자 +11.3° | 추론(실제 파일 분포: 당겨친 공 방향) |
| `ZoneTime`, `HangTime` | s | s | — | 확인 |
| `FrontStrikeZoneTop` 등 | in | m | 용어집 표기 그대로("Imperial: Inches, Metric: Meters"), 실제 파일엔 없음 | 확인(용어집) · 실제 값 미확인 |

**`PlateLocSide` 부호 검증(확인, 이번 조사)**
- 방법 1: 공 궤적(`x0, vx0, ax0, y0, vy0, ay0`)으로 홈플레이트 앞면(y = 17/12 ft) 통과 x를 계산하면 `PlateLocSide = −x`. 2025 파일 231구 중 0구, 2022 파일 313구 중 1구만 부호가 같음. 높이는 `PlateLocHeight`와 소수 둘째 자리까지 같음.
- 방법 2: 몸에 맞는 공(`HitByPitch`) 29개. 우타자 18개 중 16개가 `PlateLocSide` +, 좌타자 11개 중 9개가 −. 우타자는 3루 쪽에 서므로(저장소도 같은 전제 `pipeline/statcast/prep.py:64`) + = 3루 쪽.
- 결론: **앱 `plate_x` = −`PlateLocSide`**. Statcast `plate_x`와도 부호가 반대임(추론: Statcast는 포수 시점 오른쪽 +).

### 2.4 날짜 · 시간 · 인코딩

| 칸 | 형식 | 예 | 수준 |
|---|---|---|---|
| `Date` | `YYYY-MM-DD`, 현지 날짜 | `2026-04-12` | 확인(용어집 + 실제 파일) |
| `Time` | `HH:MM:SS.ss`, 24시간, 현지 | `13:00:01.10` | 확인 |
| `UTCDate`, `UTCTime` | 같은 형식, UTC | `2026-04-12`, `18:00:01.10` | 확인 |
| `LocalDateTime` | ISO 8601 + 오프셋, 소수 7자리 | `2026-04-12T13:00:01.1000000-05:00` | 확인(실제 파일). 용어집은 "세션 시작 시각"이라고 적었으나 실제 값은 투구마다 다름(확인: 첫 투구 `Time`과 같은 순간) |
| `UTCDateTime` | ISO 8601 + `Z` | `2026-04-12T18:00:01.1000000Z` | 확인 |
| 인코딩 | UTF-8, BOM 없음, CRLF | — | 확인(공개 파일 24개) |

### 2.5 선수 · 세션 식별

| 칸 | 내용 | 수준 |
|---|---|---|
| `Pitcher`, `Batter`, `Catcher` | `"Last, First"`(따옴표 안 쉼표) | 확인 |
| `PitcherId`, `BatterId`, `CatcherId` | 숫자 ID. MLB > NPB > KBO > TMBB > PBR > AMA > PG > CCBL 순서로 가장 높은 ID 하나를 줌 | 확인(용어집) |
| `PitcherThrows`, `BatterSide`, `CatcherThrows` | `Right`, `Left` | 확인 |
| `GameID` | `YYYYMMDD-Stadium-N` | 확인 |
| `GameUID`, `PitchUID`, `PlayID` | GUID | 확인 |
| `PitchNo` | 경기 안 순번 1..N | 확인 |

### 2.6 값 목록

| 칸 | 용어집 값 | 실제 파일에서 본 값(2022 · 2025 V3 6,893구) | 수준 |
|---|---|---|---|
| `TaggedPitchType` | Fastball, Sinker, Cutter, Curveball, Slider, Changeup, Splitter, Knuckleball, Undefined, Other | `Undefined`, `Fastball`, `FourSeamFastBall`, `Sinker`, `Cutter`, `Slider`, `Sweeper`, `Curveball`, `ChangeUp`, `Splitter`, `Other` | 확인. **철자 주의**: 실제 파일은 `ChangeUp`(U 대문자), `FourSeamFastBall`. 대소문자 무시 비교 필요 |
| `AutoPitchType` | Four-Seam, Sinker, Cutter, Changeup, Splitter, Slider, Curveball, Other | 같음 + 빈 값 | 확인 |
| `PitchCall` | StrikeCalled, StrikeSwinging, BallCalled, BallinDirt, BallIntentional, HitByPitch, FoulBall, InPlay | 위 값 + `FoulBallNotFieldable`, `FoulBallFieldable` | 확인. 용어집에 없는 값이 실제로 나옴 |
| `KorBB` | Strikeout, Walk, Undefined | 같음 | 확인 |
| `TaggedHitType` | Bunt, GroundBall, LineDrive, FlyBall, Popup | 같음 + `Undefined` | 확인 |
| `AutoHitType` | GroundBall, LineDrive, FlyBall, PopUp | `Popup` 철자로 나옴 + 빈 값 | 확인 |
| `PlayResult` | Single, Double, Triple, HomeRun, Error, FieldersChoice, Out, Sacrifice, Undefined | 같음 | 확인 |
| `PitcherSet` | Undefined | `Undefined`만 | 확인 |
| `Tilt` | `H:MM`(15분 단위) | `H:MM` 형식 | 확인 |

### 2.7 설정에 따라 바뀌는 것

- 단위: Team Portal(`myaccount.trackmanbaseball.com`) → Settings → Units에서 Metric/Imperial을 고름. "TrackMan 앱에 쓸 단위"라고 적힘(확인 [단위 변경 글](https://support.trackmanbaseball.com/hc/en-us/articles/36393149559963)). **FTP CSV가 이 설정을 따르는지는 미확인.** 공개 파일 24개는 모두 Imperial(확인: `RelSpeed` 중앙값 84~90).
- 판정 규칙(구현, 14절): 길이는 `PlateLocHeight` · `Extension` · `RelHeight` 중앙값을 ft · m 범위가 안 겹치는 구간에서만 신호로 쓰고, 속도는 `RelSpeed` 중앙값 110 초과만 km/h 신호로 씀. `RelHeight` 단독 규칙(< 2.5면 m)은 언더핸드 · 낮은 사이드암(ft 약 2.2)을 m로 오판해 버림(리뷰 재현). 신호가 엇갈리거나 없으면 추정 표시 + 경고, 화면에서 단위를 직접 고름.
- 태깅: `TaggedPitchType`은 운영자가 손으로 고름. 태깅을 안 하면 `Undefined`(확인). 이때 `AutoPitchType`을 대신 씀(추론).
- B1 앱 Custom Metadata(앱 1.80부터)는 CSV · API에 함께 나간다고 적힘(확인 [Custom Meta Data](https://support.trackmanbaseball.com/hc/en-us/articles/42964984255003)). 칸 이름은 미확인.
- B1 Pitch Intent(노린 위치)는 앱에 기록되지만 CSV 칸 이름은 용어집에 없음(확인: 용어집 232칸에 없음). 앱 `intended_zone`으로 못 옮김(미확인).

### 2.8 앱 칸 대응표

| 앱 칸 | TrackMan 칸 | 변환 | 수준 |
|---|---|---|---|
| `source` | — | `'device'` | 확인(허용 값) |
| `motion_type` | — | 사용자가 "나는 투수"면 `'pitch'`, "나는 타자"면 `'swing'` | 결정 필요 |
| 행 고르기 | `Pitcher`/`PitcherId` 또는 `Batter`/`BatterId` | 사용자가 고른 선수 행만 가져옴 | 추론 |
| `handedness` | `PitcherThrows`(투수) / `BatterSide`(타자) | `Right` → `R`, `Left` → `L`. 스위치히터는 투구마다 `BatterSide`가 바뀜. Yakkertech 공개 파일은 `Switch` 값도 씀 → 투수 손 반대 타석(우투 상대 좌타, 좌투 상대 우타) + 경고, 투수 손도 없으면 `zone` null + 경고. 파일에 손이 없으면 화면에서 고른 손 | `Right`·`Left` 확인, `Switch` 확인(Yakkertech 2023 파일 16행), 반대 타석 규칙은 추론 |
| `label` | `Pitcher` 또는 `Batter` | 넣지 않음(null). 파일 속 실명은 화면에서 "나"를 고르는 데만 씀(`label`은 클라우드로 감, R-02) | 구현 결정 |
| `recorded_on` | `Date` | 그대로(현지 날짜) | 확인 |
| `capture_id` | `GameID` 또는 파일 1개 | 파일 1개마다 uuid 1개 | 추론 |
| `rep_index` | `Date` + `Time`, 없으면 `PitchNo` | 모든 행에 시각이 있으면 시각 순, 아니면 `PitchNo` 순으로 정렬 후 0부터 | 추론 |
| `pitch_speed_kmh` | `RelSpeed` | Imperial: × 1.609344 / Metric: 그대로 | 확인 |
| `exit_velo_kmh` | `ExitSpeed` | 같은 변환. 파울에도 값이 있음(확인: `FoulBallNotFieldable` 행) | 확인 |
| `bat_speed_kmh` | `BatSpeed`(새 파일만) | 같은 변환 | 확인(용어집) · 실제 값 미확인 |
| `launch_angle_deg` | `Angle` | 그대로 | 확인 |
| `plate_x` | `PlateLocSide` | Imperial: **−값 × 0.3048** / Metric: **−값** | 확인 |
| `plate_z` | `PlateLocHeight` | Imperial: × 0.3048 / Metric: 그대로. "홈플레이트 기준 높이" = 지면 기준으로 봄 | 단위 확인, 지면 기준은 추론 |
| `zone` | `plate_x`, `plate_z`, `BatterSide` | 1.2절 식. `sz_top/sz_bot` 기본값 필요 | 추론 |
| `pitch_type` | `TaggedPitchType`(없거나 `Undefined`면 `AutoPitchType`) | Fastball · FourSeamFastBall · Four-Seam · Sinker · Cutter → `fastball` / Slider · Sweeper · Curveball → `breaking` / ChangeUp · Changeup · Splitter → `offspeed` / Knuckleball · Other · Undefined · 빈 값 → `unknown` | 값 확인. 커터를 직구로 묶는 규칙은 저장소 `pipeline/statcast/prep.py:23-25`와 같게 함 |
| `swing_result` | `PitchCall` | StrikeSwinging → `whiff` / FoulBall · FoulBallNotFieldable · FoulBallFieldable → `foul` / InPlay → `in_play` / BallCalled · StrikeCalled · BallinDirt · BallIntentional → `take` / HitByPitch → null | 값 확인. HitByPitch를 null로 두는 것은 결정 필요 |
| `contact_quality` | `ExitSpeed` | 기준 없음 → null | 결정 필요(앱에 기준 없음, `lib/session.ts`는 손 입력만) |
| `setting` | `Inning`, `GameID` | 저장 전 화면에서 경기 · 연습을 고름. 기본값: `Inning` 값이 있거나 `GameID`가 날짜-구장-번호면 경기(`'game'`), 아니면 연습(null). 추정 근거 한 줄을 함께 보임 | 추론(기본값) · 구현 결정(사용자 선택) |
| `outcome_source` | — | `'radar'` | 확인(B1 · V3 = 레이더 + 광학 [B1 소개](https://support.trackmanbaseball.com/hc/en-us/articles/47369387689115)) |
| `intended_zone` | — | null(Pitch Intent 칸 미확인) | 미확인 |
| `note` | — | 구현은 쓰지 않음. 중복 방지는 기록 id = 설치 고유값 + `PitchUID`의 결정적 UUID(v5), 장비 이름 · 원문 키는 기기 전용 `device` · `externalId` 칸(14절) | 구현 결정 |

**예시(가짜 값)**: 우타자, `PlateLocSide +1.0`(ft, 3루 쪽) → `plate_x = −0.305 m`(포수 왼쪽 = 우타자 몸쪽), `PlateLocHeight 3.2` → `plate_z = 0.975 m` → `zone = in-1`(높은 몸쪽). `RelSpeed 90` mph → 144.84 km/h. 시험 `scripts/devices.test.ts`가 같은 값을 확인함.

---

## 3. Yakkertech

### 3.1 내보내기 경로

- 공식 내보내기 문서를 못 찾음(미확인). BaseballCloud가 2021년에 인수했고, Frontier League와 데이터 수집 · 배포 독점 계약을 맺음(확인 [Ottawa Titans 기사](https://www.ottawatitans.com/2022/frontier-league-partners-with-baseballcloud-and-yakkertech-to-provide-player-analytics), 검색 요약 [Baseball America](https://baseballamerica.com/?p=45601)). 개인이 받는 경로는 팀 · 리그 계약에 묶임(추론).
- Frontier League는 2025년 공개 파일이 TrackMan(`System = v3`, `League = FRONT`)이므로 리그 장비가 바뀐 것으로 보임(추론: 2023년 같은 리그 파일은 Yakkertech).

### 3.2 형식 · 헤더 원문

TrackMan 칸 이름을 그대로 쓰고 뒤에 `yt_` 칸을 붙인 CSV. 1행 = 투구 1개(확인).

2023년 독립 리그 경기 파일(124칸). 확인

```
PitchNo,Date,Time,PAofInning,PitchofPA,Pitcher,PitcherId,PitcherThrows,PitcherTeam,Batter,BatterId,BatterSide,BatterTeam,PitcherSet,Inning,Top/Bottom,Outs,Balls,Strikes,TaggedPitchType,AutoPitchType,PitchCall,KorBB,HitType,PlayResult,OutsOnPlay,RunsScored,Notes,RelSpeed,VertRelAngle,HorzRelAngle,SpinRate,SpinAxis,Tilt,RelHeight,RelSide,Extension,VertBreak,InducedVertBreak,HorzBreak,PlateLocHeight,PlateLocSide,ZoneSpeed,VertApprAngle,HorzApprAngle,ZoneTime,ExitSpeed,Angle,Direction,HitSpinRate,PositionAt110X,PositionAt110Y,PositionAt110Z,Distance,LastTrackedDistance,Bearing,HangTime,pfxx,pfxz,x0,y0,z0,vx0,vy0,vz0,ax0,ay0,az0,HomeTeam,AwayTeam,Stadium,Level,League,GameID,PitchUUID,yt_RelSpeed,yt_RelHeight,yt_RelSide,yt_VertRelAngle,yt_HorzRelAngle,yt_ZoneSpeed,yt_PlateLocHeight,yt_PlateLocSide,yt_VertApprAngle,yt_HorzApprAngle,yt_ZoneTime,yt_HorzBreak,yt_InducedVertBreak,yt_OutOfPlane,yt_FSRI,yt_EffectiveSpin,yt_GyroSpin,yt_Efficiency,yt_SpinComponentX,yt_SpinComponentY,yt_SpinComponentZ,yt_HitVelocityX,yt_HitVelocityY,yt_HitVelocityZ,yt_HitLocationX,yt_HitLocationY,yt_HitLocationZ,yt_GroundLocationX,yt_GroundLocationY,yt_HitBreakX,yt_HitBreakY,yt_HitBreakT,yt_HitSpinComponentX,yt_HitSpinComponentY,yt_HitSpinComponentZ,yt_SessionName,Note,yt_PitchSpinConfidence,yt_PitchReleaseConfidence,yt_HitSpinConfidence,yt_EffectiveBattingSpeed,yt_ReleaseAccuracy,yt_ZoneAccuracy,yt_SeamLat,yt_SeamLong,yt_ReleaseDistance,Catcher,CatcherId,CatcherTeam
```

TrackMan과 다른 점(확인, 공개 파일 4개 비교):
- `PitchUUID`(TrackMan은 `PitchUID`). `HitType` 또는 `TaggedHitType`(파일마다 다름). 2025 파일에는 `yt_AeroModel`, `TaggedPitchType2` 등이 더 붙음. `System`, `UTC*`, `GameUID` 칸 없음.
- `GameID`가 GUID(TrackMan은 `YYYYMMDD-Stadium-N`). `Stadium`은 짧은 구장 코드.
- `PitcherId`, `BatterId`가 이름과 팀 코드에서 만든 문자열.
- `yt_*` 값은 같은 이름의 TrackMan 칸과 거의 같음(차이 0.3% 안팎).

### 3.3 단위 · 부호 · 날짜 · 값 목록

| 항목 | 내용 | 수준 |
|---|---|---|
| 단위 | mph, ft, in(TrackMan Imperial과 같은 범위: `RelSpeed` 85~93, `RelHeight` 5.4~6.2) | 추론(값 범위) |
| `PlateLocSide` 부호 | TrackMan과 같음(+ = 3루 쪽). 2023 파일 몸에 맞는 공 8개: 좌타자 7개 모두 −, 우타자 1개 + | 확인(2023 파일) |
| 최신판 부호 | 2025년 다른 리그 파일은 반대 부호였으나 그 파일은 사용자가 칸을 덧붙여 가공했고 좌투수 `RelSide`가 +인 등 앞뒤가 안 맞음 | 미확인(신뢰 못 함) |
| `Date` | `M/D/YYYY` 또는 `M/D/YY`(엑셀 재저장 추정), 다른 리그 `MM/DD/YYYY` | 확인(형식이 여러 개) |
| `Time` | `h:mm:ss AM/PM` | 확인 |
| `PitchCall` | `BallCalled`, `StrikeCalled`, `StrikeSwinging`, `Foul`, `FoulTip`, `InPlay`, `HitByPitch`, 빈 값 | 확인 |
| `PlayResult` | TrackMan 값 + `StrikeoutLooking`, `StrikeoutSwinging`, `Walk`, 빈 값 | 확인 |
| `TaggedPitchType` | `Fastball`, `Sinker`, `Cutter`, `Slider`, `Curveball`, `Changeup` | 확인 |
| `AutoPitchType` | 비어 있음 | 확인 |
| `PitcherSet` | `Windup`, `Stretch`, 빈 값 | 확인 |

### 3.4 앱 칸 대응표

TrackMan 표(2.8절)와 같음. 다른 것만 적음.

| 앱 칸 | Yakkertech 칸 | 변환 | 수준 |
|---|---|---|---|
| `recorded_on` | `Date` | `M/D/YYYY`, `M/D/YY`, `MM/DD/YYYY`를 모두 받음. 미국식 월/일 순서로 읽음 | 확인(형식), 월/일 순서는 추론(13 이상 일자가 둘째 자리에 나옴) |
| `swing_result` | `PitchCall` | `Foul`, `FoulTip` → `foul`(저장소도 foul_tip을 접촉으로 봄 `pipeline/statcast/prep.py:22`) | 확인(값) |
| `plate_x` | `PlateLocSide` | −값 × 0.3048(2023판 기준) | 확인(2023) |
| `externalId`(기기 전용) | `PitchUUID` | 중복 방지 키 원문. 0004 적용 뒤 `external_id` | 추론 |
| `outcome_source` | — | `'other'`(광학 카메라 장비) | 추론 |

---

## 4. Rapsodo

### 4.1 내보내기 경로 · 구독

| 항목 | 내용 | 수준 |
|---|---|---|
| 기본 | "내보내기는 PDF Pitching · Hitting Report뿐. CSV는 상위 클라우드 구독에서만" | 확인 [Rapsodo FAQ](https://www.rapsodo.com/pages/faq-baseball) |
| 기기 사용 | PRO 2.0 · Pitching 2.0 · Hitting 2.0 앱은 Team Membership이 있어야 씀 | 확인(같은 FAQ) |
| 데이터 위치 | iPad에 저장되었다가 클라우드로 동기화 | 확인(같은 FAQ) |
| 묶음 파일 | 팀 단위로 `pitchinggroup`, `hittinggroup` 파일을 받는 흐름이 있음 | 추론(제3자 코드 [devon_prep_baseball data-input.py](https://github.com/dbannon9/devon_prep_baseball/blob/HEAD/app/pages/data-input.py) 업로드 안내 문구) |
| Driveline 연동 | Team Membership 부가 상품으로 TRAQ 접근 제공(2021) | 확인(같은 FAQ) |
| PRO 3.0 | 투구 · 타격 한 기기. 내보내기 형식이 2.0과 같은지 미확인 | 미확인 |

### 4.2 Pitching 헤더 원문 · 형식

공개 샘플(값은 비어 있는 템플릿, [BSBL-Scout sample-pitch-data.csv](https://github.com/yandersonpark1/BSBL-Scout/blob/HEAD/frontend/public/sample-pitch-data.csv)). 같은 45칸을 다른 제3자 가져오기 코드 2곳도 그대로 씀([rbi-internship main.py](https://github.com/katherine-hong/rbi-internship/blob/HEAD/rapsodo-pipeline/main.py), [gbo models.py](https://github.com/ryker-curry/gbo/blob/HEAD/models.py)). 수준: 추론(제3자 3곳 일치, 실제 값이 든 원본은 못 봄)

```
"Player ID:",
"Player Name:",

"No","Date","Pitch ID","Pitch Type","Is Strike","Strike Zone Side","Strike Zone Height","Velocity","Total Spin","True Spin (release)","Spin Efficiency (release)","Spin Direction","Spin Confidence","VB (trajectory)","HB (trajectory)","SSW VB","SSW HB","VB (spin)","HB (spin)","Horizontal Angle","Release Angle","Release Height","Release Side","Gyro Degree (deg)","Unique ID","Device Serial Number","SO - latLongConfidence","SO - latitude","SO - longitude","SO - rotMatConfidence","SO - timestamp","SO - Xx","SO - Xy","SO - Xz","SO - Yx","SO - Yy","SO - Yz","SO - Zx","SO - Zy","SO - Zz","Horizontal Approach Angle","Vertical Approach Angle","Session Name","Intent Type","Release Extension (ft)"
```

- 머리말 2줄(`"Player ID:",<값>` / `"Player Name:",<값>`) + 빈 줄 + 헤더(추론: 위 샘플과 [BSBL-Scout csv_schema.py](https://github.com/yandersonpark1/BSBL-Scout/blob/HEAD/backend/app/core/csv_schema.py) 설명이 같음).
- 1행 = 투구 1개. 파일 1개 = 선수 1명 · 세션 1개(추론: gbo 코드 "per-pitcher, per-outing device export").
- **`No`는 최신 투구가 1번**(역순). 실제 순서는 `Date`로 정렬해야 함(추론: gbo 코드가 실제 파일을 보고 남긴 기록).
- 빈 값은 `-`(추론: 제3자 코드 2곳이 `-`를 null로 바꿈).
- 구형(2021년 무렵) 엑셀 보고서는 칸이 전혀 다름: `no,time,pitch_type,velocity,spin_rate,true_spin,spin_eff,spin_direction,horz_break,vert_break,strike,rel_ht,rel_side,r_angle,h_angle,gyro`. 구종은 약어 + 줄바꿈 없는 공백(`FB\xa0`, `2FB\xa0`, `CV\xa0`, `SL\xa0`, `KN\xa0`), 회전 방향 `01h:26m`, 시간은 엑셀 하루 비율(`0.7695…`), 날짜 칸 없음(시트 이름 `Rapsodo 2-4-21-`에만 있음). 확인(공개 테스트 파일 [rapsodo_pitching_report_48.xlsx](https://github.com/TDimi21/Fungometrics-Website/blob/HEAD/tests/Fixtures/DataHub/platforms/rapsodo/rapsodo_pitching_report_48.xlsx) 직접 읽음). 사용자가 가공했을 가능성 있음(추론: 시트 2개, ActiveX 포함).

### 4.3 Pitching 단위 · 부호 · 날짜 · 값

| 칸 | 단위 · 형식 | 부호 · 기준 | 수준 |
|---|---|---|---|
| `Velocity` | mph | — | 추론(gbo 주석 "mph") |
| `Total Spin`, `True Spin (release)` | rpm | — | 추론 |
| `Spin Efficiency (release)` | % | — | 추론 |
| `Spin Direction` | 시계 문자열 `12:18` | — | 추론 |
| `VB (trajectory)`, `HB (trajectory)`, `VB (spin)`, `HB (spin)` | in | `HB` + = 투수 오른쪽 | 추론 |
| `Strike Zone Side` | in, 홈플레이트 가운데 0 | + = 투수 오른쪽 = 3루 쪽 = 포수 왼쪽 | 추론(gbo가 실제 296구로 `Release Side` 부호를 확인하고 같은 틀로 봄. `Strike Zone Side` 자체 부호는 직접 검증 안 됨) |
| `Strike Zone Height` | in, 지면 기준 | 위 + | 추론(gbo: 값이 실제 높이 범위와 맞음) |
| `Release Height`, `Release Side` | ft | `Release Side` 우투수 +, 좌투수 − | 추론(gbo 296구 검증 기록) |
| `Release Extension (ft)` | ft(헤더에 단위). 미터 설정 파일은 m였다는 기록 있음 | — | 추론(gbo: "the Drive export was in meters") |
| `Is Strike` | `Y` / `N` | — | 추론 |
| `Pitch Type` | 본 값: `Fastball`, `-`(분류 못 함). 전체 목록 미확인 | — | 미확인 |
| `Date` | `Wed Sep 30 2026 4:04:04 PM`(`%a %b %d %Y %I:%M:%S %p`). **기기 언어를 따름**: 한국어 `수 9월 30 2026 4:04:04 오후`, 일본어 `水 9月 30 2026 4:04:04 午後`, 중국어 `周三 9月 30 2026 4:04:04 下午` | 기기 현지 시각(추론) | 추론(gbo 테스트 [test_rapsodo_locale_dates.py](https://github.com/ryker-curry/gbo/blob/HEAD/tests/test_rapsodo_locale_dates.py)가 실제 파일에서 나온 값이라고 적음) |
| `Unique ID` | `<선수번호>@<유닉스초>` | — | 추론(gbo 주석) |
| 인코딩 | UTF-8(BOM 가능) | — | 추론(제3자 코드가 `utf-8-sig`로 읽음) |

### 4.4 Pitching 앱 칸 대응표

| 앱 칸 | Rapsodo 칸 | 변환 | 수준 |
|---|---|---|---|
| `motion_type` | — | `'pitch'` | 확인(투구 파일) |
| `handedness` | 없음 | 화면에서 고른 손(기본값 = `Release Side` 중앙값 부호, + = R, − = L). 고른 손이 추정과 다르면 경고, 미리보기에 손 열 | 추론(부호) · 구현 결정(사용자 선택이 이김) |
| `label` | 머리말 `Player Name:` | 넣지 않음(null, R-02). 화면 표시에만 씀 | 구현 결정 |
| `recorded_on` | `Date` | 영어 · 한국어 · 일본어 · 중국어 형식 모두 받기 | 추론 |
| `capture_id` | `Session Name` 또는 파일 1개 | 파일 1개마다 uuid 1개 | 추론 |
| `rep_index` | `Date` | 오름차순 정렬 후 0부터(`No` 쓰지 않음) | 추론 |
| `pitch_speed_kmh` | `Velocity` | × 1.609344(mph일 때) | 추론 |
| `plate_x` | `Strike Zone Side` | **−값 × 0.0254** | 추론 |
| `plate_z` | `Strike Zone Height` | 값 × 0.0254 | 추론 |
| `zone` | `plate_x`, `plate_z` | 1.2절 식. 상대 타자 정보가 없어서 타자 손을 정할 수 없음 → 투수 기록에서는 null 권장 | 추론 · 결정 필요 |
| `pitch_type` | `Pitch Type` | 이름에 fastball · sinker · cutter · 2-seam/4-seam → `fastball`, slider · sweeper · curve → `breaking`, change · split → `offspeed`, `-` → `unknown` | 미확인(값 목록) |
| `outcome_source` | — | 측정 방식 미확인. 임시 `'radar'` | 미확인 |
| `externalId`(기기 전용) | `Unique ID` | 중복 방지 키 원문 | 추론 |

### 4.5 Hitting

| 항목 | 내용 | 수준 |
|---|---|---|
| 확인된 칸 | `HitID`, `ExitVelocity`, `Player ID`, `Date`. 빈 값 `-` | 추론(제3자 코드 [devon_prep player-page.py](https://github.com/dbannon9/devon_prep_baseball/blob/HEAD/app/pages/player-page.py), `data-input.py`가 이 이름으로 실제 파일을 읽음) |
| 나머지 칸 이름 | `ExitVelocity PitchBallVelocity LaunchAngle ExitDirection Spin Distance SpinDirection SpinConfidence StrikeZoneX StrikeZoneY` | 미확인(검색 엔진 요약만 봄. 원본 Google 시트 2개는 410 Gone) |
| `Exit Direction` 부호 | 0 = 가운데, 왼쪽(타자 시점) −, 오른쪽 + | 확인 [Rapsodo 블로그](https://rapsodo.com/blogs/baseball/understanding-rapsodo-hitting-data-exit-direction) |
| 기록 하한 | 투구 속도 · 타구 속도 약 40 mph 미만은 안 잡힘(PRO 2.0) | 확인(FAQ) |

앱 칸 대응(헤더를 실제 파일로 확인하기 전까지 잠정): `exit_velo_kmh ← ExitVelocity × 1.609344`, `launch_angle_deg ← LaunchAngle`, `motion_type = 'swing'`, `swing_result = 'in_play'`(타구만 기록된다고 봄, 추론), `StrikeZoneX/Y`는 단위 · 부호를 몰라 비움.

---

## 5. Blast Motion (Baseball)

### 5.1 내보내기 경로

| 경로 | 단계 | 수준 |
|---|---|---|
| 앱 | Dashboard(또는 Analysis) → Metrics & Reports → 점 3개 → Save as Excel / Save as CSV / Save Full Team Report – Excel / – CSV | 확인 [Blast 도움말](https://blastmotion.com/?p=1079)(종목 구분 없는 글) |
| 웹(Blast Connect, WIN Teams) | Analyze → Blast Metrics → 필터 막대 오른쪽 점 3개 → Save as CSV / Save as Excel | 확인(같은 글), 야구 선수용 같은 단계 [slimfaq 야구 선수](https://www.slimfaq.com/blast-motion/2739-blast-connect-baseball-player/15870-how-do-i-export-my-metrics-data-to-an-csv-or-excel-file)(약 8년 전 글) |
| 구독 | 앱 안 구독만으로는 Blast Connect 웹(CSV 내보내기)을 못 쓴다는 사용자 리뷰가 있음 | 미확인(App Store 리뷰 검색 요약만 봄) |

### 5.2 헤더 · 형식

**개인 스윙 내보내기(1행 = 스윙 1번)** — 아래 20칸 이름을 제3자 코드 3곳이 같게 씀([Fungometrics BlastMotionFieldMap](https://github.com/TDimi21/Fungometrics-Website/blob/HEAD/app/Services/DataHub/Platforms/BlastMotion/BlastMotionFieldMap.php), [helmv3 swing-adapters.ts](https://github.com/njrini99-code/helmv3/blob/HEAD/src/lib/baseball/adapters/swing-adapters.ts) 주석, [davidson-baseball hitting.py](https://github.com/ahjain-cmd/davidson-baseball/blob/HEAD/_pages/hitting.py)). 수준: 추론

```
Date,Equipment,Handedness,Swing Details,Plane Score,Connection Score,Rotation Score,Bat Speed (mph),Rotational Acceleration (g),On Plane Efficiency (%),Attack Angle (deg),Early Connection (deg),Connection at Impact (deg),Vertical Bat Angle (deg),Power (kW),Time to Contact (sec),Peak Hand Speed (mph),Exit Velocity (mph),Launch Angle (deg),Estimated Distance (feet)
```

- 헤더 위 머리말(`© Blast Motion. All rights reserved.`, `Academy:`, `Report Date:`, `Date Range:`, `Session:`, 빈 줄)은 Fungometrics 합성 테스트 파일에만 있음. "운영 코드가 쓰는 헤더 · 모양과 같게 만들었다"고 적힘. 실제 파일과 같은지 미확인.
- `Date` 형식 `July 1, 2026 / 10:00:00 AM`도 같은 합성 파일에서만 봄(미확인).
- 머리말에 선수 이름이 없음 → 가져올 때 선수를 골라야 함(추론: Fungometrics 코드 "No player name was found in this report").

**팀 보고서(Full Team Report, 1행 = 선수 1명 요약)** — `First Name`, `Last Name`, `Total Swings` + 지표 평균. 헤더 앞 머리말 1~14줄. 추론([davidson stats.py load_blast_data](https://github.com/ahjain-cmd/davidson-baseball/blob/HEAD/data/stats.py)). 스윙 단위 기록이 아니므로 가져오기 대상에서 뺌(추론).

### 5.3 단위 · 부호

- 단위가 헤더 괄호 안에 있음(mph, g, %, deg, kW, sec, feet). 미터 설정 시 헤더가 `(km/h)` 등으로 바뀌는지 미확인. **괄호 안 단위를 읽어 변환**하면 두 경우 모두 처리됨(추론).
- `Attack Angle (deg)` 양수 = 올려 치는 스윙(추론: davidson 코드가 14° 초과를 "Uppercut"으로 분류). `Vertical Bat Angle (deg)` 음수 = 배럴이 손보다 낮음(추론: 합성 예시 −9).
- `Exit Velocity (mph)`, `Launch Angle (deg)`, `Estimated Distance (feet)`는 공 추적 장비와 연동했을 때만 값이 있음(추론: 합성 예시에서 비어 있음).
- 지표 이름 목록: Bat Speed, Attack Angle, Vertical Bat Angle, Time to Contact, Peak Hand Speed, Power, On-Plane Efficiency, Rotational Acceleration, Early Connection, Connection at Impact(확인 [Metric Definitions](https://blastmotion.com/support/baseball/metric-definitions-3/), 기존 문서 3.5절).

### 5.4 앱 칸 대응표

| 앱 칸 | Blast 칸 | 변환 | 수준 |
|---|---|---|---|
| `motion_type` | — | `'swing'` | 확인 |
| `handedness` | `Handedness` | `Right` → `R`, `Left` → `L` | 추론 |
| `recorded_on` | `Date` | 날짜 부분만 | 미확인(형식) |
| `bat_speed_kmh` | `Bat Speed (mph)` | × 1.609344 | 추론 |
| `exit_velo_kmh` | `Exit Velocity (mph)` | × 1.609344, 빈 값이면 null | 추론 |
| `launch_angle_deg` | `Launch Angle (deg)` | 그대로 | 추론 |
| `swing_kind` | `Swing Details` | 값 목록 미확인 → null | 미확인 |
| `zone`, `pitch_type`, `swing_result` | 없음 | null | 확인(칸 없음) |
| `outcome_source` | — | `'sensor'` | 확인(허용 값) |
| 중복 방지 키 | 없음 | `Date` + 스윙 값 지문(`Bat Speed` · `Attack Angle` · `Plane Score` · `Rotational Acceleration` · `Time to Contact`). 파일 안 줄 번호는 쓰지 않음(새 스윙이 앞에 붙은 파일도 같은 키). 같은 시각 · 같은 값 스윙 두 개는 한 건으로 합쳐짐 | 구현 결정 |
| 그 밖의 지표 | Attack Angle 등 | 앱에 칸 없음 → `note` 또는 칸 추가 | 결정 필요 |

---

## 6. HitTrax

### 6.1 내보내기 경로

- HitTrax 공식 내보내기 문서를 못 찾음(미확인). OpenBiomechanics README는 "HitTrax 원자료를 내보내 본 사람이면 칸 대부분을 알아볼 것"이라고만 적음(확인 [OBP 타격 README](https://github.com/drivelineresearch/openbiomechanics/blob/main/baseball_hitting/README.md)).

### 6.2 헤더 · 형식

제3자 가져오기 코드의 칸 이름 목록(34칸, [Fungometrics HitTraxFieldMap](https://github.com/TDimi21/Fungometrics-Website/blob/HEAD/app/Services/DataHub/Platforms/HitTrax/HitTraxFieldMap.php)). OBP 가공본 칸(`pitch, strike_zone, la, dist, res, bearing, vertical_distance, horizontal_distance, poi_x, poi_y, poi_z, pitch_angle`)과 이름이 대응됨. 수준: 추론

```
#,AB,Date,Time Stamp,Pitch,Strike Zone,P. Type,Velo,LA,Dist,Res,Type,Horiz. Angle,Pts,Hand Speed,BV,Trigger to Impact,AA,Impact Momentum,Strike Zone Bottom,Strike Zone Top,Strike Zone Width,Vertical Distance,Horizontal Distance,POI X,POI Y,POI Z,Bat Material,User,Pitch Angle,Batting,Level,Opposing Player,Tag
```

- 이 목록은 칸 순서를 보장하지 않음(제3자 코드의 대응표 순서).
- `Hand Speed`, `BV`, `Trigger to Impact`, `AA`, `Impact Momentum`은 Diamond Kinetics 지표 이름과 같음 → 배트 센서 연동 칸으로 보임(추론).

### 6.3 단위 · 부호 · 값

| 칸 | 단위 | 부호 · 기준 | 수준 |
|---|---|---|---|
| `Pitch` | mph(머신 투구 속도) | — | 확인(OBP README) |
| `Velo` | mph | — | 추론 |
| `LA` | deg | — | 확인(OBP) |
| `Dist` | ft(비거리) | — | 확인(OBP) |
| `Horiz. Angle` | deg | 0 = 투수 쪽 정면, + = 좌타자 당겨치는 쪽(우익), − = 우타자 당겨치는 쪽(좌익) | 확인(OBP `bearing` 설명), 칸 이름 대응은 추론 |
| `Vertical Distance` | in, 존 가운데 기준 | + = 존 가운데보다 높음 | 확인(OBP) |
| `Horizontal Distance` | in, 존 가운데 기준 | **+ = 우타자 몸쪽 = 3루 쪽 = 포수 왼쪽** | 확인(OBP) |
| `POI X` · `POI Y` · `POI Z` | in(추론: 값 범위) | X: 홈플레이트 뒤 꼭짓점 0, + = 좌타자 몸쪽 / Y: 지면 0, 위 + / Z: + = 투수 쪽 | 확인(OBP), 단위는 추론 |
| `Strike Zone` | 1~13 | 1~9는 **투수 시점** 3×3(1 = 위 왼쪽, 9 = 아래 오른쪽), 10~13은 네 모서리 밖 | 확인(OBP 그림 `imgs/hittrax_zones.png`) |
| `Res` | 기록지 표기 | 안타 종류-수비 위치, 수비 번호 이음, 뜬공 표기(앞 공백 포함) | 확인(OBP 가공본 값) |
| `Type` | 타구 종류 | 예: `Line Drive`, `Fly Ball` | 미확인(합성 파일 값) |
| `Date`, `Time Stamp` | — | 형식 미확인 | 미확인 |

### 6.4 앱 칸 대응표

| 앱 칸 | HitTrax 칸 | 변환 | 수준 |
|---|---|---|---|
| `motion_type` | — | `'swing'` | 확인 |
| `handedness` | `Batting` | 값 목록 미확인 | 미확인 |
| `exit_velo_kmh` | `Velo` | × 1.609344 | 추론 |
| `launch_angle_deg` | `LA` | 그대로 | 확인(OBP 단위) |
| `bat_speed_kmh` | `BV` | × 1.609344(센서 연동 때만) | 추론 |
| `plate_x` | `Horizontal Distance` | **−값 × 0.0254** | 확인(OBP 부호) |
| `plate_z` | `Vertical Distance` + 존 가운데 높이 | `((Strike Zone Bottom + Strike Zone Top)/2 + Vertical Distance) × 0.0254` | 추론(`Strike Zone Bottom/Top`이 지면 기준 in인지 미확인) |
| `zone` | `Strike Zone` | 1~9: 투수 시점 왼쪽 = 1루 쪽. **우타자**는 1루 쪽이 바깥이라 열을 뒤집음(1↔3, 4↔6, 7↔9): HitTrax 1 → `in-3`, 3 → `in-1`, 5 → `in-5`. **좌타자**는 그대로(1 → `in-1`). 10~13 → `out` | 추론(OBP 그림 + 타석 위치) |
| `swing_result` | — | 타구만 기록된다고 보고 `'in_play'`(`Velo` > 0일 때) | 추론 |
| `pitch_speed_kmh` | `Pitch` | 투수 기록이 아니므로 넣지 않음(타자가 상대한 공 속도) | 결정 필요 |
| `outcome_source` | — | `'other'`(카메라 기반) | 추론 |
| `setting` | — | `'machine'`(머신 타격이 대부분) | 결정 필요 |

---

## 7. Pocket Radar

| 항목 | 내용 | 수준 |
|---|---|---|
| 내보내기 가능 기기 | Pocket Radar Sports 앱은 **Smart Coach Radar**하고만 블루투스로 연결. 다른 모델(Ball Coach 포함)은 앱과 안 됨 | 확인 [Sports 앱 페이지](https://www.pocketradar.com/pages/pocket-radar-sports-app) "does not work with any other Pocket Radar models" |
| 형식 | 속도 기록을 CSV(excel)로 내보냄 | 확인 [구형 앱 지원](https://www.pocketradar.com/pages/app-support-legacy) |
| 칸 | 세션 제목 · 메모 포함(2022), 속도 타임스탬프에 초 포함(2022). 열 이름 자체는 미확인 | 확인 [릴리스 노트](https://www.pocketradar.com/pages/release-notes) 2.0.23 · 칸 이름 미확인 |
| 형식 변경 이력 | 2.3.3(2025-05-04) "CSV 열 제목 오류 · 행 수 불일치 수정", 2.3.1 "`.csv` 확장자 누락 수정" | 확인(릴리스 노트). 2025년 5월 전후 파일은 헤더가 다를 수 있음(추론) |
| 단위 | 앱 설정 MPH(기본) / KPH. Smart Coach 측정 범위 25~130 mph(40~209 km/h) | 확인(구형 앱 지원). CSV가 설정 단위를 따르는지 미확인 |
| 1행 단위 | 측정 1회(추론) | 추론 |
| 앱 칸 | 사용자가 "구속" 또는 "타구 속도"를 고름 → `pitch_speed_kmh` 또는 `exit_velo_kmh`. `outcome_source = 'radar'` | 추론 |
| Ball Coach | 앱 내보내기 없음 → 화면 숫자를 손으로 입력 | 추론 |

---

## 8. Diamond Kinetics (SwingTracker)

| 항목 | 내용 | 수준 |
|---|---|---|
| 앱 상태 | SwingTracker 앱은 2023년 4월 앱스토어에서 내려감(받아 둔 기기에서만 동작). 새 Diamond Kinetics 앱으로 대체 | 확인 [SwingTracker (Legacy)](https://help.diamondkinetics.com/hc/en-us/articles/38383623104919) |
| 기록 보기 | 새 앱에서는 기록을 못 봄. 웹 앱 `app.diamondkinetics.com`에서 봄 | 확인 [Viewing History](https://help.diamondkinetics.com/hc/en-us/articles/22375294406167) |
| 시간대 | "웹 앱이 앱과 다른 시간대를 써서 스윙 날짜 · 시각이 조금 어긋날 수 있음" | 확인(같은 글) |
| 내보내기 | 웹 앱에서 내보내기 가능하다는 회원 안내 문구 | 미확인(검색 요약만 봄. 페이지를 직접 읽었을 때는 그 문구가 없었음) |
| 헤더 | 점으로 이은 이름(`user.battingOrientation`, `swing.sensorDateTime`). 제3자 코드는 앞 3행과 앞 15칸을 버리고 22칸에 이름을 다시 붙임 | 추론([devon_prep data-input.py](https://github.com/dbannon9/devon_prep_baseball/blob/HEAD/app/pages/data-input.py)) |
| 지표 | Max Barrel Speed, Max Hand Speed, Max Acceleration, Impact Momentum, Attack Angle, Vertical Bat Angle, Trigger to Impact, Hand Cast, Distance in Zone, Speed Efficiency, Swing Power, Exit Velocity, Potential Distance | 추론(제3자 코드 2곳의 칸 이름) |
| 앱 칸 | `bat_speed_kmh ← Max Barrel Speed × 1.609344`(mph 추정), `motion_type = 'swing'`, `outcome_source = 'sensor'` | 추론 · 단위 미확인 |

---

## 9. Driveline TRAQ, Hawk-Eye

| 장비 | 사용자 내보내기 | 수준 |
|---|---|---|
| Driveline TRAQ | 공개 문서 · 공개 파일을 못 찾음. Rapsodo Team Membership 부가 상품으로 TRAQ 접근을 줌(2021) → Rapsodo 기록이 TRAQ로 들어가는 흐름은 있음 | 미확인(내보내기), 확인(Rapsodo 연동 FAQ) |
| Hawk-Eye | 구장 설치 장비. 선수 개인 내보내기 경로 없음 | 추론. MLB 경기는 Baseball Savant CSV로 공개됨(확인, 기존 `docs/DATA_SOURCES.md` 3.3절 · `pipeline/statcast`) |

---

## 10. 앱 저장 칸에서 생기는 빈틈

| 빈틈 | 근거 | 결과 | 고칠 방향 |
|---|---|---|---|
| 장비 이름 칸 없음 | `source`는 `video/manual/device`만(확인 `0003_reps.sql:6`) | TrackMan인지 Rapsodo인지 저장 안 됨 | `device` 칸 추가 또는 `note` 앞머리에 장비 이름 |
| 중복 방지 키 없음 | 장비 고유 ID 칸 없음(확인 `0003_reps.sql`) | 같은 파일을 두 번 올리면 두 번 저장 | `(owner_id, 장비, 외부 ID)` 유일 제약 칸 추가(`0004_device.sql` 초안). 외부 ID = TrackMan `PitchUID`, Yakkertech `PitchUUID`, Rapsodo `Unique ID`/`HitID`. 지금은 기기 전용 `externalId`에 원문만 보관 |
| 존 위 · 아래 높이 없음 | 장비 파일 대부분에 없음 | `zone` 높이 칸이 사람마다 틀릴 수 있음 | 기본값 규칙 결정 |
| 투구 장비 지표 칸 없음 | 회전수 · 무브먼트 · 릴리스 칸 없음 | 정보 버림 | 필요할 때 칸 추가(기존 문서와 같은 판단) |
| `handedness` 필수 | `not null`(확인 `0002_video_sessions.sql:13`) | Rapsodo · Blast 파일에 손잡이가 없을 수 있음 | 사용자 프로필 값으로 채움 |

---

## 11. 기존 문서와 달라진 점

비교 대상: `docs/DATA_SOURCES.md` 2.4절, 3.4~3.5절. 아래 항목은 `DATA_SOURCES.md`에 반영함(2026-12-21).

| 항목 | 기존 문서 | 이번 확인 | 등급 | 고칠 방향 |
|---|---|---|---|---|
| TrackMan `PlateLocSide` 부호 | "부호 미확인"(`DATA_SOURCES.md:86`, `:185`) | + = 3루 쪽(포수 왼쪽). 앱 `plate_x = −PlateLocSide × 0.3048` | 중대(빈칸을 채움, 변환식에 음수 부호 필요) | 문서 수정 |
| TrackMan `RelSpeed` 미터 단위 | "mph면 × 1.609344"(`:182`) | 미터 설정이면 km/h(용어집 예시). m/s 아님 | 경미 | 문서 수정 |
| `TaggedPitchType` · `PitchCall` 값 목록 | "값 목록 미확인"(`:186-187`) | 확인. `ChangeUp`, `FourSeamFastBall`, `Sweeper`, `FoulBallNotFieldable`, `FoulBallFieldable` 포함 | 중대(대응표가 이 값을 빠뜨리면 파울 · 체인지업이 unknown으로 떨어짐) | 문서 수정 |
| TrackMan Data API 전제 | "유료 추가 기능 전제는 미확인"(`:193`) | 확인: 선택 추가 기능, 약관 서명 필요 | 경미 | 문서 수정 |
| Pocket Radar | "속도 기록 CSV 내보내기"(`:204`) | Smart Coach + Sports 앱만 가능. Ball Coach는 앱 연결 안 됨 | 경미 | 문서 수정 |
| HitTrax `plate_x` 식 | `plate_x = −값 × 0.0254`(`:203`) | 같음(OBP 부호 재확인) | 없음 | — |

---

## 12. 사용자가 직접 확인해 줘야 할 것

1. **TrackMan B1 연습 세션 CSV 1개**(시설에서 받은 파일). 확인할 것: 칸 구성이 경기 파일과 같은지, `System` 값, Metric 설정 시 단위.
2. **Rapsodo Pitching CSV 1개**(실제 값이 든 것, 가능하면 한국어 기기에서). 확인할 것: `Date` 형식, `Velocity` 단위, `Strike Zone Side` 부호(우타자 몸쪽 공이 + 인지), `Pitch Type` 값.
3. **Rapsodo Hitting CSV 1개**: 헤더 전체.
4. **Blast Motion 개인 스윙 CSV 1개**: 머리말 줄, `Date` 형식, 미터 설정 시 헤더 단위.
5. **HitTrax 내보내기 1개와 내보낸 경로**(웹 · 키오스크).
6. **Pocket Radar Sports 앱 CSV 1개**(2025년 5월 이후 앱).
7. 결정 필요: 존 위 · 아래 기본값, `HitByPitch` 처리, `contact_quality` 기준, 장비 이름 · 외부 ID 칸 추가 여부.

---

## 13. 출처 (확인일 2026-12-21)

### 공식 문서

- TrackMan 용어집(232칸): https://support.trackmanbaseball.com/hc/en-us/articles/5089413493787 — 웹은 403, Zendesk API `https://support.trackmanbaseball.com/api/v2/help_center/en-us/articles/5089413493787.json`로 읽음
- TrackMan CSV 사양 · verified/unverified: https://support.trackmanbaseball.com/hc/en-us/articles/47718012627611 , https://support.trackmanbaseball.com/hc/en-us/articles/38105356165531
- TrackMan CSV 전달 · FTP · 요청: https://support.trackmanbaseball.com/hc/en-us/articles/47719303440539 , https://support.trackmanbaseball.com/hc/en-us/articles/41631252619291 , https://support.trackmanbaseball.com/hc/en-us/articles/32738741200411
- TrackMan B1 데이터 흐름 · B1 소개 · 단위 · Session Review · Custom Meta Data · Pitch Intent · Data API: https://support.trackmanbaseball.com/hc/en-us/articles/48047408474907 , https://support.trackmanbaseball.com/hc/en-us/articles/47369387689115 , https://support.trackmanbaseball.com/hc/en-us/articles/36393149559963 , https://support.trackmanbaseball.com/hc/en-us/articles/30722262897948 , https://support.trackmanbaseball.com/hc/en-us/articles/42964984255003 , https://support.trackmanbaseball.com/hc/en-us/articles/30683126298268 , https://support.trackmanbaseball.com/hc/en-us/articles/5089419125403
- Rapsodo FAQ: https://www.rapsodo.com/pages/faq-baseball
- Rapsodo Exit Direction: https://rapsodo.com/blogs/baseball/understanding-rapsodo-hitting-data-exit-direction
- Blast 내보내기: https://blastmotion.com/?p=1079 , https://www.slimfaq.com/blast-motion/2739-blast-connect-baseball-player/15870-how-do-i-export-my-metrics-data-to-an-csv-or-excel-file
- Blast 지표 정의: https://blastmotion.com/support/baseball/metric-definitions-3/ (기존 문서에서 확인)
- Blast Connect 야구 매뉴얼(이번에 못 읽음, 403): https://www.manula.com/manuals/blast-motion/blast-connect-baseball/r4.32/en/topic/player-insights
- Pocket Radar: https://www.pocketradar.com/pages/app-support-legacy , https://www.pocketradar.com/pages/release-notes , https://www.pocketradar.com/pages/pocket-radar-sports-app
- Pocket Radar Sports App Store(이번에 못 읽음, 429): https://apps.apple.com/app/id1576214627
- Diamond Kinetics: https://help.diamondkinetics.com/hc/en-us/articles/38383623104919 , https://help.diamondkinetics.com/hc/en-us/articles/22375294406167 , https://diamondkinetics.com/membership(내보내기 문구 없음)
- OpenBiomechanics 타격 README(HitTrax 칸 설명 · 존 그림): https://github.com/drivelineresearch/openbiomechanics/blob/main/baseball_hitting/README.md
- Yakkertech 계약 기사: https://www.ottawatitans.com/2022/frontier-league-partners-with-baseballcloud-and-yakkertech-to-provide-player-analytics
- Mendeley TrackMan V3 대학 스크림미지 데이터(CC BY 4.0, 파일 `Track_Combo.csv`): https://data.mendeley.com/datasets/xfnz6mkdzm/1 — 내려받기는 Cloudflare 확인 화면에 막힘

### 공개 실제 파일(라이선스 표시 없음. 내부 참고용, 저장소에 넣지 말 것)

| 파일 | 장비 | 용도 | URL |
|---|---|---|---|
| `20220423-Olsen-1.csv`(313구, 167칸) | TrackMan V3, SEC 경기 | 헤더 · 값 목록 · 부호 검증 | https://github.com/caitlan-krasinski/brewers-technical/blob/main/20220423-Olsen-1.csv |
| `data/2025_*.csv` 23개(2025-05~07) | TrackMan V3, 독립 리그 | 헤더 · 값 목록 · 부호 검증 | https://github.com/coreygoldstick/washingtonwildthings/tree/main/data |
| `05-26 BOOM vs NYB 304 YT.csv`(304구, 124칸) | Yakkertech 2023 | 헤더 · 부호 검증 | https://github.com/tony-baseball/Rename-Video-Files-with-Baseball-Data/blob/main/05-26%20BOOM%20vs%20NYB%20304%20YT.csv |
| `sample csv.csv`(248구) | Yakkertech 2023(엑셀 재저장 추정) | 날짜 형식 · 부호 비교 | https://github.com/tony-baseball/Pitching-Movement-Plot/blob/main/sample%20csv.csv |
| `KCL/Data/7-6.csv` | Yakkertech 계열 2025(사용자 가공) | 신뢰하지 않음(3.3절) | https://github.com/NoahLippman/Kernelytics-Projects/blob/main/KCL/Data/7-6.csv |
| `sample-pitch-data.csv` | Rapsodo Pitching(값 빈 템플릿) | 헤더 · 머리말 모양 | https://github.com/yandersonpark1/BSBL-Scout/blob/HEAD/frontend/public/sample-pitch-data.csv |
| `rapsodo_pitching_report_48.xlsx` | Rapsodo 구형 엑셀(2021, 가공 가능성) | 구형 칸 이름 | https://github.com/TDimi21/Fungometrics-Website/blob/HEAD/tests/Fixtures/DataHub/platforms/rapsodo/rapsodo_pitching_report_48.xlsx |

### 제3자 코드(칸 이름 근거, 수준 = 추론)

- Rapsodo: https://github.com/ryker-curry/gbo (`models.py`, `rapsodo_conventions.py`, `services/rapsodo_import.py`, `tests/test_rapsodo_locale_dates.py`), https://github.com/katherine-hong/rbi-internship/blob/HEAD/rapsodo-pipeline/main.py , https://github.com/yandersonpark1/BSBL-Scout/blob/HEAD/backend/app/core/csv_schema.py
- Rapsodo Hitting · Diamond Kinetics: https://github.com/dbannon9/devon_prep_baseball (`app/pages/data-input.py`, `app/pages/player-page.py`)
- Blast · HitTrax: https://github.com/TDimi21/Fungometrics-Website (`app/Services/DataHub/Platforms/*/…FieldMap.php`, 합성 테스트 파일 `tests/Fixtures/DataHub/platforms/*` — 모든 이름 · 값이 가짜라고 적힘), https://github.com/njrini99-code/helmv3/blob/HEAD/src/lib/baseball/adapters/swing-adapters.ts , https://github.com/ahjain-cmd/davidson-baseball (`_pages/hitting.py`, `data/stats.py`)

## 14. 구현 결정(2026-12-21, `lib/devices/import.ts`)

| 항목 | 정한 값 | 이유 · 한계 |
|---|---|---|
| 지원 수준 | 정식: TrackMan, Yakkertech / 실험: Rapsodo Pitching, Blast(경고 + 저장 전 확인 체크) / 그 밖: "아직 지원하지 않는 형식이에요" 안내 | 0절 헤더 확인 수준 |
| 단위 판정(TrackMan · Yakkertech) | 길이 신호(중앙값, 우선순위 순): `PlateLocHeight` > 1.5 ft · < 1.2 m, `Extension` > 3.5 ft · < 2.6 m, `RelHeight` > 3 ft · < 1.2 m(1.2~3은 언더핸드 ft와 오버핸드 m이 겹쳐 안 씀). 속도 신호: `RelSpeed` > 110이면 km/h(그 아래는 유소년 km/h와 성인 mph가 겹쳐 안 씀). 길이 신호가 한쪽이면 확정, 속도는 같은 설정 쌍(ft ↔ mph, m ↔ km/h). 길이 신호끼리 엇갈림 · 길이 ft인데 속도 km/h · 신호 없음은 추정 표시 + 경고. 화면에 길이 · 속도 단위 선택칸(기본값 = 판정값)과 판정 근거 한 줄 | 리뷰 재현: `RelHeight` 2.2 ft(언더핸드) 단독 규칙이 m · km/h로 오판. 2.7절 |
| 존 위 · 아래 | 고정 0.46 ~ 1.07 m(`SZ_BOT_M` · `SZ_TOP_M`, `ponytail:` 주석). 장비 스윙 · 투구는 모두 이 고정 높이로 칸이 정해져 약점 지도에 들어감. 미리보기 아래에 같은 안내 | 1.2절 "결정 필요". 보수적 기본값. `pipeline/statcast/record.py`는 타자별 존(`sz_top` · `sz_bot`)을 쓰므로 키가 평균과 먼 선수는 높이 칸이 record.py 기준과 다를 수 있음(R-05 식 · 문턱은 같고 입력 칸만 다름) |
| `HitByPitch` | `swing_result = null` | 2.8절 결정 필요 항목 |
| 중복 방지 | 기록 id = UUID v5(`설치 고유값:장비:동작:고유 키`). 설치 고유값 = 이 기기에서 처음 한 번 만든 무작위 UUID(`lib/devices/install.ts`, localStorage `bc-device-install-id`. 보관 실패면 이번 방문 동안만 쓰고 화면에 안내). 고유 키 = `PitchUID` · `PitchUUID` · `Unique ID`, 없으면 날짜 · 시각 · 순번(Blast는 5.4절 지문). 고유 키 원문은 기기 전용 `SessionRecord.externalId`에 보관(클라우드로 안 보냄, 받아 오기 병합 때 기기 값 유지). `capture_id`도 같은 이름 앞머리 | 같은 기기에서 같은 파일을 다시 올리면 같은 id → upsert. 다른 기기 · 다른 익명 계정은 id가 달라 클라우드 기본 키가 겹치지 않음(리뷰 재현: 계정과 무관한 id는 42501 → 그 기기 동기화 전체 중단). 한계: 같은 계정의 다른 기기에서 같은 파일을 올리면 두 번 저장되고, 사이트 데이터를 지우면 같은 기기도 새 설치 값이 됨 → `0004_device.sql`의 `(owner_id, device, motion_type, external_id)` 유일 제약으로 해결할 일 |
| 장비 이름 | `SessionRecord.device`(기기 전용). `toRow`로 보내지 않음 | 클라우드 칸 없음(10절). `supabase/migrations/0004_device.sql` 적용 전 |
| 범위 밖 값 | 그 칸만 비우고 칸별 개수를 경고 | 1절 7번 |
| 날짜 못 읽음 | 오늘 날짜로 저장하지 않음. 경고 + 날짜 입력칸, 입력 전까지 저장 막음. `YYYY. M. D.`는 읽고, `30/09/2026` 같은 일/월 순서는 월/일과 구별할 수 없어 읽지 않음. 시각 앞 `오전` · `오후`(예: `오후 2:05:33` = 14:05:33)도 읽음 | 리뷰 사소 항목 |
| 선수 이름 | `label`에 넣지 않음. 화면 선택에만 씀 | R-02(클라우드에는 사용자 입력값만) |
| 상황(`setting`) | 화면에서 경기 · 연습 선택(2.8절) | 2.8절 "B1 연습은 사용자에게 물음" |
| 선수 선택 경합 | 변환 결과에 선택 키를 붙이고, 지금 선택과 다르면 버림(`keepLatest`) | 늦게 끝난 이전 변환이 결과를 덮던 문제 |
