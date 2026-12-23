using System.Buffers.Binary;
using System.Text;

namespace OrtakHesap.Api.Tests;

// Testler için yapısı geçerli en küçük resimler.
static class Images
{
    // Toplam boyu tam "size" bayt; seed içeriği değiştirir.
    public static byte[] Jpeg(int size = 40, byte seed = 0, ushort width = 10, ushort height = 10)
    {
        byte[] head = [0xFF, 0xD8, 0xFF, 0xC0, 0, 11, 8, (byte)(height >> 8), (byte)height, (byte)(width >> 8), (byte)width, 1, 1, 0x11, 0, 0xFF, 0xDA, 0, 8, 1, 1, 0, 0, 0x3F, 0];
        return [.. head, .. Enumerable.Repeat(seed, size - head.Length - 2), 0xFF, 0xD9];
    }

    public static byte[] Png(uint width = 10, uint height = 10) =>
        [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, .. Chunk("IHDR", [.. U32(width), .. U32(height), 8, 0, 0, 0, 0]), .. Chunk("IDAT", [1, 2, 3]), .. Chunk("IEND", [])];

    public static byte[] Webp(int width = 10, int height = 10)
    {
        byte[] body = [.. "WEBPVP8X"u8, 10, 0, 0, 0, 0, 0, 0, 0, (byte)(width - 1), (byte)(width - 1 >> 8), (byte)(width - 1 >> 16), (byte)(height - 1), (byte)(height - 1 >> 8), (byte)(height - 1 >> 16)];
        return [.. "RIFF"u8, (byte)body.Length, 0, 0, 0, .. body];
    }

    public static byte[] Heic(string major = "heic", string[]? compatible = null, uint width = 10, uint height = 10) =>
        [.. Ftyp(major, compatible ?? ["mif1", "heic"]), .. Box("meta", [0, 0, 0, 0, .. Box("ispe", [0, 0, 0, 0, .. U32(width), .. U32(height)])]), .. Box("mdat", [1, 2, 3])];

    static byte[] Ftyp(string major, string[] compatible) => Box("ftyp", [.. Encoding.ASCII.GetBytes(major), 0, 0, 0, 0, .. compatible.SelectMany(Encoding.ASCII.GetBytes)]);
    static byte[] Box(string name, byte[] body) => [.. U32((uint)body.Length + 8), .. Encoding.ASCII.GetBytes(name), .. body];
    static byte[] Chunk(string name, byte[] body) => [.. U32((uint)body.Length), .. Encoding.ASCII.GetBytes(name), .. body, 0, 0, 0, 0];
    static byte[] U32(uint v) { var b = new byte[4]; BinaryPrimitives.WriteUInt32BigEndian(b, v); return b; }
}
