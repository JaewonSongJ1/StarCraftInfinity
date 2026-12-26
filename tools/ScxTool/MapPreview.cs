using System;
using System.IO;

namespace ScxTool;

/// <summary>
/// Text picture of a map or a built mission, one character per 2x2 tiles: S start, s the neutral player's start mark
/// (T199), m minerals, g geyser, # mineral wall, . anything else. For checking start spots and resources without StarCraft (`ScxTool preview-base-map file.scx`).
/// </summary>
public static class MapPreview
{
    public static string Render(string scxPath)
    {
        var doc = ChkDocument.Parse(MpqArchive.Open(scxPath).ReadFile(@"staredit\scenario.chk"));
        byte[]? dim = doc.GetSectionData("DIM ");
        int w = dim != null ? BitConverter.ToUInt16(dim, 0) : 128, h = dim != null ? BitConverter.ToUInt16(dim, 2) : 128;
        var grid = new char[h / 2, w / 2];
        for (int y = 0; y < h / 2; y++)
            for (int x = 0; x < w / 2; x++) grid[y, x] = '.';
        int Rank(char c) => c switch { 'S' => 5, 's' => 4, 'g' => 3, 'm' => 2, '#' => 1, _ => 0 };
        foreach (var u in ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>()))
        {
            char ch = u.UnitId switch
            {
                214 => u.Owner < 8 ? 'S' : 's',
                188 => 'g',
                176 or 177 or 178 => u.ResourceAmount <= 64 ? '#' : 'm',
                _ => '?'
            };
            int gx = Math.Clamp(u.X / 64, 0, w / 2 - 1), gy = Math.Clamp(u.Y / 64, 0, h / 2 - 1);
            if (Rank(ch) >= Rank(grid[gy, gx])) grid[gy, gx] = ch;
        }
        var sb = new System.Text.StringBuilder();
        sb.AppendLine($"{Path.GetFileName(scxPath)} ({w}x{h}, 1 char = 2x2 tiles)");
        for (int y = 0; y < h / 2; y++)
        {
            for (int x = 0; x < w / 2; x++) sb.Append(grid[y, x]);
            sb.AppendLine();
        }
        return sb.ToString();
    }
}
