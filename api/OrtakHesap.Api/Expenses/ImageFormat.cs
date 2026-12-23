using static System.Buffers.Binary.BinaryPrimitives;

namespace OrtakHesap.Api;

// Fiş gerçekten resim mi: tür ilk baytlardan, sonra dosyanın yapısı baştan sona yürünür. Yarım, boyutsuz ya da aşırı büyük resim reddedilir.
// shortcut: pikseller çözülmez, sıkıştırılmış verinin içi bozuk olabilir; resmi sunucu işlemeye başlarsa gerçek bir çözücü gerekir.
public static class ImageFormat
{
    // Küçük dosyanın içinde dev resim, açan üyenin telefonunu kilitler. 50 MP telefon fotoğrafı geçer.
    const long MaxPixels = 64_000_000;

    // Yalnız durağan HEIC. MP4, MOV ve AVIF de "ftyp" ile başlar; ayıran, dosyanın bildirdiği markadır.
    // mif1 (genel resim kabı) tek başına yetmez: AVIF de onu yazar.
    static readonly string[] heicBrands = ["heic", "heix", "heim", "heis"];

    public static string? TypeOf(ReadOnlySpan<byte> b)
    {
        var (type, w, h) = b switch
        {
            [0xFF, 0xD8, 0xFF, ..] => ("image/jpeg", Jpeg(b)),
            [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ..] => ("image/png", Png(b)),
            _ when Is(b, 0, "RIFF"u8) && Is(b, 8, "WEBP"u8) => ("image/webp", Webp(b)),
            _ when Is(b, 4, "ftyp"u8) && IsHeic(b) => ("image/heic", Heic(b)),
            _ => ("", (0L, 0L)),
        } is var (t, (x, y)) ? (t, x, y) : default;
        return w > 0 && h > 0 && w <= MaxPixels && h <= MaxPixels && w * h <= MaxPixels ? type : null;
    }

    static bool Is(ReadOnlySpan<byte> b, int at, ReadOnlySpan<byte> text) => b.Length >= at + text.Length && b.Slice(at, text.Length).SequenceEqual(text);

    static (long, long) Jpeg(ReadOnlySpan<byte> b)
    {
        (long, long) size = default;
        for (var i = 2; i + 4 <= b.Length;)
        {
            if (b[i] != 0xFF) return default;
            var marker = b[i + 1];
            if (marker == 0xFF) { i++; continue; } // dolgu
            var length = ReadUInt16BigEndian(b[(i + 2)..]);
            if (length < 2 || i + 2 + length > b.Length) return default;
            // SOF: boyut burada. C4, C8 ve CC aynı aralıkta ama başka bölümler.
            if (marker is >= 0xC0 and <= 0xCF and not (0xC4 or 0xC8 or 0xCC) && length >= 7) size = (ReadUInt16BigEndian(b[(i + 7)..]), ReadUInt16BigEndian(b[(i + 5)..]));
            i += 2 + length;
            if (marker == 0xDA) return b[i..].LastIndexOf([(byte)0xFF, (byte)0xD9]) >= 0 ? size : default; // resim verisi bitiş işaretine kadar gelmiş
        }
        return default;
    }

    static (long, long) Png(ReadOnlySpan<byte> b)
    {
        if (b.Length < 33 || !Is(b, 12, "IHDR"u8)) return default;
        var data = false;
        for (long i = 8; i + 12 <= b.Length; i += 12 + ReadUInt32BigEndian(b[(int)i..]))
        {
            if (Is(b, (int)i + 4, "IDAT"u8)) data = true;
            if (Is(b, (int)i + 4, "IEND"u8)) return data ? (ReadUInt32BigEndian(b[16..]), ReadUInt32BigEndian(b[20..])) : default;
        }
        return default;
    }

    static (long, long) Webp(ReadOnlySpan<byte> b)
    {
        if (b.Length < 30 || ReadUInt32LittleEndian(b[4..]) + 8L > b.Length) return default;
        if (Is(b, 12, "VP8X"u8)) return (1 + b[24] + (b[25] << 8) + (b[26] << 16), 1 + b[27] + (b[28] << 8) + (b[29] << 16));
        if (Is(b, 12, "VP8L"u8) && b[20] == 0x2F) { var bits = ReadUInt32LittleEndian(b[21..]); return (1 + (bits & 0x3FFF), 1 + (bits >> 14 & 0x3FFF)); }
        return Is(b, 12, "VP8 "u8) && Is(b, 23, [0x9D, 0x01, 0x2A]) ? (ReadUInt16LittleEndian(b[26..]) & 0x3FFF, ReadUInt16LittleEndian(b[28..]) & 0x3FFF) : default;
    }

    // ftyp kutusu: 4 bayt boy, "ftyp", ana marka, 4 bayt sürüm, sonra uyumlu markalar.
    static bool IsHeic(ReadOnlySpan<byte> b)
    {
        if (b.Length < 12) return false;
        if (Listed(b[8..12])) return true;
        if (!Is(b, 8, "mif1"u8)) return false; // ana marka başka bir biçim (video, AVIF)
        var end = (int)Math.Min(ReadUInt32BigEndian(b), (uint)b.Length);
        for (var i = 16; i + 4 <= end; i += 4) if (Listed(b.Slice(i, 4))) return true;
        return false;

        static bool Listed(ReadOnlySpan<byte> brand) => heicBrands.Contains(System.Text.Encoding.ASCII.GetString(brand));
    }

    // Kutular dosyanın sonuna tam oturmalı; boyut "meta" kutusundaki ispe'de (parçalı resimde en büyüğü bütünün boyutudur).
    static (long, long) Heic(ReadOnlySpan<byte> b)
    {
        (long W, long H) size = default;
        var data = false; // resmin kendisi mdat'ta ya da küçükse meta içindeki idat'ta
        for (long i = 0; i < b.Length;)
        {
            if (i + 8 > b.Length) return default;
            long length = ReadUInt32BigEndian(b[(int)i..]);
            if (length == 0) length = b.Length - i; // sona kadar
            if (length == 1) length = i + 16 <= b.Length ? (long)Math.Min(ReadUInt64BigEndian(b[(int)(i + 8)..]), long.MaxValue / 2) : 0;
            if (length < 8 || i + length > b.Length) return default;
            if (Is(b, (int)i + 4, "mdat"u8)) data = true;
            if (Is(b, (int)i + 4, "meta"u8))
            {
                if (b.Slice((int)i, (int)length).IndexOf("idat"u8) >= 0) data = true;
                for (var meta = b.Slice((int)i + 8, (int)length - 8); meta.IndexOf("ispe"u8) is >= 0 and var at && at + 16 <= meta.Length; meta = meta[(at + 16)..])
                {
                    var (w, h) = ((long)ReadUInt32BigEndian(meta[(at + 8)..]), (long)ReadUInt32BigEndian(meta[(at + 12)..]));
                    if (w > size.W || h > size.H) size = (Math.Max(w, size.W), Math.Max(h, size.H));
                }
            }
            i += length;
        }
        return data ? size : default;
    }
}
