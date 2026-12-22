# Multi-stage Dockerfile for StarCraft Infinity Online Server
# Serves both the Web Client (client/) and API Server (ScxTool) from a single HTTPS container.
# Ready for Google Cloud Run, Render, Railway, and Fly.io (zero StarCraft install required).

FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY tools/ScxTool/ tools/ScxTool/
RUN dotnet publish tools/ScxTool/ScxTool.csproj -c Release -o /app/publish /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS runtime
WORKDIR /app

COPY --from=build /app/publish/ /app/bin/
COPY client/ /app/workspace/client/
COPY scenarios/ /app/workspace/scenarios/
COPY docs/ /app/workspace/docs/
COPY base_maps/original/ /app/workspace/base_maps/original/

RUN mkdir -p /app/workspace/campaign /app/workspace/output

ENV PORT=8080
ENV SCX_BIND_HOST=+
ENV SCX_ONLINE_MODE=true
ENV WORKSPACE_ROOT=/app/workspace
ENV SERVER_AI_USER_DAILY_LIMIT=25
ENV SERVER_AI_GLOBAL_DAILY_LIMIT=500

EXPOSE 8080

ENTRYPOINT ["dotnet", "/app/bin/ScxTool.dll", "serve", "/app/workspace"]
