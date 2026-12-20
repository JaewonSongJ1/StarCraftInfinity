using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Text;

namespace ScxTool;

/// <summary>
/// Pure-C# PKWARE Data Compression Library (DCL) "explode" decompressor.
/// Ported from Mark Adler's public-domain blast.c specification.
/// Used to read StarCraft .scx/.scm MPQ sectors compressed with PKWARE Implode (0x08 / MPQ_FILE_IMPLODE).
/// </summary>
public static class PkwareExplode
{
    private const int MAXBITS = 13;
    private const int MAXWIN = 4096;

    private struct Huffman
    {
        public short[] Count;
        public short[] Symbol;
    }

    private static readonly Huffman LitCode;
    private static readonly Huffman LenCode;
    private static readonly Huffman DistCode;

    private static readonly short[] BaseLen = { 3, 2, 4, 5, 6, 7, 8, 9, 10, 12, 16, 24, 40, 72, 136, 264 };
    private static readonly short[] ExtraLen = { 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8 };

    static PkwareExplode()
    {
        byte[] litlen = {
            11, 124, 8, 7, 28, 7, 188, 13, 76, 4, 10, 8, 12, 10, 12, 10, 8, 23, 8,
            9, 7, 6, 7, 8, 7, 6, 55, 8, 23, 24, 12, 11, 7, 9, 11, 12, 6, 7, 22, 5,
            7, 24, 6, 11, 9, 6, 7, 22, 7, 11, 38, 7, 9, 8, 25, 11, 8, 11, 9, 12,
            8, 12, 5, 38, 5, 38, 5, 11, 7, 5, 6, 21, 6, 10, 53, 8, 7, 24, 10, 27,
            44, 253, 253, 253, 252, 252, 252, 13, 12, 45, 12, 45, 12, 61, 12, 45,
            44, 173
        };
        byte[] lenlen = { 2, 35, 36, 53, 38, 23 };
        byte[] distlen = { 2, 20, 53, 230, 247, 151, 248 };

        LitCode = BuildHuffman(litlen, 256);
        LenCode = BuildHuffman(lenlen, 16);
        DistCode = BuildHuffman(distlen, 64);
    }

    private static Huffman BuildHuffman(byte[] rep, int maxSym)
    {
        var h = new Huffman
        {
            Count = new short[MAXBITS + 1],
            Symbol = new short[maxSym]
        };

        short[] length = new short[256];
        int symbol = 0;
        for (int i = 0; i < rep.Length; i++)
        {
            int len = rep[i];
            int count = (len >> 4) + 1;
            len &= 15;
            for (int j = 0; j < count; j++)
                length[symbol++] = (short)len;
        }

        for (int i = 0; i < symbol; i++)
            h.Count[length[i]]++;

        short[] offs = new short[MAXBITS + 1];
        for (int len = 1; len < MAXBITS; len++)
            offs[len + 1] = (short)(offs[len] + h.Count[len]);

        for (int i = 0; i < symbol; i++)
            if (length[i] != 0)
                h.Symbol[offs[length[i]]++] = (short)i;

        return h;
    }

    public static byte[] Decompress(byte[] input, int offset, int length, int expectedSize)
    {
        int pos = offset;
        int end = offset + length;
        int bitBuf = 0;
        int bitCnt = 0;

        int Bits(int need)
        {
            int val = bitBuf;
            while (bitCnt < need)
            {
                if (pos >= end) throw new InvalidDataException("PKWARE explode: unexpected EOF");
                val |= input[pos++] << bitCnt;
                bitCnt += 8;
            }
            bitBuf = val >> need;
            bitCnt -= need;
            return val & ((1 << need) - 1);
        }

        int Decode(Huffman h)
        {
            int len = 1;
            int code = 0;
            int first = 0;
            int index = 0;
            while (true)
            {
                int bit = Bits(1) ^ 1; // PKWARE stores inverted bits
                code |= bit;
                int count = h.Count[len];
                if (code - count < first)
                    return h.Symbol[index + (code - first)];
                index += count;
                first += count;
                first <<= 1;
                code <<= 1;
                len++;
                if (len > MAXBITS)
                    throw new InvalidDataException("PKWARE explode: invalid Huffman code");
            }
        }

        int lit = Bits(8);
        if (lit > 1) throw new InvalidDataException($"PKWARE explode: invalid literal flag {lit}");
        int dict = Bits(8);
        if (dict < 4 || dict > 6) throw new InvalidDataException($"PKWARE explode: invalid dict size {dict}");

        var output = new List<byte>(expectedSize > 0 ? expectedSize : 4096);
        byte[] win = new byte[MAXWIN];
        int winPos = 0;

        void Emit(byte b)
        {
            output.Add(b);
            win[winPos] = b;
            winPos = (winPos + 1) & (MAXWIN - 1);
        }

        while (true)
        {
            if (Bits(1) != 0)
            {
                int sym = Decode(LenCode);
                int copyLen = BaseLen[sym] + Bits(ExtraLen[sym]);
                if (copyLen == 519) break; // End of stream

                int extraDist = (copyLen == 2) ? 2 : dict;
                int dist = (Decode(DistCode) << extraDist) + Bits(extraDist) + 1;

                int src = (winPos - dist) & (MAXWIN - 1);
                for (int i = 0; i < copyLen; i++)
                {
                    Emit(win[src]);
                    src = (src + 1) & (MAXWIN - 1);
                }
            }
            else
            {
                int sym = (lit != 0) ? Decode(LitCode) : Bits(8);
                Emit((byte)sym);
            }
        }

        return output.ToArray();
    }
}
