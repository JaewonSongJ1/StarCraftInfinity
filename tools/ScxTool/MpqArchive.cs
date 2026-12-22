using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Text;

namespace ScxTool;

/// <summary>
/// Minimal, spec-compliant StarCraft MPQ v1 archive reader and writer.
/// Supports reading Uncompressed, ZLib (0x02), and PKWARE Implode (0x08 / MPQ_FILE_IMPLODE).
/// Supports writing clean StarCraft-compatible MPQ v1 archives (uncompressed or zlib).
/// </summary>
public class MpqArchive
{
    public const uint MPQ_FILE_IMPLODE       = 0x00000100;
    public const uint MPQ_FILE_COMPRESS      = 0x00000200;
    public const uint MPQ_FILE_ENCRYPTED     = 0x00010000;
    public const uint MPQ_FILE_FIX_KEY       = 0x00020000;
    public const uint MPQ_FILE_SINGLE_UNIT   = 0x01000000;
    public const uint MPQ_FILE_SECTOR_CRC    = 0x04000000;
    public const uint MPQ_FILE_EXISTS        = 0x80000000;

    private static readonly uint[] CryptTable = new uint[0x500];

    static MpqArchive()
    {
        uint seed = 0x00100001;
        for (uint index1 = 0; index1 < 0x100; index1++)
        {
            uint index2 = index1;
            for (int i = 0; i < 5; i++, index2 += 0x100)
            {
                seed = (seed * 125 + 3) % 0x2AAAAB;
                uint temp1 = (seed & 0xFFFF) << 0x10;
                seed = (seed * 125 + 3) % 0x2AAAAB;
                uint temp2 = seed & 0xFFFF;
                CryptTable[index2] = temp1 | temp2;
            }
        }
    }

    public static uint HashString(string text, uint hashType)
    {
        uint seed1 = 0x7FED7FED;
        uint seed2 = 0xEEEEEEEE;
        foreach (char raw in text)
        {
            uint ch = (byte)char.ToUpperInvariant(raw);
            seed1 = CryptTable[(hashType << 8) + ch] ^ (seed1 + seed2);
            seed2 = ch + seed1 + seed2 + (seed2 << 5) + 3;
        }
        return seed1;
    }

    public static void DecryptBlock(byte[] data, int offset, int byteLen, uint key)
    {
        uint seed = 0xEEEEEEEE;
        int dwords = byteLen / 4;
        for (int i = 0; i < dwords; i++)
        {
            seed += CryptTable[0x400 + (key & 0xFF)];
            uint ch = BitConverter.ToUInt32(data, offset + i * 4) ^ (key + seed);
            key = ((~key << 0x15) + 0x11111111) | (key >> 0x0B);
            seed = ch + seed + (seed << 5) + 3;
            BitConverter.GetBytes(ch).CopyTo(data, offset + i * 4);
        }
    }

    public static void EncryptBlock(byte[] data, int offset, int byteLen, uint key)
    {
        uint seed = 0xEEEEEEEE;
        int dwords = byteLen / 4;
        for (int i = 0; i < dwords; i++)
        {
            seed += CryptTable[0x400 + (key & 0xFF)];
            uint ch = BitConverter.ToUInt32(data, offset + i * 4);
            uint enc = ch ^ (key + seed);
            key = ((~key << 0x15) + 0x11111111) | (key >> 0x0B);
            seed = ch + seed + (seed << 5) + 3;
            BitConverter.GetBytes(enc).CopyTo(data, offset + i * 4);
        }
    }

    private struct HashEntry
    {
        public uint Name1;
        public uint Name2;
        public ushort Locale;
        public ushort Platform;
        public uint BlockIndex;
    }

    private struct BlockEntry
    {
        public uint FilePos;
        public uint CompressedSize;
        public uint FileSize;
        public uint Flags;
    }

    private readonly byte[] _raw;
    private readonly int _headerOffset;
    private readonly int _sectorSize;
    private readonly HashEntry[] _hashTable;
    private readonly BlockEntry[] _blockTable;

    private MpqArchive(byte[] raw, int headerOffset, int sectorSize, HashEntry[] hashTable, BlockEntry[] blockTable)
    {
        _raw = raw;
        _headerOffset = headerOffset;
        _sectorSize = sectorSize;
        _hashTable = hashTable;
        _blockTable = blockTable;
    }

