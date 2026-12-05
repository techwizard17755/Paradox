FROM node:22-alpine AS frontend
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY wwwroot/table-games-3d.js ./wwwroot/table-games-3d.js
RUN npm run build:table-games-3d

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY . .
COPY --from=frontend /src/wwwroot/table-games-3d.bundle.js ./wwwroot/table-games-3d.bundle.js
RUN dotnet restore Server/Paradox.Server.csproj
RUN dotnet publish Server/Paradox.Server.csproj \
    --configuration Release \
    --no-restore \
    --output /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=10000
EXPOSE 10000
COPY --from=build /app/publish .
USER $APP_UID
ENTRYPOINT ["dotnet", "Paradox.Server.dll"]
