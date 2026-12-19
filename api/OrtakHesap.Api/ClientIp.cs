using System.Net;
using System.Net.Sockets;

namespace OrtakHesap.Api;

public static class ClientIp
{
    // Deneme sınırının anahtarı. IPv6'da tek bağlantıya 2^64 adres (/64) verilir; adres değiştirerek sınır aşılmasın.
    public static string Key(IPAddress? ip)
    {
        if (ip is null) return "?";
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        return ip.AddressFamily == AddressFamily.InterNetworkV6 ? Convert.ToHexString(ip.GetAddressBytes().AsSpan(0, 8)) : ip.ToString();
    }
}
