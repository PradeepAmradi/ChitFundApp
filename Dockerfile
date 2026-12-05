FROM mcr.microsoft.com/dotnet/sdk:10.0-noble AS build
WORKDIR /app
COPY backend/dotnet/ChitFund.Web.csproj backend/dotnet/
RUN dotnet restore backend/dotnet/ChitFund.Web.csproj
COPY backend/dotnet/*.cs backend/dotnet/
COPY backend/build/libs/chitfund-backend.jar backend/build/libs/
COPY web ./web
RUN dotnet publish backend/dotnet -c Release --no-restore -o /out

FROM eclipse-temurin:17-jre-noble AS java
FROM mcr.microsoft.com/dotnet/aspnet:10.0-noble
COPY --from=java /opt/java/openjdk /opt/java/openjdk
ENV JAVA_HOME=/opt/java/openjdk
ENV PATH="${JAVA_HOME}/bin:${PATH}"
WORKDIR /app
COPY --from=build /out/ ./

EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "ChitFund.Web.dll"]