    public static MpqArchive Open(string path)
    {
        byte[] raw = File.ReadAllBytes(path);
        int headerOffset = -1;
        for (int off = 0; off + 32 <= raw.Length; off += 0x200)
        {
            if (raw[off] == 'M' && raw[off + 1] == 'P' && raw[off + 2] == 'Q' && raw[off + 3] == 0x1A)
            {
                headerOffset = off;
                break;
            }
        }
        if (headerOffset < 0)
            throw new InvalidDataException("Not a valid MPQ archive (MPQ\\x1A header not found).");

        uint headerSize = BitConverter.ToUInt32(raw, headerOffset + 4);
        ushort blockSizeShift = BitConverter.ToUInt16(raw, headerOffset + 14);
        int sectorSize = 512 << blockSizeShift;
        uint hashTableOffset = BitConverter.ToUInt32(raw, headerOffset + 16);
        uint blockTableOffset = BitConverter.ToUInt32(raw, headerOffset + 20);
        uint hashTableCount = BitConverter.ToUInt32(raw, headerOffset + 24);
        uint blockTableCount = BitConverter.ToUInt32(raw, headerOffset + 28);

        int htBytesLen = (int)(hashTableCount * 16);
        byte[] htBytes = new byte[htBytesLen];
        Array.Copy(raw, headerOffset + hashTableOffset, htBytes, 0, Math.Min(htBytesLen, raw.Length - (int)(headerOffset + hashTableOffset)));
        DecryptBlock(htBytes, 0, htBytesLen, HashString("(hash table)", 3));

        var hashTable = new HashEntry[hashTableCount];
        for (int i = 0; i < hashTableCount; i++)
        {
            int o = i * 16;
            hashTable[i] = new HashEntry
            {
                Name1 = BitConverter.ToUInt32(htBytes, o),
                Name2 = BitConverter.ToUInt32(htBytes, o + 4),
                Locale = BitConverter.ToUInt16(htBytes, o + 8),
                Platform = BitConverter.ToUInt16(htBytes, o + 10),
                BlockIndex = BitConverter.ToUInt32(htBytes, o + 12)
            };
        }

        int btBytesLen = (int)(blockTableCount * 16);
        byte[] btBytes = new byte[btBytesLen];
        int btAvail = Math.Min(btBytesLen, raw.Length - (int)(headerOffset + blockTableOffset));
        Array.Copy(raw, headerOffset + blockTableOffset, btBytes, 0, btAvail);
        DecryptBlock(btBytes, 0, btBytesLen, HashString("(block table)", 3));

        var blockTable = new BlockEntry[blockTableCount];
        for (int i = 0; i < blockTableCount; i++)
        {
            int o = i * 16;
            blockTable[i] = new BlockEntry
            {
                FilePos = BitConverter.ToUInt32(btBytes, o),
                CompressedSize = BitConverter.ToUInt32(btBytes, o + 4),
                FileSize = BitConverter.ToUInt32(btBytes, o + 8),
                Flags = BitConverter.ToUInt32(btBytes, o + 12)
            };
        }

        return new MpqArchive(raw, headerOffset, sectorSize, hashTable, blockTable);
    }

    public bool HasFile(string fileName) => FindBlockIndex(fileName) >= 0;

    private int FindBlockIndex(string fileName)
    {
        uint mask = (uint)(_hashTable.Length - 1);
        uint start = HashString(fileName, 0) & mask;
        uint name1 = HashString(fileName, 1);
        uint name2 = HashString(fileName, 2);

        uint idx = start;
        do
        {
            var e = _hashTable[idx];
            if (e.BlockIndex == 0xFFFFFFFF) return -1;
            if (e.Name1 == name1 && e.Name2 == name2 && e.BlockIndex < _blockTable.Length)
                return (int)e.BlockIndex;
            idx = (idx + 1) & mask;
        } while (idx != start);

        return -1;
    }

    public string GetFileInfo(string fileName)
    {
        int bi = FindBlockIndex(fileName);
        if (bi < 0) return $"{fileName}: NOT FOUND";
        var b = _blockTable[bi];
        return $"{fileName}: block={bi} pos={b.FilePos} comp={b.CompressedSize} size={b.FileSize} flags=0x{b.Flags:X8}";
    }

