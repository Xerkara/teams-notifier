# teams-notifier

Microsoft Teams sınıflarına (ekiplerine) yeni dosya yüklendiğinde telefona Telegram ya da
[ntfy](https://ntfy.sh) ile bildirim gönderen küçük bir Python aracı. Teams, sınıflara yüklenen dosyalar için bildirim vermiyor; bu araç
o boşluğu kapatıyor.

> **Kimler kullanabilir?** Proje **İYTE (İzmir Yüksek Teknoloji Enstitüsü) Microsoft 365 Education**
> hesabıyla geliştirildi ve orada test edildi. Aynı Teams/Microsoft 365 yapısını kullanan her okulda
> çalışması beklenir; çalışıp çalışmayacağını okulun izin politikası belirler (bkz.
> [İzinler](#izinler-ve-sınırlar)). Başka bir okulda denersen sonucu issue olarak paylaşabilirsin.

Python aracı **hiçbir yapay zekâ/LLM servisi kullanmaz**. Çalışır, birkaç saniyede biter, kapanır: yalnızca
Microsoft Graph ve ntfy'ye (ya da Telegram'a) HTTP istekleri yapar. Sürekli çalışan bir süreç veya sunucu yoktur.

## Durum

| Özellik | Durum |
|---|---|
| Yeni dosya bildirimi (ilk taramada bildirim yok, sonra yalnızca yeniler) | ✅ Çalışıyor |
| `status`, `test-notify`, `run --dry-run` | ✅ Çalışıyor |
| Günlük otomatik çalışma (Görev Zamanlayıcı) ve `run.bat` ile elle çalıştırma | ✅ Çalışıyor |
| Ödev hatırlatmaları, günlük özet | ⏸️ Yok: ödev izni (`EduAssignments.ReadBasic`) İYTE'de yönetici onayı istiyor |
| Gönderi (post) bildirimleri | ⏸️ Python aracında yok: kanal mesajı izni yönetici onayı istiyor. Bkz. [Kanal mesajları](#kanal-mesajları-telegram-ve-takvim) |
| Kanal mesajı özeti (Telegram) ve sınav/teslim tarihleri (Google Takvim) | 🧪 `apps_script/`, deneme aşamasında |
| Otomatik dosya indirme | 💡 Fikir aşamasında, varsayılan kapalı |

## Kurulum

Gereksinimler: Windows, Python 3.11+, telefonda [ntfy uygulaması](https://ntfy.sh/).

```powershell
git clone https://github.com/Xerkara/teams-notifier
cd teams-notifier
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
.\.venv\Scripts\python.exe -m teams_notifier setup
```

`setup` sırayla şunları yapar:

1. Tahmin edilemez uzun bir ntfy topic'i üretir ve config dosyasını yazar.
2. Topic'i gösterir; ntfy uygulamasında bu topic'e abone olursun.
3. Okul hesabınla *device code* ile giriş yaptırır (tarayıcıda kod girersin).
4. Deneme bildirimi gönderir.
5. Mevcut dosyaları "görüldü" diye kaydeder; bunlar için bildirim **gönderilmez**.

### Her gün otomatik çalıştırma

```powershell
.\scripts\install_task.ps1              # her gün 09:00
.\scripts\install_task.ps1 -Time 08:30  # saati değiştirmek için tekrar çalıştır
.\scripts\install_task.ps1 -Uninstall   # görevi kaldır
```

Görev Zamanlayıcı'ya yönetici hakkı olmadan, mevcut kullanıcı adına kurulur. Bilgisayar o saatte kapalıysa
açıldığında bir kez çalışır; ağ yoksa ağ gelene kadar bekler; konsol penceresi açmaz. Sonuçlar
`%LOCALAPPDATA%\teams-notifier\logs\` altındaki log dosyasına yazılır.

### Elle çalıştırma

`scripts\run.bat` dosyasına çift tıkla. Masaüstü kısayolu için dosyaya sağ tık → *Gönder* →
*Masaüstü (kısayol oluştur)*.

### Komutlar

| Komut | Ne yapar |
|---|---|
| `setup` | İlk kurulum |
| `login [--with-posts]` | Giriş / yeniden giriş |
| `run [--dry-run]` | Yeni dosyaları kontrol et ve bildir. `--dry-run` bildirim göndermez, durumu değiştirmez |
| `test-notify` | Deneme bildirimi |
| `status` | Oturum, takip edilen dersler, modül durumları |

## Kanal mesajları, Telegram ve takvim

Python aracı dosyaları izler; kanal mesajları ayrı bir yoldan gelir ve ikisi aynı Telegram sohbetinde buluşur:

```
Kanal mesajı ve yanıt → Power Automate → Google Drive → Apps Script (Gemini) → Telegram + Google Takvim
Yeni dosya            → teams-notifier (Python) ─────────────────────────────→ Telegram
```

> **Gizlilik:** Mesaj ve yanıt metinleri (izlenen gizli kanallardakiler ve diğer öğrencilerin yazdıkları
> dahil) Google Drive'a ve Gemini API'ye gider; gönderenin adı Gemini'ye gönderilmez. Gemini'nin ücretsiz
> katmanında içerik Google ürünlerini geliştirmek için kullanılabilir.

**1. Power Automate** (bütün kanallar için tek akış; premium gerekmez)

1. Tetikleyici: *Recurrence*, 15 dakikada bir.
2. *Oluştur* (Compose): izlenecek kanalların listesi. `ad` alanının ilk kelimesi ders kodudur.

   ```json
   [
     {"ad": "CENG101", "yol": "teams/<ekip kimliği>/channels/<kanal kimliği>"},
     {"ad": "CENG101 Proje", "yol": "teams/<ekip kimliği>/channels/<kanal kimliği>"}
   ]
   ```

3. *Her birine uygula*, giriş `@outputs('Oluştur')`. İçinde sırayla:
   - Microsoft Teams, *Microsoft Graph HTTP isteği gönder* (GET):
     `https://graph.microsoft.com/v1.0/@{items('Her_birine_uygula')?['yol']}/messages?$top=20&$expand=replies`
   - *Diziyi filtrele*, kaynak `@body('Microsoft_Graph_HTTP_isteği_gönder')?['value']`, yalnızca son 24
     saatte hareket görenler:

     ```
     @or(greaterOrEquals(coalesce(item()?['lastModifiedDateTime'],''),addHours(utcNow(),-24)),greaterOrEquals(coalesce(first(item()?['replies'])?['createdDateTime'],''),addHours(utcNow(),-24)),greaterOrEquals(coalesce(last(item()?['replies'])?['createdDateTime'],''),addHours(utcNow(),-24)))
     ```

   - *Koşul*: `@empty(body('Diziyi_filtrele'))` eşittir `@false`
   - Koşul doğruysa Google Drive, *Create file (V2)*
     - Folder: `/Teams Duyuru Kutusu`
     - File name: `KANAL__@{items('Her_birine_uygula')?['ad']}.json`
     - File content: `@{string(body('Diziyi_filtrele'))}`

Aynı mesajın iki kez bildirilmemesini Apps Script sağlar: her kanalda en son işlenen zamanı saklar.

**2. Apps Script**

1. [script.new](https://script.new) ile proje aç, [apps_script/Code.gs](apps_script/Code.gs) ve
   [apps_script/appsscript.json](apps_script/appsscript.json) içeriğini koy.
2. *Proje Ayarları → Komut dosyası özellikleri* bölümüne `TELEGRAM_TOKEN` (@BotFather) ve
   `GEMINI_API_KEY` ([AI Studio](https://aistudio.google.com/apikey)) ekle. Bunları koda yazma.
3. Bota Telegram'dan bir mesaj at, sonra `findChatId` işlevini çalıştır.
4. `setup` işlevini çalıştır: klasör her 5 dakikada bir kontrol edilir.

**3. Dosya bildirimlerini de Telegram'a al:** `config.toml` içinde `[telegram]` bölümünü doldurup
`enabled = true` yap, `test-notify` ile dene.

Yeni gönderiler, altlarına yazılan yanıtlar ve Ödevler uygulamasının kanala düşürdüğü kartlar yaklaşık 20
dakika içinde gelir; önemsiz yanıtlar sessiz bildirilir.

Sınırlar: Sonradan eklenen kanal listeye elle yazılmalıdır. Yapay zekâ tarihi yanlış okuyabilir; önemli
tarihleri Telegram'daki bağlantıdan doğrula.

## Ayarlar

Config ve veriler proje klasöründe değil, `%LOCALAPPDATA%\teams-notifier\` içinde durur
(`TEAMS_NOTIFIER_HOME` ortam değişkeniyle değiştirilebilir). Tüm seçenekler için
[config.example.toml](config.example.toml) dosyasına bak.

## Güvenlik

- **ntfy topic'i bir paroladır.** ntfy.sh'de topic'e abone olan herkes mesajları okuyabilir; bu yüzden
  topic rastgele ve uzun üretilir. Kimseyle paylaşma, bu repoya ekleme.
- Telegram kullanılıyorsa bot anahtarı `config.toml` içinde **açık metin** durur; bu dosyayı paylaşma.
- Oturum (yenileme) token'ı Windows DPAPI ile **şifreli** saklanır. Şifreleme kurulamazsa açık metne
  düşülmez, araç hata verir.
- Araç yalnızca **okuma** çağrıları yapar. Token yalnızca `graph.microsoft.com` adresine gönderilir.
- Loglara token ve delta bağlantıları yazılmaz.

## İzinler ve sınırlar

Araç, Microsoft'un birinci taraf **"Microsoft Graph Command Line Tools"** istemci kimliğini kullanır;
kendi uygulama kaydı yoktur. Bu kimlik İYTE kiracısında önceden onaylı olduğu için `User.Read` ve
`Team.ReadBasic.All` ile sınıf listesi ve dosya değişiklikleri yönetici onayı olmadan okunabiliyor.

- Ödevler (`EduAssignments.ReadBasic`) ve kanal mesajları (`ChannelMessage.Read.All`) İYTE'de yönetici
  onayı istiyor. Bu araç yönetici onayını **aşmaya çalışmaz**; ilgili özellikler config'te kapalıdır.
- Kendi okulunda denemeden önce okulun BT/kullanım politikasını kontrol et. Okulun Entra kayıtlarında
  giriş denemeleri uygulama adıyla görünür.
- Kendi uygulama kaydını kullanmak istersen config'te `[auth] client_id` değerini ver.

## Geliştirme

```powershell
.\.venv\Scripts\python.exe -m pytest
node --test apps_script/tests/code.test.js
```

## Lisans

[MIT](LICENSE)
