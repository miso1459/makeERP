# MakeERP

소기업을 위한 제조 ERP입니다. 웹 브라우저로 쓰고, 회사 서버 한 대에 설치합니다.

- 기준정보: 품목, 단위환산, 거래처, 창고, 공정, 표준공정, BOM, 품목별 공정, 외주 part list, 단가 이력, 엑셀 가져오기
- 시스템: 구글 로그인, 모듈별 권한, 2단계 인증, 사내 주소 제한
- 재고: 로트 재고, 수불 이력, 로트 추적, 조정, 이동, 실사, 월 마감
- 구매와 외주: 발주, 입고와 일괄 입고, 반품, 사급출고, 가단가, 월 매입 마감
- 생산과 품질: 제조오더, 공정 실적과 자재 자동 차감, 자재 소요량, 검사, 불량 처리
- 영업: 수주, 출고, 반품, 납기 현황, 월 매출 마감
- 처음 쓰는 사람은 [신입사원 가이드](#신입사원-가이드)를 따라 합니다.
- 화면은 [화면 검토 순서](docs/screens.md)에, 정한 규칙은 [개발 기록](docs/decisions.md)에 있습니다.

## 필요한 것

| 프로그램 | 버전 |
| :- | :- |
| [Node.js](https://nodejs.org) | 22.17 이상 |
| [PostgreSQL](https://www.postgresql.org/download/) | 16 이상 |
| [Git](https://git-scm.com) | 최신 |

Windows, Linux, macOS에서 똑같이 동작합니다. 아래 명령은 Windows의 PowerShell 기준이며, 다른 운영체제에서 다른 부분은 따로 적었습니다.

## 바로 써 보기

### 1. DB 만들기

PostgreSQL을 설치한 뒤 시작 메뉴의 **SQL Shell (psql)** 을 열고 `postgres` 계정으로 접속해 실행합니다. 비밀번호는 직접 정합니다.

```sql
create role makeerp login password '직접 정한 비밀번호';
create database makeerp owner makeerp encoding 'UTF8' template template0;
```

### 2. 내려받고 설정하기

```powershell
git clone https://github.com/miso1459/makeERP.git
cd makeERP
npm ci
Copy-Item .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

마지막 명령이 보여 준 값을 `.env`의 `APP_SECRET`에 넣고, `DATABASE_URL`에 위에서 정한 비밀번호를 넣습니다. 처음 써 볼 때는 `TEST_LOGIN=true`로 바꿉니다. 비밀번호에 `@`, `:`, `/`, `#`, `%`가 있으면 `encodeURIComponent`로 바꾼 값을 넣습니다.

### 3. 실행하기

```powershell
npm run build
npm run migrate
npm run seed
npm run seed:demo
npm start
```

`seed:demo`는 가상의 책상 공장 기준정보와 전표를 넣습니다. 실제로 쓸 DB에서는 실행하지 마세요. 서버에서 <http://localhost:3000>을 열고 **테스트 로그인**을 누르면 모든 모듈의 관리자로 들어갑니다. 테스트 로그인은 서버에서 `localhost`나 `127.0.0.1`로 직접 접속했을 때만 됩니다. 시스템설정에서 2단계 인증을 켜면 테스트 로그인에도 적용되고, 등록은 `npm run admin -- reset-mfa test@localhost`로 지웁니다.

## 신입사원 가이드

시스템 설정부터 영업, 구매, 생산, 재고, 마감까지 화면 그림과 함께 설명합니다. 수주 한 건을 처음부터 끝까지 처리하는 "따라 하기"에는 누를 곳마다 그림과 번호가 있습니다.

파일은 [docs/guide/index.html](docs/guide/index.html)입니다. GitHub에서 누르면 화면이 아니라 코드가 보이므로 이렇게 엽니다.

- 이미 내려받았으면 `docs/guide` 폴더의 `index.html`을 두 번 누릅니다. PowerShell에서는 `start docs\guide\index.html`입니다.
- 처음이면 GitHub 저장소 위쪽의 **Code > Download ZIP**으로 받아 압축을 모두 풀고 같은 파일을 엽니다.

그림이 `images` 폴더에 따로 있으므로 다른 사람에게 줄 때는 `guide` 폴더를 통째로 줍니다. 설치하거나 로그인하지 않아도 볼 수 있습니다. 그림의 회사, 거래처, 품목은 모두 가상입니다.

## 운영하기

### 1. 구글 로그인 등록

구글은 직원 PC가 접속할 `https://` 도메인을 요구합니다. IP 주소로는 등록할 수 없습니다. 인터넷에 열지 않더라도 도메인은 필요합니다.

1. [Google Cloud Console](https://console.cloud.google.com/)에서 프로젝트를 만들고 **OAuth 동의 화면**을 채웁니다.
2. **사용자 인증 정보 > OAuth 클라이언트 ID**를 **웹 애플리케이션**으로 만듭니다.
3. **승인된 리디렉션 URI**에 아래 두 개를 넣습니다.
   - `http://localhost:3000/login/google/callback`
   - `https://erp.example.com/login/google/callback` (회사 도메인으로 바꿉니다)
4. 받은 값을 `.env`의 `GOOGLE_CLIENT_ID`와 `GOOGLE_CLIENT_SECRET`에 넣습니다.

### 2. 최초 관리자

운영용 DB를 새로 만들고 `npm run migrate`와 `npm run seed`만 실행합니다. `.env`에서 `TEST_LOGIN=false`로 바꾸고 서버를 켠 뒤, **서버에서** <http://localhost:3000>을 열어 구글로 로그인합니다. 처음 로그인한 사람이 최초 관리자가 됩니다.

다른 직원은 구글로 한 번 로그인하면 **권한 대기**가 됩니다. 관리자가 사용자등록에서 권한을 주고 상태를 "사용"으로 바꾸면 쓸 수 있습니다.

### 3. 직원 PC에서 접속하기 (HTTPS)

`.env`에 `PUBLIC_ORIGIN=https://erp.example.com`을 넣으면 3001번 포트가 함께 열립니다. 이 포트는 같은 서버의 HTTPS 프록시만 쓰며, `TEST_LOGIN=true`이면 서버가 켜지지 않습니다.

[Caddy](https://caddyserver.com/docs/install)를 쓰면 인증서를 자동으로 받습니다. `Caddyfile`은 아래 세 줄입니다.

```
erp.example.com {
    reverse_proxy 127.0.0.1:3001
}
```

서버를 인터넷에 열지 않으면 인증서를 자동으로 받을 수 없습니다. 이때는 도메인의 DNS 인증으로 인증서를 받거나 회사 인증서를 지정합니다. 방화벽은 443번만 열고 3000, 3001, 5432번은 열지 않습니다.

시스템 메뉴(사용자, 권한, 시스템설정)는 서버와 허용한 주소에서만 열립니다. 직원 PC에서 열려면 시스템설정에서 사내 주소 대역을 더합니다.

### 4. 서버가 켜질 때 자동으로 시작하기

Windows는 **관리자 권한 PowerShell**에서 아래를 실행합니다. 경로는 설치한 곳으로 바꿉니다.

```powershell
$action = New-ScheduledTaskAction -Execute (Get-Command node).Source -Argument 'server.js' -WorkingDirectory 'C:\makeERP'
$setting = New-ScheduledTaskSettingsSet -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName MakeERP -Action $action -Settings $setting -Trigger (New-ScheduledTaskTrigger -AtStartup) -User 'NT AUTHORITY\LOCAL SERVICE'
Start-ScheduledTask MakeERP
```

`LOCAL SERVICE` 계정이 설치 폴더를 읽을 수 있어야 합니다. 일반 사용자가 `.env`를 읽지 못하게 폴더 권한도 확인하세요.

Linux는 `/etc/systemd/system/makeerp.service`를 만들고 `systemctl enable --now makeerp`를 실행합니다.

```ini
[Unit]
After=network.target postgresql.service

[Service]
User=makeerp
WorkingDirectory=/opt/makeERP
ExecStart=/usr/bin/node server.js
Restart=always

[Install]
WantedBy=multi-user.target
```

### 5. 백업과 복구

DB와 `.env`를 함께 백업합니다. `APP_SECRET`을 잃으면 모든 사용자가 2단계 인증을 다시 등록해야 합니다. 날마다 자동으로 실행하고, 파일은 다른 장치에도 보관하세요.

```powershell
pg_dump -h 127.0.0.1 -U makeerp -Fc -f makeerp.dump makeerp
```

복구는 새 DB에 합니다. 설치한 날 한 번 해 보세요.

```powershell
psql -h 127.0.0.1 -U postgres -c "create database makeerp_restore owner makeerp encoding 'UTF8' template template0"
pg_restore -h 127.0.0.1 -U makeerp --no-owner -d makeerp_restore makeerp.dump
```

자료를 확인한 뒤 `.env`의 `DATABASE_URL`을 새 DB로 바꾸고 서버를 다시 시작합니다. Windows에서 `pg_dump`를 찾을 수 없으면 PostgreSQL의 `bin` 폴더를 PATH에 더합니다.

### 6. 새 버전으로 올리기

먼저 백업하고 서버를 멈춥니다.

```powershell
git pull
npm ci
npm run build
npm run migrate
npm run seed
```

### 문제가 생겼을 때

| 상황 | 방법 |
| :- | :- |
| 관리자가 로그인할 수 없음 | `npm run admin -- grant-admin 이메일` |
| 인증 앱을 잃어버림 | `npm run admin -- reset-mfa 이메일` |
| 시스템 메뉴가 열리지 않음 | 서버에서 `localhost`로 접속하거나 `npm run admin -- allow-external` |
| 서버가 바로 꺼짐 | 화면에 나온 `.env` 항목을 고칩니다 |

## 개발하기

```powershell
npm run dev
npm run check
npm test
npm run build
npm run test:e2e
```

시험은 이름이 `_test`로 끝나는 DB에서만 실행되고, 실행할 때마다 그 DB를 비웁니다. `.env.test`에 `DATABASE_URL`, `APP_SECRET`, `TEST_LOGIN=true`를 넣습니다. 화면 시험을 처음 할 때는 `npx playwright install chromium`을 실행하고, 3000번 포트를 비워 둡니다.

새 기능은 코딩하기 전에 egm 스킬로 설계를 검토합니다. 결과는 [docs/egm](docs/egm)에 남깁니다.

## 라이선스

[MIT](LICENSE)입니다. `.claude/egm`에 있는 egm은 원래의 Apache-2.0을 그대로 따릅니다.
