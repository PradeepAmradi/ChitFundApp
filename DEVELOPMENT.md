# Local development setup

Choose the part you want to run. The browser demo does not require any of the backend or Android tools. Commands below assume a Bash shell and the repository root:

```bash
git clone https://github.com/PradeepAmradi/ChitFundApp.git
cd ChitFundApp
```

| Goal | Install | Check |
| --- | --- | --- |
| [Browser demo](#browser-demo) | Python 3 | `python3 --version` |
| [Live backend and web UI](#live-backend-and-web-ui) | JDK 17 and the .NET 10 **SDK** | `java -version`, `./gradlew --version`, `dotnet --list-sdks` |
| Kotlin backend or shared module only | JDK 17 | `./gradlew --version` |
| [PostgreSQL stack](#persistent-data-with-postgresql) | JDK 17, Docker Engine or Docker Desktop with Compose | `docker info`, `docker compose version` |
| [Android app](#android-app) or full Gradle build | JDK 17, Android SDK Platform 34, Build Tools and Platform Tools | Android Studio SDK Manager, `adb version` |

Use the [Gradle wrapper](./gradlew); a system Gradle install is not needed. Set `JAVA_HOME` to your JDK 17 installation and put its `bin` on `PATH`. Check that the JVM shown by `./gradlew --version` is 17. The first build needs internet access to download Gradle and dependencies.

## Browser demo

```bash
python3 web/server.py
```

Open [localhost:8080](http://localhost:8080) and select **Explore the demo**. This serves static files and uses mock data in the browser. A `503` from `/api/v1/...` on the Python server is expected: it does not proxy the real API. Press **Ctrl+C** before starting a live host on the same port.

## Live backend and web UI

For a local session with disposable sample data:

```bash
DATABASE_URL='jdbc:h2:mem:chitfund;DB_CLOSE_DELAY=-1' ./start-backend.sh
```

The [launcher](./start-backend.sh) builds the Kotlin backend JAR, then starts the [ASP.NET Core host](./backend/dotnet). It serves the web assets and forwards API operations to a Kotlin worker. H2 lives in the worker process, so restarting the host resets the data. Neither Python nor PostgreSQL is required.

In a second terminal, check which server answered:

```bash
curl -fsS http://localhost:8080/api
```

Expect `Chit Fund Backend API - Version 1.0`. Open the [web UI](http://localhost:8080) or the [interactive API reference](http://localhost:8080/api-docs.html). For local OTP sign-in, enter a test email and read the generated code from the backend terminal. Stop the host with **Ctrl+C**.

To work on the Kotlin HTTP routes instead, stop the first host and run the Ktor version directly (no .NET SDK needed):

```bash
DATABASE_URL='jdbc:h2:mem:chitfund;DB_CLOSE_DELAY=-1' ./gradlew :backend:run
```

Both hosts use port `8080` by default. They are alternatives, not two servers that need to be running together.

## Persistent data with PostgreSQL

To run the containerized backend and PostgreSQL 15 together, stop any local server using port `8080`. Make sure port `5432` is available too.

```bash
./gradlew :backend:buildFatJar
docker compose up -d postgres
docker compose exec postgres pg_isready -h 127.0.0.1 -U chitfund -d chitfund
```

Once PostgreSQL reports `accepting connections`, start the backend:

```bash
docker compose up --build -d backend
docker compose logs -f backend
```

The [Dockerfile](./Dockerfile) copies the prebuilt `backend/build/libs/chitfund-backend.jar`, so build the JAR first, including after Kotlin changes. The image supplies .NET and Java at runtime. Look for `Database connection established and schema created successfully` in the logs: `/api` identifies the HTTP server but does not check the database. Press **Ctrl+C** to leave the log view; `docker compose down` stops the stack and preserves the PostgreSQL volume.

For a backend running **outside** Docker against your own PostgreSQL instance, create a development database and export `DATABASE_URL` (for example `jdbc:postgresql://localhost:5432/chitfund`), `DATABASE_USER`, and `DATABASE_PASSWORD` before running `./start-backend.sh`. The database user needs permission to create the application tables. Use the [environment template](./.env.template) as a reference; the launcher reads the process environment, not a `.env` file. Keep credentials out of Git and use the [deployment guide](./AZURE_DEPLOYMENT.md) for Azure, not the local Compose credentials.

## Android app

Open the repository root in Android Studio. In SDK Manager, install **Android SDK Platform 34**, **Android SDK Build-Tools**, and **Android SDK Platform-Tools**. Select JDK 17 as the Gradle JDK. For command-line builds, set `ANDROID_HOME` to the SDK directory or set `sdk.dir` in an untracked `local.properties` at the repository root.

Start an emulator or attach a device running **Android 7.0 (API 24)** or later with USB debugging enabled:

```bash
./gradlew :androidApp:assembleDebug
adb devices
adb install -r androidApp/build/outputs/apk/debug/androidApp-debug.apk
```

The current Compose app opens a welcome screen. Use the web UI above to exercise the live chit-management flow.

## Build and test

| Scope | Command |
| --- | --- |
| Shared Kotlin and backend JVM tests | `./gradlew :shared:jvmTest :backend:jvmTest` |
| All Gradle modules, tests, and Android lint (Android SDK required) | `./gradlew build test lint` |
| Deployable Kotlin JAR | `./gradlew :backend:buildFatJar` |
| Android debug unit tests | `./gradlew :androidApp:testDebugUnitTest` |

To compare ASP.NET Core and Ktor, build the service JAR and test-only OAuth fixture, then run the [parity suite](./backend/parity/test_http.py):

```bash
./gradlew :backend:parityFixtureJar
dotnet build backend/dotnet -c Release
python3 backend/parity/test_http.py
```

The suite starts and stops both hosts using isolated H2 databases. Add `--postgres` to test against disposable PostgreSQL databases (Docker required). See the [parity report](./backend/parity/REPORT.md) for the endpoint matrix, PostgreSQL pool setting and legacy response quirks.

## Where to make changes

| Area | Location |
| --- | --- |
| Shared request/response types, domain rules and utilities | [shared Kotlin sources](./shared/src/commonMain/kotlin/com/chitfund/shared) |
| Business operations and database schema | [Kotlin services](./backend/src/jvmMain/kotlin/com/chitfund/backend/services) and [Exposed tables](./backend/src/jvmMain/kotlin/com/chitfund/backend/db/Schema.kt) |
| HTTP contract | [ASP.NET Core host](./backend/dotnet), [Kotlin worker](./backend/src/jvmMain/kotlin/com/chitfund/backend/worker), and [Ktor routes](./backend/src/jvmMain/kotlin/com/chitfund/backend/routes); keep the two hosts in sync |
| Interfaces | [Web frontend](./web/README.md) and [Android Compose sources](./androidApp/src/main/kotlin/com/chitfund/android) |