    public byte[] ReadFile(string fileName)
    {
        int bi = FindBlockIndex(fileName);
        if (bi < 0) throw new FileNotFoundException($"File '{fileName}' not found in MPQ archive.");
        var blk = _blockTable[bi];

        if ((blk.Flags & MPQ_FILE_EXISTS) == 0)
            throw new InvalidDataException($"File '{fileName}' does not have EXISTS flag.");

        int dataStart = _headerOffset + (int)blk.FilePos;
        uint fileKey = 0;
        if ((blk.Flags & MPQ_FILE_ENCRYPTED) != 0)
        {
            string baseName = fileName;
            int slash = Math.Max(fileName.LastIndexOf('\\'), fileName.LastIndexOf('/'));
            if (slash >= 0) baseName = fileName[(slash + 1)..];
            fileKey = HashString(baseName, 3);
            if ((blk.Flags & MPQ_FILE_FIX_KEY) != 0)
                fileKey = (fileKey + blk.FilePos) ^ blk.FileSize;
        }

        bool compressed = (blk.Flags & (MPQ_FILE_COMPRESS | MPQ_FILE_IMPLODE)) != 0;
        bool singleUnit = (blk.Flags & MPQ_FILE_SINGLE_UNIT) != 0;

        if (!compressed)
        {
            byte[] buf = new byte[blk.FileSize];
            Array.Copy(_raw, dataStart, buf, 0, (int)blk.FileSize);
            if ((blk.Flags & MPQ_FILE_ENCRYPTED) != 0)
            {
                if (singleUnit)
                {
                    DecryptBlock(buf, 0, buf.Length, fileKey);
                }
                else
                {
                    int numSectors = (int)((blk.FileSize + _sectorSize - 1) / _sectorSize);
                    for (int s = 0; s < numSectors; s++)
                    {
                        int off = s * _sectorSize;
                        int len = Math.Min(_sectorSize, buf.Length - off);
                        DecryptBlock(buf, off, len, fileKey + (uint)s);
                    }
                }
            }
            return buf;
        }

        if (singleUnit)
        {
            byte[] comp = new byte[blk.CompressedSize];
            Array.Copy(_raw, dataStart, comp, 0, (int)blk.CompressedSize);
            if ((blk.Flags & MPQ_FILE_ENCRYPTED) != 0)
                DecryptBlock(comp, 0, comp.Length, fileKey);
            return DecompressSector(comp, blk.Flags, (int)blk.FileSize);
        }

        // Sector-based compressed file
        int sectorCount = (int)((blk.FileSize + _sectorSize - 1) / _sectorSize);
        bool hasCrc = (blk.Flags & MPQ_FILE_SECTOR_CRC) != 0;
        int offsetCount = sectorCount + 1 + (hasCrc ? 1 : 0);
        byte[] offsetTableBytes = new byte[offsetCount * 4];
        Array.Copy(_raw, dataStart, offsetTableBytes, 0, offsetTableBytes.Length);
        if ((blk.Flags & MPQ_FILE_ENCRYPTED) != 0)
            DecryptBlock(offsetTableBytes, 0, offsetTableBytes.Length, fileKey - 1);

        uint[] offsets = new uint[offsetCount];
        for (int i = 0; i < offsetCount; i++)
            offsets[i] = BitConverter.ToUInt32(offsetTableBytes, i * 4);

        using var ms = new MemoryStream((int)blk.FileSize);
        for (int s = 0; s < sectorCount; s++)
        {
            uint sStart = offsets[s];
            uint sEnd = offsets[s + 1];
            int compLen = (int)(sEnd - sStart);
            int expectedLen = Math.Min(_sectorSize, (int)blk.FileSize - s * _sectorSize);

            byte[] sector = new byte[compLen];
            Array.Copy(_raw, dataStart + (int)sStart, sector, 0, compLen);
            if ((blk.Flags & MPQ_FILE_ENCRYPTED) != 0)
                DecryptBlock(sector, 0, sector.Length, fileKey + (uint)s);

            if (compLen == expectedLen)
            {
                ms.Write(sector, 0, sector.Length);
            }
            else
            {
                byte[] dec = DecompressSector(sector, blk.Flags, expectedLen);
                ms.Write(dec, 0, dec.Length);
            }
        }
        return ms.ToArray();
    }

