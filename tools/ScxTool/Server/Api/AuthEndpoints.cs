using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace ScxTool;

// Endpoints: /api/auth/* (T067: split from HandleRequest).
public static partial class CampaignServer
{
    /// <summary>/api/auth/*. True when the request was one of them and is answered.</summary>
    private static bool HandleAuthRoutes(RequestScope r)
    {
        var (ctx, workspaceRoot, webRoot, statePath, settingsPath, replaysDir, path, method, userId, isLocalUser, settings, lastReplayPath, mapsDirExists, installDirExists) = r;

        if (method == "GET" && path == "/api/auth/config")
        {
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                onlineMode = IsOnlineCloudMode,
                supabaseEnabled = AuthSessionService.IsSupabaseAuthEnabled,
                supabaseUrl = AuthSessionService.SupabaseUrl,
                supabaseAnonKey = AuthSessionService.SupabaseAnonKey,
                devAuthEnabled = AuthSessionService.IsDevAuthEnabled,
                storageProvider = StrategicMapEngine.GetStore(workspaceRoot).ProviderName
            });
            return true;
        }

        if (method == "GET" && path == "/api/auth/me")
        {
            var authUser = AuthSessionService.ResolveRequestUser(ctx.Request);
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                authenticated = authUser.Authenticated,
                user = authUser,
                storageProvider = StrategicMapEngine.GetStore(workspaceRoot).ProviderName
            });
            return true;
        }

        if (method == "POST" && path == "/api/auth/dev-login")
        {
            if (!AuthSessionService.IsDevAuthEnabled)
            {
                WriteJson(ctx.Response, 403, new { ok = false, error = "프로덕션 Supabase Auth 모드에서는 로컬 테스트 로그인을 사용할 수 없습니다." });
                return true;
            }
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body) ? new JsonObject() : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());
            string? name = req["displayName"]?.GetValue<string>();
            string? email = req["email"]?.GetValue<string>();
            var (token, user) = AuthSessionService.CreateDevSession(name, email);
            WriteJson(ctx.Response, 200, new { ok = true, token, user });
            return true;
        }

        if (method == "POST" && path == "/api/auth/logout")
        {
            string? authHdr = ctx.Request.Headers.Authorization.ToString();
            if (!string.IsNullOrWhiteSpace(authHdr) && authHdr.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
                AuthSessionService.RevokeDevToken(authHdr["Bearer ".Length..].Trim());
            WriteJson(ctx.Response, 200, new { ok = true });
            return true;
        }

        if (method == "POST" && path == "/api/auth/sync-guest")
        {
            var authUser = AuthSessionService.ResolveRequestUser(ctx.Request);
            if (!authUser.Authenticated || authUser.UserId == LocalFileCampaignStore.DefaultLocalUserId)
            {
                WriteJson(ctx.Response, 401, new { ok = false, error = "로그인 후 게스트 진행 데이터를 동기화할 수 있습니다." });
                return true;
            }
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body) ? new JsonObject() : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());
            bool overwrite = req["overwrite"]?.GetValue<bool>() ?? false;

            var migrated = new List<string>();
            var localStore = new LocalFileCampaignStore(workspaceRoot);
            foreach (var scDef in StrategicMapEngine.ListScenarioDefinitions(workspaceRoot))
            {
                var guestWorld = localStore.LoadWorldState(LocalFileCampaignStore.DefaultLocalUserId, scDef.Id);
                if (guestWorld == null) continue;
                var existingCloud = StrategicMapEngine.LoadWorldState(workspaceRoot, scDef.Id, authUser.UserId);
                if (existingCloud != null && !overwrite) continue;

                var guestChoices = localStore.LoadChoices(LocalFileCampaignStore.DefaultLocalUserId, scDef.Id);
                var guestChronicle = localStore.LoadChronicle(LocalFileCampaignStore.DefaultLocalUserId, scDef.Id);
                StrategicMapEngine.SaveWorldState(workspaceRoot, guestWorld, authUser.UserId);
                StrategicMapEngine.SaveChoices(workspaceRoot, guestChoices, authUser.UserId);
                StrategicMapEngine.SaveChronicle(workspaceRoot, guestChronicle, authUser.UserId);
                migrated.Add(scDef.Id);
            }
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                userId = authUser.UserId,
                migratedScenarios = migrated,
                message = migrated.Count > 0
                    ? $"게스트 진행 데이터 {migrated.Count}개 시나리오를 계정으로 동기화했습니다."
                    : "새로 동기화할 게스트 진행 데이터가 없습니다."
            });
            return true;
        }

        return false;
    }
}
