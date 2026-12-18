# Ortak Hesap: tek servis. Web uygulaması wwwroot'tan, API /api altından aynı adreste sunulur.
# Gerekli ortam değişkenleri: README, "Yayına alma".

# 1) Web uygulaması (Expo web, statik dosyalar)
FROM node:22-alpine AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx expo export -p web

# 2) API
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY api/OrtakHesap.Api/OrtakHesap.Api.csproj api/OrtakHesap.Api/
RUN dotnet restore api/OrtakHesap.Api/OrtakHesap.Api.csproj
COPY api/OrtakHesap.Api/ api/OrtakHesap.Api/
RUN dotnet publish api/OrtakHesap.Api/OrtakHesap.Api.csproj -c Release -o /out --no-restore

# 3) Çalışan imaj: yalnız çalışma zamanı, root olmayan kullanıcı
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=api /out .
COPY --from=web /src/dist ./wwwroot
# Barındırma servisinin ters proxy'si: gerçek kullanıcı IP'si (deneme sınırı) ve https bilgisi başlıklardan okunur.
ENV ASPNETCORE_FORWARDEDHEADERS_ENABLED=true
USER app
EXPOSE 8080
ENTRYPOINT ["dotnet", "OrtakHesap.Api.dll"]