    private static byte[] DecompressSector(byte[] sector, uint flags, int expectedLen)
    {
        if ((flags & MPQ_FILE_IMPLODE) != 0)
            return PkwareExplode.Decompress(sector, 0, sector.Length, expectedLen);

        byte compMask = sector[0];
        if (compMask == 0x02) // ZLib
        {
            using var input = new MemoryStream(sector, 1, sector.Length - 1);
            using var z = new ZLibStream(input, CompressionMode.Decompress);
            using var outMs = new MemoryStream(expectedLen);
            z.CopyTo(outMs);
            return outMs.ToArray();
        }
        if (compMask == 0x08) // PKWARE DCL
        {
            return PkwareExplode.Decompress(sector, 1, sector.Length - 1, expectedLen);
        }
        throw new NotSupportedException($"Unsupported MPQ compression mask: 0x{compMask:X2}");
    }

    /// <summary>
    /// Writes a brand-new, clean StarCraft-compatible MPQ v1 archive.
    /// Using uncompressed files ensures 100% compatibility with both Classic 1.16.1 and Remastered!
    /// (Optional: zlib compression works in Remastered & SCMDraft 2, uncompressed works everywhere.)
    /// </summary>
    public static byte[] WriteArchiveToBytes(Dictionary<string, byte[]> files, bool compressZlib = false)
    {
        // Include (listfile) automatically
        var allFiles = new Dictionary<string, byte[]>(files, StringComparer.OrdinalIgnoreCase);
        if (!allFiles.ContainsKey("(listfile)"))
        {
            var sb = new StringBuilder();
            foreach (var name in allFiles.Keys)
                sb.Append(name).Append("\r\n");
            allFiles["(listfile)"] = Encoding.ASCII.GetBytes(sb.ToString());
        }

        const ushort blockSizeShift = 3; // 4096-byte sectors (standard SC1)
        const int sectorSize = 512 << blockSizeShift;
        const int headerSize = 32;

        // Hash table size: power of 2 >= 16 (and >= 2 * fileCount)
        uint hashTableCount = 16;
        while (hashTableCount < (uint)allFiles.Count * 2) hashTableCount <<= 1;

        var hashTable = new HashEntry[hashTableCount];
        for (int i = 0; i < hashTableCount; i++)
        {
            hashTable[i] = new HashEntry
            {
                Name1 = 0xFFFFFFFF,
                Name2 = 0xFFFFFFFF,
                Locale = 0xFFFF,
                Platform = 0xFFFF,
                BlockIndex = 0xFFFFFFFF
            };
        }

        var blockList = new List<BlockEntry>();
        using var dataStream = new MemoryStream();
        uint currentPos = headerSize;

        foreach (var kv in allFiles)
        {
            string name = kv.Key;
            byte[] rawData = kv.Value;
            uint blockIndex = (uint)blockList.Count;

            byte[] storedBytes;
            uint flags;

            if (!compressZlib || rawData.Length == 0)
            {
                storedBytes = rawData;
                flags = MPQ_FILE_EXISTS;
            }
            else
            {
                // Sector-based ZLib compression
                int numSectors = (rawData.Length + sectorSize - 1) / sectorSize;
                uint[] sectorOffsets = new uint[numSectors + 1];
                using var sectorData = new MemoryStream();
                uint tableBytesLen = (uint)((numSectors + 1) * 4);
                uint cursor = tableBytesLen;

                for (int s = 0; s < numSectors; s++)
                {
                    sectorOffsets[s] = cursor;
                    int off = s * sectorSize;
                    int len = Math.Min(sectorSize, rawData.Length - off);

                    using var compMs = new MemoryStream();
                    compMs.WriteByte(0x02); // ZLib marker
                    using (var z = new ZLibStream(compMs, CompressionLevel.Optimal, leaveOpen: true))
                        z.Write(rawData, off, len);

                    byte[] compArr = compMs.ToArray();
                    if (compArr.Length < len)
                    {
                        sectorData.Write(compArr, 0, compArr.Length);
                        cursor += (uint)compArr.Length;
                    }
                    else
                    {
                        // Store sector uncompressed when compressed isn't smaller
                        sectorData.Write(rawData, off, len);
                        cursor += (uint)len;
                    }
                }
                sectorOffsets[numSectors] = cursor;

                using var fullFile = new MemoryStream();
                foreach (uint so in sectorOffsets)
                    fullFile.Write(BitConverter.GetBytes(so), 0, 4);
                sectorData.Position = 0;
                sectorData.CopyTo(fullFile);

                storedBytes = fullFile.ToArray();
                flags = MPQ_FILE_EXISTS | MPQ_FILE_COMPRESS;
            }

            dataStream.Write(storedBytes, 0, storedBytes.Length);
            blockList.Add(new BlockEntry
            {
                FilePos = currentPos,
                CompressedSize = (uint)storedBytes.Length,
                FileSize = (uint)rawData.Length,
                Flags = flags
            });
            currentPos += (uint)storedBytes.Length;

            // Insert into hash table
            uint mask = hashTableCount - 1;
            uint slot = HashString(name, 0) & mask;
            while (hashTable[slot].BlockIndex != 0xFFFFFFFF)
                slot = (slot + 1) & mask;

            hashTable[slot] = new HashEntry
            {
                Name1 = HashString(name, 1),
                Name2 = HashString(name, 2),
                Locale = 0,
                Platform = 0,
                BlockIndex = blockIndex
            };
        }

        uint hashTableOffset = currentPos;
        byte[] htBytes = new byte[hashTableCount * 16];
        for (int i = 0; i < hashTableCount; i++)
        {
            int o = i * 16;
            BitConverter.GetBytes(hashTable[i].Name1).CopyTo(htBytes, o);
            BitConverter.GetBytes(hashTable[i].Name2).CopyTo(htBytes, o + 4);
            BitConverter.GetBytes(hashTable[i].Locale).CopyTo(htBytes, o + 8);
            BitConverter.GetBytes(hashTable[i].Platform).CopyTo(htBytes, o + 10);
            BitConverter.GetBytes(hashTable[i].BlockIndex).CopyTo(htBytes, o + 12);
        }
        EncryptBlock(htBytes, 0, htBytes.Length, HashString("(hash table)", 3));

        uint blockTableOffset = hashTableOffset + (uint)htBytes.Length;
        byte[] btBytes = new byte[blockList.Count * 16];
        for (int i = 0; i < blockList.Count; i++)
        {
            int o = i * 16;
            BitConverter.GetBytes(blockList[i].FilePos).CopyTo(btBytes, o);
            BitConverter.GetBytes(blockList[i].CompressedSize).CopyTo(btBytes, o + 4);
            BitConverter.GetBytes(blockList[i].FileSize).CopyTo(btBytes, o + 8);
            BitConverter.GetBytes(blockList[i].Flags).CopyTo(btBytes, o + 12);
        }
        EncryptBlock(btBytes, 0, btBytes.Length, HashString("(block table)", 3));

        uint archiveSize = blockTableOffset + (uint)btBytes.Length;

        using var outMs = new MemoryStream((int)archiveSize);
        using (var bw = new BinaryWriter(outMs, Encoding.UTF8, leaveOpen: true))
        {
            bw.Write(new byte[] { (byte)'M', (byte)'P', (byte)'Q', 0x1A });
            bw.Write((uint)headerSize);
            bw.Write(archiveSize);
            bw.Write((ushort)0); // format version 0 (MPQ v1)
            bw.Write(blockSizeShift);
            bw.Write(hashTableOffset);
            bw.Write(blockTableOffset);
            bw.Write(hashTableCount);
            bw.Write((uint)blockList.Count);
            bw.Write(dataStream.ToArray());
            bw.Write(htBytes);
            bw.Write(btBytes);
        }
        return outMs.ToArray();
    }

    public static void WriteArchive(string outputPath, Dictionary<string, byte[]> files, bool compressZlib = false)
    {
        byte[] bytes = WriteArchiveToBytes(files, compressZlib);
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(outputPath))!);
        File.WriteAllBytes(outputPath, bytes);
    }
}
