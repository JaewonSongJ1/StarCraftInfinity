using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace ScxTool;

// The silent briefing sound and wav lengths (T067: split from MissionSpecBuilder.cs).
public static partial class MissionSpecBuilder
{
    /// <summary>The briefing's short silence for the second half of a split line (T056), embedded in the map.</summary>
    public const string SilenceMpqPath = @"staredit\wav\sci_silence.wav";
    public const uint SilenceMs = 100, BeepMs = 400;

    /// <summary>100 ms of silence: 8-bit mono PCM at 11025 Hz.</summary>
    public static byte[] SilenceWav()
    {
        const int rate = 11025, n = rate * (int)SilenceMs / 1000;
        var ms = new MemoryStream();
        var w = new BinaryWriter(ms);
        w.Write("RIFF"u8.ToArray()); w.Write(36 + n); w.Write("WAVE"u8.ToArray());
        w.Write("fmt "u8.ToArray()); w.Write(16); w.Write((short)1); w.Write((short)1); w.Write(rate); w.Write(rate); w.Write((short)1); w.Write((short)8);
        w.Write("data"u8.ToArray()); w.Write(n);
        for (int i = 0; i < n; i++) w.Write((byte)0x80);
        w.Flush();
        return ms.ToArray();
    }

    /// <summary>A PCM wav's length in ms from its header, or null when it cannot be read.</summary>
    public static uint? WavMs(byte[] wav)
    {
        if (wav.Length < 44 || wav[0] != 'R' || wav[8] != 'W') return null;
        int byteRate = 0;
        for (int p = 12; p + 8 <= wav.Length;)
        {
            string id = System.Text.Encoding.ASCII.GetString(wav, p, 4);
            int size = BitConverter.ToInt32(wav, p + 4);
            if (size < 0) return null;
            if (id == "fmt " && p + 20 <= wav.Length) byteRate = BitConverter.ToInt32(wav, p + 16);
            else if (id == "data") return byteRate > 0 ? (uint)((long)Math.Min(size, wav.Length - p - 8) * 1000 / byteRate) : null;
            p += 8 + size + (size & 1);
        }
        return null;
    }
}
