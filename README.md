# 💰 Chit Fund Management App

A scalable, full-stack **Chit Fund Management App** built with Kotlin Multiplatform to digitize the traditional chit system for both **moderators** and **members**.

**New here?** Follow the [project setup guide](./DEVELOPMENT.md) to run the browser demo, start the live API, or build the Android app.

## 🚀 Continuous Integration & Deployment Status

[![CI Build](https://github.com/PradeepAmradi/ChitFundApp/actions/workflows/android-ci.yml/badge.svg)](https://github.com/PradeepAmradi/ChitFundApp/actions/workflows/android-ci.yml)
[![Azure Backend Deployment](https://github.com/PradeepAmradi/ChitFundApp/actions/workflows/azure-deploy.yml/badge.svg)](https://github.com/PradeepAmradi/ChitFundApp/actions/workflows/azure-deploy.yml)

### Build & Deployment Pipeline
- **� CI Build**: Automated testing and building for all components (Backend, Android, Shared modules)
- **🏗️ Backend Build**: Kotlin backend compilation, testing, and fat JAR generation
- **� Android Release Build**: APK generation for both debug and release variants
- **🐳 Azure Deployment**: Containerized backend deployment to Azure Web App
- **🧪 Automated Testing**: Unit tests execution across all modules

### CI Build Workflow
The CI pipeline runs on:
- Push to `main` and `develop` branches
- Pull requests to `main` branch
- Builds and tests all project components:
  - **Shared Module**: Kotlin Multiplatform business logic
  - **Backend**: Ktor server with fat JAR generation
  - **Android App**: Debug and release APK builds
  - **Artifacts**: Automatic upload of JARs and APKs

### Workflow Triggers
**CI Build Workflow** runs when:
- Code is pushed to `main` or `develop` branches
- Pull requests are opened against `main` branch
- Builds all components: Backend, Android, and Shared modules

**Azure Deployment Workflow** runs when:
- Code is pushed to the `main` branch
- Changes are made to `backend/`, `shared/`, `Dockerfile`, or workflow files
- Manual trigger via GitHub Actions UI (`workflow_dispatch`)
- Deploys containerized backend to Azure after successful CI build

### Live Environment
- **🌐 Production Backend**: [https://chitfund-webapp.azurewebsites.net](https://chitfund-webapp.azurewebsites.net)
- **📱 Android APKs**: Available as artifacts from successful CI builds
- **🔍 Build Artifacts**: JARs and APKs automatically uploaded and retained

### Infrastructure
- **Azure Container Registry**: `chitfundacr.azurecr.io`
- **Azure Database**: PostgreSQL managed instance
- **Azure Web App**: `chitfund-webapp` (Container-based)
- **Resource Group**: `chitfund-rg` (Central India)

## 🏗️ Project Structure

```
chitfund-app/
├── androidApp/            # Android UI & platform code
├── shared/                # Shared business logic (Kotlin Multiplatform)
│   └── src/commonMain/    # Data models, use cases and utilities
├── backend/
│   ├── src/jvmMain/       # Kotlin services, schema, Ktor routes and service worker
│   └── dotnet/            # ASP.NET Core HTTP host
├── web/                   # Web application (HTML/CSS/JS)
│   ├── css/               # Stylesheets
│   ├── js/                # JavaScript modules
│   ├── index.html         # Main HTML file
│   └── server.py          # Development server
├── .github/workflows/     # CI/CD Pipelines
└── README.md
```

## 🚀 Features

### Core Features
- **Authentication**: Email/Mobile with OTP verification
- **Chit Management**: Create, configure, and manage chits
- **Member Management**: Invite, join, and manage chit members
- **Payment Tracking**: Monthly payment tracking and payout management
- **Multi-Role Support**: Users can be both moderators and members

### Technical Features
- **Kotlin Multiplatform**: Shared business logic across platforms
- **Android Native**: Jetpack Compose UI
- **Web Application**: Modern HTML/CSS/JavaScript web app
- **Backend API**: ASP.NET Core serves the existing Kotlin services and JDBC storage. The [API parity report](./backend/parity/REPORT.md) compares it with the Ktor HTTP host.
- **Database**: PostgreSQL with Exposed ORM
- **CI/CD**: GitHub Actions for automated builds

## 🔧 Getting Started

Run **one** of these from the repository root, then open [http://localhost:8080](http://localhost:8080).

| Goal | What to run | What you get |
| --- | --- | --- |
| Try the web UI (Python 3 only) | `python3 web/server.py` | Select **Explore the demo** on the sign-in screen. No backend or database needed. |
| Use the live API (JDK 17 and .NET 10 SDK) | `./start-backend.sh` | Web UI and API served together. `curl -fsS http://localhost:8080/api` should return `Chit Fund Backend API - Version 1.0`. |

See the [development guide](./DEVELOPMENT.md) for installation, database selection, Android builds, and tests. With the live host running, open the [interactive API reference](http://localhost:8080/api-docs.html) to try requests.

## 🧱 Architecture

- **Shared Module**: Contains data models and business logic
- **Android App**: Native Jetpack Compose UI
- **Web Application**: Modern HTML/CSS/JavaScript single-page application
- **Backend**: ASP.NET Core HTTP host backed by Kotlin services; Ktor can serve the same API directly
- **Database**: PostgreSQL with Exposed ORM

## 📝 API Endpoints

### Authentication
- `POST /api/v1/auth/login` - Login with email/mobile
- `POST /api/v1/auth/verify-otp` - Verify OTP

### Chits
- `GET /api/v1/chits` - Get user's chits
- `POST /api/v1/chits` - Create new chit
- `GET /api/v1/chits/{id}` - Get chit details
- `POST /api/v1/chits/{id}/invite` - Invite member
- `POST /api/v1/chits/{id}/join` - Join chit

### Users
- `GET /api/v1/users/profile` - Get user profile

## ☁️ Azure Deployment

The backend can be deployed to Azure using the provided infrastructure setup:

### Quick Deploy to Azure
```bash
# 1. Login to Azure CLI
az login

# 2. Run the deployment script
./deploy-azure.sh

# 3. Configure GitHub secrets and push to main branch
# The CI/CD pipeline will automatically deploy your app
```

### Azure Infrastructure
- **Azure Container Registry** for Docker images
- **Azure Database for PostgreSQL** for data storage  
- **Azure Web App for Containers** for hosting
- **GitHub Actions** for automated CI/CD

### Monitoring Deployments
- **GitHub Actions**: Monitor build and deployment status at [Actions tab](https://github.com/PradeepAmradi/ChitFundApp/actions)
- **Azure Portal**: View application logs and metrics in the Azure portal
- **Application Health**: Automatic health checks are performed after deployment
- **Deployment Logs**: Detailed logs available in both GitHub Actions and Azure Web App logs

### Troubleshooting
```bash
# Check deployment status
az webapp show --name chitfund-webapp --resource-group chitfund-rg --query "state"

# View application logs
az webapp log tail --name chitfund-webapp --resource-group chitfund-rg

# Restart the application
az webapp restart --name chitfund-webapp --resource-group chitfund-rg
```

See [`AZURE_DEPLOYMENT.md`](AZURE_DEPLOYMENT.md) for detailed setup instructions.

## 🔮 Future Enhancements

- Web app with Compose Multiplatform
- iOS app
- Desktop applications (macOS/Windows)
- Advanced payment integrations
- Real-time notifications
- Analytics and reporting

## 🤝 Contributing

This project follows the standard Git workflow. Please create feature branches and submit pull requests for review.

## 📄 License

This project is licensed under the MIT License.