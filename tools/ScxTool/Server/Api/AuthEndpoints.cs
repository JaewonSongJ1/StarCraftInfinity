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

        // T167: /api/auth/sync-guest (a guest's local progress copied to the account) is gone with the page's syncGuestProgress (T168).

        return false;
    }
}
