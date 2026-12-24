using System.Text.Json;
using System.Text.Json.Serialization;

namespace OrtakHesap.Api;

// PostgreSQL metinde sıfır karakterini (\0) saklayamaz: gövdede gelirse 500 yerine 400 dönsün.
public class RequestText : JsonConverter<string>
{
    public override string? Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options)
    {
        var text = reader.GetString();
        return text?.Contains('\0') == true ? throw new JsonException("Geçersiz karakter") : text;
    }

    public override void Write(Utf8JsonWriter writer, string value, JsonSerializerOptions options) => writer.WriteStringValue(value);
}
